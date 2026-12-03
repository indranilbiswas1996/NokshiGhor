BEGIN;

CREATE OR REPLACE FUNCTION public.fn_create_tax_schedule(p_user_id UUID,p_business_id UUID,p_schedule_type VARCHAR,p_profile_version_id UUID,p_rule_set_id UUID,p_effective_at TIMESTAMPTZ)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v_id UUID;
BEGIN
    PERFORM public.fn_tax_assert_manage(p_user_id,p_business_id);
    IF p_effective_at<=now() THEN RAISE EXCEPTION 'Tax schedule effective time must be future-dated'; END IF;
    IF p_schedule_type NOT IN ('mapping_activation','profile_activation','rate_change') THEN RAISE EXCEPTION 'Invalid tax schedule type'; END IF;

    IF p_schedule_type='mapping_activation' THEN
        IF p_rule_set_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.tax_mapping_rule_sets rs WHERE rs.business_id=p_business_id AND rs.id=p_rule_set_id) THEN RAISE EXCEPTION 'Mapping rule set not found'; END IF;
    ELSE
        IF p_profile_version_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.tax_profile_versions v WHERE v.business_id=p_business_id AND v.id=p_profile_version_id) THEN RAISE EXCEPTION 'Tax profile version not found'; END IF;
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.tax_schedules s
        WHERE s.business_id=p_business_id AND s.schedule_status='pending'
          AND ((p_profile_version_id IS NOT NULL AND s.tax_profile_version_id=p_profile_version_id)
            OR (p_rule_set_id IS NOT NULL AND s.rule_set_id=p_rule_set_id))
    ) THEN RAISE EXCEPTION 'A pending schedule already exists for this target'; END IF;

    INSERT INTO public.tax_schedules (business_id,rule_set_id,tax_profile_version_id,target_entity_id,effective_at,timezone_name,schedule_status,scheduled_by,schedule_type)
    VALUES (p_business_id,p_rule_set_id,p_profile_version_id,COALESCE(p_profile_version_id,p_rule_set_id),p_effective_at,'Asia/Kolkata','pending',p_user_id,p_schedule_type)
    RETURNING id INTO v_id;

    INSERT INTO public.tax_audit_logs (business_id,entity_type,entity_id,action,new_values,changed_by,actor_user_id,tax_profile_id,tax_profile_version_id)
    VALUES (p_business_id,'tax_schedule',v_id,'created',jsonb_build_object('schedule_type',p_schedule_type,'effective_at',p_effective_at),p_user_id,p_user_id,
        CASE WHEN p_profile_version_id IS NULL THEN NULL ELSE (SELECT tax_profile_id FROM public.tax_profile_versions WHERE id=p_profile_version_id) END,p_profile_version_id);
    RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_cancel_tax_schedule(p_user_id UUID,p_business_id UUID,p_schedule_id UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v_old JSONB;
BEGIN
    PERFORM public.fn_tax_assert_manage(p_user_id,p_business_id);
    SELECT to_jsonb(s) INTO v_old FROM public.tax_schedules s WHERE s.business_id=p_business_id AND s.id=p_schedule_id FOR UPDATE;
    IF v_old IS NULL THEN RAISE EXCEPTION 'Tax schedule not found'; END IF;
    IF v_old->>'schedule_status'!='pending' THEN RAISE EXCEPTION 'Only pending schedules can be cancelled'; END IF;

    UPDATE public.tax_schedules SET schedule_status='cancelled',cancelled_at=now(),cancelled_by=p_user_id,last_error=NULL
    WHERE business_id=p_business_id AND id=p_schedule_id;
    INSERT INTO public.tax_activation_logs (business_id,schedule_id,action,activation_status,attempted_at,processed_at,details)
    VALUES (p_business_id,p_schedule_id,'cancel','success',now(),now(),jsonb_build_object('cancelled_by',p_user_id));
    RETURN (SELECT to_jsonb(s) FROM public.tax_schedules s WHERE s.id=p_schedule_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_activate_due_tax_schedules(p_user_id UUID,p_limit INTEGER DEFAULT 100)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v_schedule RECORD; v_count INTEGER:=0; v_error TEXT;
BEGIN
    IF NOT public.fn_is_super_admin(p_user_id) THEN RAISE EXCEPTION 'Super Admin access is required' USING ERRCODE='42501'; END IF;

    FOR v_schedule IN
        SELECT * FROM public.tax_schedules
        WHERE schedule_status='pending' AND effective_at<=now()
        ORDER BY effective_at LIMIT GREATEST(1,LEAST(p_limit,500)) FOR UPDATE SKIP LOCKED
    LOOP
        BEGIN
            IF v_schedule.schedule_type='mapping_activation' AND v_schedule.rule_set_id IS NOT NULL THEN
                UPDATE public.tax_mapping_rule_sets rs SET rule_set_status='active',effective_from=COALESCE(rs.effective_from,now()),updated_at=now(),updated_by=p_user_id
                WHERE rs.business_id=v_schedule.business_id AND rs.id=v_schedule.rule_set_id;
            ELSE
                UPDATE public.tax_profile_versions v SET version_status='active',effective_from=COALESCE(v.effective_from,now()),updated_at=now(),updated_by=p_user_id
                WHERE v.business_id=v_schedule.business_id AND v.id=v_schedule.tax_profile_version_id;
            END IF;

            UPDATE public.tax_schedules SET schedule_status='activated',activated_at=now(),last_error=NULL
            WHERE id=v_schedule.id;
            INSERT INTO public.tax_activation_logs (business_id,schedule_id,action,activation_status,attempted_at,processed_at,details)
            VALUES (v_schedule.business_id,v_schedule.id,'activate','success',now(),now(),jsonb_build_object('activated_by',p_user_id));
            v_count:=v_count+1;
        EXCEPTION WHEN OTHERS THEN
            v_error:=SQLERRM;
            UPDATE public.tax_schedules SET schedule_status='failed',last_error=v_error WHERE id=v_schedule.id;
            INSERT INTO public.tax_activation_logs (business_id,schedule_id,action,activation_status,attempted_at,processed_at,error_message,details)
            VALUES (v_schedule.business_id,v_schedule.id,'activate','failed',now(),now(),v_error,jsonb_build_object());
        END;
    END LOOP;
    RETURN jsonb_build_object('processed',v_count);
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_list_tax_schedules(p_user_id UUID,p_business_id UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v_result JSONB;
BEGIN
    PERFORM public.fn_tax_assert_view(p_user_id,p_business_id);
    SELECT COALESCE(jsonb_agg(row_to_json(s)::jsonb ORDER BY s.effective_at),'[]'::jsonb)
    INTO v_result FROM (SELECT * FROM public.tax_schedules WHERE business_id=p_business_id) s;
    RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_tax_assignment_history(p_user_id UUID,p_business_id UUID,p_product_id UUID DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v_result JSONB;
BEGIN
    PERFORM public.fn_tax_assert_view(p_user_id,p_business_id);
    SELECT COALESCE(jsonb_agg(row_to_json(h)::jsonb ORDER BY h.changed_at DESC),'[]'::jsonb)
    INTO v_result FROM (
        SELECT * FROM public.product_tax_assignment_history h
        WHERE h.business_id=p_business_id AND (p_product_id IS NULL OR h.product_id=p_product_id)
    ) h;
    RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_tax_mapping_history(p_user_id UUID,p_business_id UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v_result JSONB;
BEGIN
    PERFORM public.fn_tax_assert_view(p_user_id,p_business_id);
    SELECT COALESCE(jsonb_agg(row_to_json(h)::jsonb ORDER BY h.resolved_at DESC),'[]'::jsonb)
    INTO v_result FROM (SELECT * FROM public.tax_mapping_history WHERE business_id=p_business_id) h;
    RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_tax_sales_report(p_user_id UUID,p_business_id UUID,p_branch_id UUID DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v_result JSONB;
BEGIN
    PERFORM public.fn_tax_assert_view(p_user_id,p_business_id);
    SELECT jsonb_build_object(
        'tax_summary',COALESCE((SELECT jsonb_agg(row_to_json(x)::jsonb) FROM (
            SELECT d.tax_type_code_snapshot tax_code,d.tax_type_name_snapshot tax_name,sum(d.tax_amount) tax_amount,count(*) snapshot_count
            FROM public.sale_item_tax_details d
            JOIN public.sales s ON s.business_id=d.business_id AND s.id=d.sale_id
            JOIN public.warehouses w ON w.business_id=s.business_id AND w.id=s.warehouse_id
            WHERE d.business_id=p_business_id
              AND (p_branch_id IS NULL OR w.branch_id=p_branch_id)
            GROUP BY d.tax_type_code_snapshot,d.tax_type_name_snapshot
        ) x),'[]'::jsonb),
        'component_summary',COALESCE((SELECT jsonb_agg(row_to_json(x)::jsonb) FROM (
            SELECT d.component_code_snapshot component_code,d.component_name_snapshot component_name,d.jurisdiction_snapshot jurisdiction,sum(d.taxable_amount) taxable_amount,sum(d.tax_amount) tax_amount
            FROM public.sale_item_tax_details d
            JOIN public.sales s ON s.business_id=d.business_id AND s.id=d.sale_id
            JOIN public.warehouses w ON w.business_id=s.business_id AND w.id=s.warehouse_id
            WHERE d.business_id=p_business_id
              AND (p_branch_id IS NULL OR w.branch_id=p_branch_id)
            GROUP BY d.component_code_snapshot,d.component_name_snapshot,d.jurisdiction_snapshot
        ) x),'[]'::jsonb)
    ) INTO v_result;
    RETURN v_result;
END;
$$;

ALTER FUNCTION public.fn_create_tax_schedule(UUID,UUID,VARCHAR,UUID,UUID,TIMESTAMPTZ) OWNER TO nokshighor_tax_writer;
ALTER FUNCTION public.fn_cancel_tax_schedule(UUID,UUID,UUID) OWNER TO nokshighor_tax_writer;
ALTER FUNCTION public.fn_activate_due_tax_schedules(UUID,INTEGER) OWNER TO nokshighor_tax_writer;
ALTER FUNCTION public.fn_list_tax_schedules(UUID,UUID) OWNER TO nokshighor_tax_writer;
ALTER FUNCTION public.fn_tax_assignment_history(UUID,UUID,UUID) OWNER TO nokshighor_tax_writer;
ALTER FUNCTION public.fn_tax_mapping_history(UUID,UUID) OWNER TO nokshighor_tax_writer;
ALTER FUNCTION public.fn_tax_sales_report(UUID,UUID,UUID) OWNER TO nokshighor_tax_writer;

REVOKE ALL ON FUNCTION public.fn_create_tax_schedule(UUID,UUID,VARCHAR,UUID,UUID,TIMESTAMPTZ) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_cancel_tax_schedule(UUID,UUID,UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_activate_due_tax_schedules(UUID,INTEGER) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_list_tax_schedules(UUID,UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_tax_assignment_history(UUID,UUID,UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_tax_mapping_history(UUID,UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_tax_sales_report(UUID,UUID,UUID) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.fn_create_tax_schedule(UUID,UUID,VARCHAR,UUID,UUID,TIMESTAMPTZ) TO nokshighor_app;
GRANT EXECUTE ON FUNCTION public.fn_cancel_tax_schedule(UUID,UUID,UUID) TO nokshighor_app;
GRANT EXECUTE ON FUNCTION public.fn_activate_due_tax_schedules(UUID,INTEGER) TO nokshighor_app;
GRANT EXECUTE ON FUNCTION public.fn_list_tax_schedules(UUID,UUID) TO nokshighor_app;
GRANT EXECUTE ON FUNCTION public.fn_tax_assignment_history(UUID,UUID,UUID) TO nokshighor_app;
GRANT EXECUTE ON FUNCTION public.fn_tax_mapping_history(UUID,UUID) TO nokshighor_app;
GRANT EXECUTE ON FUNCTION public.fn_tax_sales_report(UUID,UUID,UUID) TO nokshighor_app;

COMMIT;
