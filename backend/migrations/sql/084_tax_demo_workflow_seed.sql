BEGIN;

DO $$
DECLARE
    v_business RECORD;
    v_super_admin UUID;
    v_rule_set UUID;
    v_profile_version UUID;
    v_product RECORD;
BEGIN
    SELECT id INTO v_super_admin
    FROM public.users
    WHERE public.fn_is_super_admin(id)
    ORDER BY created_at LIMIT 1;

    FOR v_business IN
        SELECT id FROM public.businesses
        WHERE status='active' AND deleted_at IS NULL
    LOOP
        -- Create component-level demo snapshots for existing sale items.
        INSERT INTO public.sale_item_tax_details (
            business_id,sale_id,sale_item_id,product_id,tax_profile_id,tax_profile_version_id,
            tax_rule_set_id,tax_mapping_rule_id,profile_code_snapshot,profile_name_snapshot,
            profile_version_snapshot,tax_type_code_snapshot,tax_type_name_snapshot,
            component_code_snapshot,component_name_snapshot,jurisdiction_snapshot,
            taxable_amount,tax_rate,tax_amount,calculation_order,calculation_mode_snapshot,
            effective_at_snapshot,timezone_snapshot,created_by
        )
        SELECT
            si.business_id,si.sale_id,si.id,si.product_id,
            pv.tax_profile_id,pv.id,NULL,NULL,
            p.profile_code,p.profile_name,pv.version_number,
            tt.tax_code,tt.tax_name,
            c.component_code_snapshot,c.component_name_snapshot,c.jurisdiction_snapshot,
            round((si.quantity*si.unit_price)-si.discount_amount,2),
            c.tax_rate,
            round(((si.quantity*si.unit_price)-si.discount_amount)*c.tax_rate/100,2),
            c.calculation_order,pv.calculation_mode,
            coalesce(pv.effective_from,now()),coalesce(bt.timezone_name,'Asia/Kolkata'),v_super_admin
        FROM public.sale_items si
        JOIN public.tax_profiles p
          ON p.business_id=si.business_id
         AND p.profile_code='GST-18'
        JOIN public.tax_profile_versions pv
          ON pv.business_id=si.business_id
         AND pv.tax_profile_id=p.id
         AND pv.version_status='active'
        JOIN public.tax_types tt
          ON tt.business_id=pv.business_id
         AND tt.id=pv.tax_type_id
        JOIN public.tax_profile_version_components c
          ON c.business_id=pv.business_id
         AND c.tax_profile_version_id=pv.id
        LEFT JOIN public.business_tax_settings bt
          ON bt.business_id=si.business_id
        WHERE si.business_id=v_business.id
          AND si.deleted_at IS NULL
          AND NOT EXISTS (
              SELECT 1 FROM public.sale_item_tax_details existing
              WHERE existing.business_id=si.business_id
                AND existing.sale_id=si.sale_id
                AND existing.sale_item_id=si.id
                AND existing.component_code_snapshot=c.component_code_snapshot
          );

        SELECT rs.id INTO v_rule_set
        FROM public.tax_mapping_rule_sets rs
        WHERE rs.business_id=v_business.id
          AND rs.rule_set_status='active'
        ORDER BY rs.created_at DESC LIMIT 1;

        IF v_rule_set IS NOT NULL THEN
            INSERT INTO public.tax_schedules (
                business_id,rule_set_id,effective_at,timezone_name,schedule_status,
                scheduled_at,schedule_type
            )
            VALUES (
                v_business.id,v_rule_set,now()+interval '7 days','Asia/Kolkata','pending',now(),'mapping_activation'
            )
            ON CONFLICT (business_id,rule_set_id) DO NOTHING;

            INSERT INTO public.tax_mapping_history (
                business_id,product_id,hsn_sac_code,category_id,tax_profile_id,
                tax_profile_version_id,tax_mapping_rule_id,resolution_reason,source,resolved_at,resolved_by
            )
            SELECT
                v_business.id,p.id,p.hsn_sac_code,NULL,pv.tax_profile_id,pv.id,r.id,
                'Demo default rule matched for '||p.product_name,
                'preview',now(),v_super_admin
            FROM public.products p
            JOIN public.tax_profile_versions pv
              ON pv.business_id=p.business_id
             AND pv.version_status='active'
            JOIN public.tax_profiles tp
              ON tp.id=pv.tax_profile_id
             AND tp.profile_code='GST-18'
            LEFT JOIN public.tax_mapping_rules r
              ON r.business_id=p.business_id
             AND r.rule_set_id=v_rule_set
             AND r.tax_profile_version_id=pv.id
            WHERE p.business_id=v_business.id
              AND p.deleted_at IS NULL
            LIMIT 1;
        END IF;

        FOR v_product IN
            SELECT id,product_name FROM public.products
            WHERE business_id=v_business.id AND deleted_at IS NULL
        LOOP
            SELECT pv.id INTO v_profile_version
            FROM public.tax_profile_versions pv
            JOIN public.tax_profiles tp ON tp.id=pv.tax_profile_id
            WHERE pv.business_id=v_business.id
              AND pv.version_status='active'
              AND tp.profile_code='GST-18'
            ORDER BY pv.created_at DESC LIMIT 1;

            IF v_profile_version IS NOT NULL THEN
                IF NOT EXISTS (
                    SELECT 1 FROM public.product_tax_assignments existing
                    WHERE existing.business_id=v_business.id
                      AND existing.product_id=v_product.id
                      AND existing.assignment_status='active'
                ) THEN
                    INSERT INTO public.product_tax_assignments (
                        business_id,product_id,tax_profile_id,tax_profile_version_id,
                        effective_from,assignment_status,assignment_source,is_manual_override,created_by
                    )
                    SELECT
                        v_business.id,v_product.id,pv.tax_profile_id,pv.id,
                        now(),'active','automatic',false,v_super_admin
                    FROM public.tax_profile_versions pv
                    WHERE pv.id=v_profile_version;
                END IF;

                IF NOT EXISTS (
                    SELECT 1 FROM public.product_tax_assignment_history existing
                    WHERE existing.business_id=v_business.id
                      AND existing.product_id=v_product.id
                      AND existing.source='automatic'
                ) THEN
                    INSERT INTO public.product_tax_assignment_history (
                        business_id,product_id,old_assignment,new_assignment,changed_at,changed_by,source,tax_mapping_rule_id
                    )
                    VALUES (
                        v_business.id,v_product.id,NULL,
                        jsonb_build_object('product',v_product.product_name,'tax_profile_version_id',v_profile_version,'status','active'),
                        now(),v_super_admin,'automatic',NULL
                    );
                END IF;
            END IF;
        END LOOP;

        INSERT INTO public.tax_audit_logs (
            business_id,entity_type,entity_id,action,new_values,changed_by,actor_user_id,source
        )
        VALUES (
            v_business.id,'tax_demo_workflow',v_business.id,'demo_workflow_seed',
            jsonb_build_object('sales_snapshots','created','schedule','created','history','created'),
            v_super_admin,v_super_admin,'migration'
        );
    END LOOP;
END $$;

COMMIT;
