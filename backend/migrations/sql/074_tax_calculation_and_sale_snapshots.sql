BEGIN;

CREATE OR REPLACE FUNCTION public.fn_tax_round(p_value NUMERIC, p_mode VARCHAR, p_precision SMALLINT)
RETURNS NUMERIC LANGUAGE sql IMMUTABLE STRICT AS $$
    SELECT CASE p_mode
        WHEN 'half_up' THEN round(p_value, p_precision)
        WHEN 'half_even' THEN round(p_value, p_precision)
        WHEN 'down' THEN trunc(p_value, p_precision)
        WHEN 'up' THEN ceiling(p_value * power(10::numeric, p_precision)) / power(10::numeric, p_precision)
        ELSE round(p_value, p_precision)
    END;
$$;

CREATE OR REPLACE FUNCTION public.fn_apply_sale_tax_snapshots(p_user_id UUID,p_business_id UUID,p_sale_id UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE
    v_sale RECORD;
    v_item RECORD;
    v_version RECORD;
    v_component RECORD;
    v_assignment RECORD;
    v_rule RECORD;
    v_tax_type RECORD;
    v_taxable NUMERIC(14,2);
    v_base NUMERIC(14,2);
    v_component_amount NUMERIC(14,2);
    v_total_component_tax NUMERIC(14,2);
    v_total_tax NUMERIC(14,2) := 0;
    v_total_percent NUMERIC(12,4);
    v_item_tax_rate NUMERIC(7,4);
    v_dependency_amount NUMERIC(14,2);
    v_snapshot_count INTEGER := 0;
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM public.business_users bu JOIN public.roles r ON r.id=bu.role_id
        JOIN public.role_permissions rp ON rp.role_id=r.id JOIN public.permissions p ON p.id=rp.permission_id
        WHERE bu.user_id=p_user_id AND bu.business_id=p_business_id AND bu.status='active'
          AND p.permission_key='sales.manage'
    ) AND NOT public.fn_is_super_admin(p_user_id) THEN
        RAISE EXCEPTION 'Sales tax permission denied' USING ERRCODE='42501';
    END IF;

    SELECT s.* INTO v_sale FROM public.sales s
    WHERE s.business_id=p_business_id AND s.id=p_sale_id AND s.deleted_at IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'Sale not found'; END IF;

    FOR v_item IN
        SELECT si.* FROM public.sale_items si
        WHERE si.business_id=p_business_id AND si.sale_id=p_sale_id AND si.deleted_at IS NULL
        FOR UPDATE
    LOOP
        v_version:=NULL;
        v_assignment:=NULL;
        v_rule:=NULL;

        SELECT a.* INTO v_assignment
        FROM public.product_tax_assignments a
        WHERE a.business_id=p_business_id AND a.product_id=v_item.product_id
          AND a.assignment_status='active'
          AND a.effective_from<=v_sale.sale_date::timestamptz
          AND (a.effective_to IS NULL OR a.effective_to>v_sale.sale_date::timestamptz)
        ORDER BY a.effective_from DESC LIMIT 1;

        IF FOUND THEN
            SELECT v.* INTO v_version FROM public.tax_profile_versions v
            WHERE v.business_id=p_business_id AND v.id=v_assignment.tax_profile_version_id
              AND v.version_status='active';
        END IF;

        IF v_version.id IS NULL THEN
            SELECT r.* INTO v_rule
            FROM public.tax_mapping_rules r JOIN public.tax_mapping_rule_sets rs
              ON rs.business_id=r.business_id AND rs.id=r.rule_set_id
            WHERE r.business_id=p_business_id AND r.is_active=true AND rs.rule_set_status='active'
              AND ((r.match_scope='product' AND r.product_id=v_item.product_id)
                OR (r.match_scope='hsn_sac' AND r.hsn_sac_code=v_item.hsn_sac_snapshot)
                OR r.match_scope='business_default')
            ORDER BY r.priority,r.created_at LIMIT 1;

            IF FOUND THEN
                SELECT v.* INTO v_version FROM public.tax_profile_versions v
                WHERE v.business_id=p_business_id AND v.id=v_rule.tax_profile_version_id
                  AND v.version_status='active';
            END IF;
        END IF;

        IF v_version.id IS NULL THEN
            SELECT v.* INTO v_version
            FROM public.tax_profile_versions v JOIN public.business_tax_settings s
              ON s.business_id=v.business_id AND s.default_tax_profile_version_id=v.id
            WHERE v.business_id=p_business_id AND v.version_status='active';
        END IF;

        v_taxable:=round((v_item.quantity*v_item.unit_price)-v_item.discount_amount,2);
        v_total_component_tax:=0;
        v_item_tax_rate:=0;

        IF v_version.id IS NULL THEN
            UPDATE public.sale_items si SET tax_rate=0,tax_amount=0,line_total=v_taxable,updated_at=now(),updated_by=p_user_id
            WHERE si.business_id=p_business_id AND si.id=v_item.id;
        ELSE
            SELECT t.* INTO v_tax_type FROM public.tax_types t
            WHERE t.business_id=p_business_id AND t.id=v_version.tax_type_id;

            SELECT COALESCE(sum(c.tax_rate),0) INTO v_total_percent
            FROM public.tax_profile_version_components c
            WHERE c.business_id=p_business_id AND c.tax_profile_version_id=v_version.id
              AND c.calculation_type='percentage';

            IF EXISTS (
                SELECT 1 FROM public.sale_item_tax_details d
                WHERE d.business_id=p_business_id AND d.sale_id=p_sale_id AND d.sale_item_id=v_item.id
            ) THEN
                CONTINUE;
            END IF;

            FOR v_component IN
                SELECT c.* FROM public.tax_profile_version_components c
                WHERE c.business_id=p_business_id AND c.tax_profile_version_id=v_version.id
                ORDER BY c.calculation_order,c.id
            LOOP
                v_base:=v_taxable;
                v_dependency_amount:=0;

                IF v_component.calculation_dependency_component_id IS NOT NULL THEN
                    SELECT COALESCE(d.tax_amount,0) INTO v_dependency_amount
                    FROM public.sale_item_tax_details d
                    WHERE d.business_id=p_business_id AND d.sale_id=p_sale_id AND d.sale_item_id=v_item.id
                      AND d.component_code_snapshot=(SELECT vc.component_code_snapshot FROM public.tax_profile_version_components vc
                                                     WHERE vc.id=v_component.calculation_dependency_component_id);
                    v_base:=round(v_taxable+v_dependency_amount,2);
                END IF;

                IF v_component.calculation_type='fixed_amount' THEN
                    v_component_amount:=public.fn_tax_round(v_component.fixed_amount,v_version.rounding_mode,v_version.rounding_precision);
                ELSE
                    IF v_version.calculation_mode='inclusive' AND v_total_percent>0 THEN
                        v_component_amount:=public.fn_tax_round(v_taxable*v_component.tax_rate/(100+v_total_percent),v_version.rounding_mode,v_version.rounding_precision);
                    ELSE
                        v_component_amount:=public.fn_tax_round(v_base*v_component.tax_rate/100,v_version.rounding_mode,v_version.rounding_precision);
                    END IF;
                END IF;

                v_total_component_tax:=v_total_component_tax+v_component_amount;
                v_item_tax_rate:=v_item_tax_rate+CASE WHEN v_component.calculation_type='percentage' THEN v_component.tax_rate ELSE 0 END;

                INSERT INTO public.sale_item_tax_details (
                    business_id,sale_id,sale_item_id,product_id,tax_profile_id,tax_profile_version_id,tax_rule_set_id,tax_mapping_rule_id,
                    profile_code_snapshot,profile_name_snapshot,profile_version_snapshot,tax_type_code_snapshot,tax_type_name_snapshot,
                    component_code_snapshot,component_name_snapshot,jurisdiction_snapshot,taxable_amount,tax_rate,tax_amount,calculation_order,
                    calculation_mode_snapshot,effective_at_snapshot,timezone_snapshot,created_by
                ) VALUES (
                    p_business_id,p_sale_id,v_item.id,v_item.product_id,v_version.tax_profile_id,v_version.id,
                    CASE WHEN v_rule.id IS NULL THEN NULL ELSE v_rule.rule_set_id END,
                    CASE WHEN v_rule.id IS NULL THEN NULL ELSE v_rule.id END,
                    (SELECT p.profile_code FROM public.tax_profiles p WHERE p.id=v_version.tax_profile_id),
                    (SELECT p.profile_name FROM public.tax_profiles p WHERE p.id=v_version.tax_profile_id),
                    v_version.version_number,v_tax_type.tax_code,v_tax_type.tax_name,
                    v_component.component_code_snapshot,v_component.component_name_snapshot,v_component.jurisdiction_snapshot,
                    v_taxable,v_component.tax_rate,v_component_amount,v_component.calculation_order,v_version.calculation_mode,
                    COALESCE(v_version.effective_from,now()),COALESCE((SELECT timezone_name FROM public.business_tax_settings WHERE business_id=p_business_id),'Asia/Kolkata'),p_user_id
                );
                v_snapshot_count:=v_snapshot_count+1;
            END LOOP;

            v_total_component_tax:=round(v_total_component_tax,2);
            UPDATE public.sale_items si SET tax_rate=v_item_tax_rate,tax_amount=v_total_component_tax,line_total=v_taxable+v_total_component_tax,updated_at=now(),updated_by=p_user_id
            WHERE si.business_id=p_business_id AND si.id=v_item.id;
        END IF;

        v_total_tax:=v_total_tax+COALESCE((SELECT si.tax_amount FROM public.sale_items si WHERE si.business_id=p_business_id AND si.id=v_item.id),0);
    END LOOP;

    UPDATE public.sales s SET tax_amount=v_total_tax,
        total_amount=round(s.subtotal-s.discount_amount+v_total_tax+COALESCE(s.shipping_charge,0)+COALESCE(s.other_charges,0),2),
        updated_at=now(),updated_by=p_user_id
    WHERE s.business_id=p_business_id AND s.id=p_sale_id;

    RETURN jsonb_build_object('sale_id',p_sale_id,'tax_amount',v_total_tax,'snapshot_count',v_snapshot_count);
END;
$$;

ALTER FUNCTION public.fn_tax_round(NUMERIC,VARCHAR,SMALLINT) OWNER TO nokshighor_tax_writer;
ALTER FUNCTION public.fn_apply_sale_tax_snapshots(UUID,UUID,UUID) OWNER TO nokshighor_tax_writer;
REVOKE ALL ON FUNCTION public.fn_tax_round(NUMERIC,VARCHAR,SMALLINT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_apply_sale_tax_snapshots(UUID,UUID,UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_tax_round(NUMERIC,VARCHAR,SMALLINT) TO nokshighor_app;
GRANT EXECUTE ON FUNCTION public.fn_apply_sale_tax_snapshots(UUID,UUID,UUID) TO nokshighor_app;

COMMIT;
