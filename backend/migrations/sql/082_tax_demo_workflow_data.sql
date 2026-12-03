BEGIN;

DO $$
DECLARE
    v_business RECORD;
    v_sale RECORD;
    v_rule_set RECORD;
    v_profile_version UUID;
    v_product RECORD;
    v_super_admin UUID;
BEGIN
    SELECT id INTO v_super_admin
    FROM public.users
    WHERE public.fn_is_super_admin(id)
    ORDER BY created_at
    LIMIT 1;

    FOR v_business IN
        SELECT id FROM public.businesses
        WHERE status='active' AND deleted_at IS NULL
    LOOP
        FOR v_sale IN
            SELECT id FROM public.sales
            WHERE business_id=v_business.id AND deleted_at IS NULL
        LOOP
            IF v_super_admin IS NOT NULL THEN
                PERFORM public.fn_apply_sale_tax_snapshots(v_super_admin,v_business.id,v_sale.id);
            END IF;
        END LOOP;

        SELECT rs.id INTO v_rule_set
        FROM public.tax_mapping_rule_sets rs
        WHERE rs.business_id=v_business.id AND rs.rule_set_status='active'
        ORDER BY rs.created_at DESC LIMIT 1;

        IF v_rule_set.id IS NOT NULL THEN
            INSERT INTO public.tax_schedules (
                business_id,rule_set_id,effective_at,timezone_name,schedule_status,
                scheduled_at,schedule_type
            )
            VALUES (
                v_business.id,v_rule_set.id,now()+interval '7 days','Asia/Kolkata','pending',now(),'mapping_activation'
            )
            ON CONFLICT (business_id,rule_set_id) DO NOTHING;

            INSERT INTO public.tax_mapping_history (
                business_id,product_id,hsn_sac_code,category_id,tax_profile_id,
                tax_profile_version_id,tax_mapping_rule_id,resolution_reason,source,resolved_at,resolved_by
            )
            SELECT
                v_business.id,
                p.id,
                p.hsn_sac_code,
                NULL,
                pv.tax_profile_id,
                pv.id,
                r.id,
                'Demo default rule matched for '||p.product_name,
                'preview',
                now(),
                v_super_admin
            FROM public.products p
            CROSS JOIN public.tax_profile_versions pv
            LEFT JOIN public.tax_mapping_rules r
              ON r.business_id=v_business.id
             AND r.rule_set_id=v_rule_set.id
             AND r.tax_profile_version_id=pv.id
            WHERE p.business_id=v_business.id
              AND p.deleted_at IS NULL
              AND pv.business_id=v_business.id
              AND pv.version_status='active'
            ORDER BY pv.created_at DESC
            LIMIT 1;
        END IF;

        FOR v_product IN
            SELECT id,product_name FROM public.products
            WHERE business_id=v_business.id AND deleted_at IS NULL
        LOOP
            SELECT pv.id INTO v_profile_version
            FROM public.tax_profile_versions pv
            JOIN public.tax_profiles p ON p.id=pv.tax_profile_id
            WHERE pv.business_id=v_business.id
              AND pv.version_status='active'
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
