BEGIN;

DO $$
DECLARE
    v_business RECORD;
    v_type_gst UUID;
    v_type_vat UUID;
    v_type_sales UUID;
    v_cgst UUID;
    v_sgst UUID;
    v_igst UUID;
    v_vat UUID;
    v_sales UUID;
    v_profile UUID;
    v_version UUID;
    v_rule_set UUID;
BEGIN
    FOR v_business IN
        SELECT id FROM public.businesses
        WHERE status='active' AND deleted_at IS NULL
    LOOP
        INSERT INTO public.tax_types (business_id,tax_code,tax_name,description,is_active,created_by)
        VALUES (v_business.id,'GST','Goods and Services Tax','Demo GST tax system',true,NULL)
        ON CONFLICT (business_id,tax_code) DO UPDATE SET is_active=true,description=EXCLUDED.description,updated_at=now()
        RETURNING id INTO v_type_gst;

        INSERT INTO public.tax_types (business_id,tax_code,tax_name,description,is_active,created_by)
        VALUES (v_business.id,'VAT','Value Added Tax','Demo VAT tax system',true,NULL)
        ON CONFLICT (business_id,tax_code) DO UPDATE SET is_active=true,description=EXCLUDED.description,updated_at=now()
        RETURNING id INTO v_type_vat;

        INSERT INTO public.tax_types (business_id,tax_code,tax_name,description,is_active,created_by)
        VALUES (v_business.id,'SALES','Sales Tax','Demo sales tax system',true,NULL)
        ON CONFLICT (business_id,tax_code) DO UPDATE SET is_active=true,description=EXCLUDED.description,updated_at=now()
        RETURNING id INTO v_type_sales;

        INSERT INTO public.tax_components (business_id,component_code,component_name,jurisdiction_level,description,calculation_type,fixed_amount,display_order,is_active)
        VALUES (v_business.id,'CGST','Central GST','central','Demo central GST component','percentage',0,1,true)
        ON CONFLICT (business_id,component_code) DO UPDATE SET is_active=true,component_name=EXCLUDED.component_name,updated_at=now()
        RETURNING id INTO v_cgst;

        INSERT INTO public.tax_components (business_id,component_code,component_name,jurisdiction_level,description,calculation_type,fixed_amount,display_order,is_active)
        VALUES (v_business.id,'SGST','State GST','state','Demo state GST component','percentage',0,2,true)
        ON CONFLICT (business_id,component_code) DO UPDATE SET is_active=true,component_name=EXCLUDED.component_name,updated_at=now()
        RETURNING id INTO v_sgst;

        INSERT INTO public.tax_components (business_id,component_code,component_name,jurisdiction_level,description,calculation_type,fixed_amount,display_order,is_active)
        VALUES (v_business.id,'IGST','Integrated GST','integrated','Demo integrated GST component','percentage',0,3,true)
        ON CONFLICT (business_id,component_code) DO UPDATE SET is_active=true,component_name=EXCLUDED.component_name,updated_at=now()
        RETURNING id INTO v_igst;

        INSERT INTO public.tax_components (business_id,component_code,component_name,jurisdiction_level,description,calculation_type,fixed_amount,display_order,is_active)
        VALUES (v_business.id,'VAT_STD','Standard VAT','other','Demo standard VAT component','percentage',0,4,true)
        ON CONFLICT (business_id,component_code) DO UPDATE SET is_active=true,component_name=EXCLUDED.component_name,updated_at=now()
        RETURNING id INTO v_vat;

        INSERT INTO public.tax_components (business_id,component_code,component_name,jurisdiction_level,description,calculation_type,fixed_amount,display_order,is_active)
        VALUES (v_business.id,'SALES_STD','Standard Sales Tax','local','Demo local sales tax component','percentage',0,5,true)
        ON CONFLICT (business_id,component_code) DO UPDATE SET is_active=true,component_name=EXCLUDED.component_name,updated_at=now()
        RETURNING id INTO v_sales;

        INSERT INTO public.tax_profiles (business_id,profile_code,profile_name,description,is_active)
        SELECT v_business.id,seed.code,seed.name,seed.description,true
        FROM (VALUES
            ('GST-5','GST 5 Percent','GST demo 5 percent profile'),
            ('GST-12','GST 12 Percent','GST demo 12 percent profile'),
            ('GST-18','GST 18 Percent','GST demo 18 percent profile'),
            ('GST-28','GST 28 Percent','GST demo 28 percent profile'),
            ('VAT-18','VAT 18 Percent','VAT demo 18 percent profile'),
            ('SALES-10','Sales Tax 10 Percent','Sales tax demo 10 percent profile')
        ) seed(code,name,description)
        ON CONFLICT (business_id,profile_code) DO UPDATE SET is_active=true,profile_name=EXCLUDED.profile_name,description=EXCLUDED.description,updated_at=now();

        FOR v_profile IN
            SELECT id FROM public.tax_profiles
            WHERE business_id=v_business.id
              AND profile_code IN ('GST-5','GST-12','GST-18','GST-28','VAT-18','SALES-10')
        LOOP
            DECLARE
                v_code TEXT;
                v_rate NUMERIC(7,4);
                v_demo_type UUID;
            BEGIN
                SELECT profile_code INTO v_code FROM public.tax_profiles WHERE id=v_profile;
                v_rate:=CASE v_code
                    WHEN 'GST-5' THEN 5
                    WHEN 'GST-12' THEN 12
                    WHEN 'GST-18' THEN 18
                    WHEN 'GST-28' THEN 28
                    WHEN 'VAT-18' THEN 18
                    WHEN 'SALES-10' THEN 10
                    ELSE 0 END;

                v_demo_type:=CASE WHEN v_code LIKE 'GST-%' THEN v_type_gst WHEN v_code LIKE 'VAT-%' THEN v_type_vat ELSE v_type_sales END;

                INSERT INTO public.tax_profile_versions
                    (business_id,tax_profile_id,version_number,tax_type_id,calculation_mode,rounding_mode,rounding_precision,effective_from,version_status,version_notes)
                VALUES
                    (v_business.id,v_profile,1,v_demo_type,'exclusive','half_up',2,now(),'active','Demo active version')
                ON CONFLICT (business_id,tax_profile_id,version_number) DO UPDATE SET
                    version_status='active',tax_type_id=EXCLUDED.tax_type_id,calculation_mode='exclusive',rounding_mode='half_up',rounding_precision=2,effective_from=now(),updated_at=now()
                RETURNING id INTO v_version;

                IF v_code LIKE 'GST-%' THEN
                    INSERT INTO public.tax_profile_version_components
                        (business_id,tax_profile_version_id,tax_component_id,component_code_snapshot,component_name_snapshot,jurisdiction_snapshot,tax_rate,calculation_order,calculation_type,fixed_amount)
                    VALUES
                        (v_business.id,v_version,v_cgst,'CGST','Central GST','central',v_rate/2,1,'percentage',0),
                        (v_business.id,v_version,v_sgst,'SGST','State GST','state',v_rate/2,2,'percentage',0)
                    ON CONFLICT (business_id,tax_profile_version_id,calculation_order) DO UPDATE SET
                        tax_rate=EXCLUDED.tax_rate,tax_component_id=EXCLUDED.tax_component_id,component_code_snapshot=EXCLUDED.component_code_snapshot,
                        component_name_snapshot=EXCLUDED.component_name_snapshot,jurisdiction_snapshot=EXCLUDED.jurisdiction_snapshot,calculation_type='percentage',fixed_amount=0;
                ELSIF v_code LIKE 'VAT-%' THEN
                    INSERT INTO public.tax_profile_version_components
                        (business_id,tax_profile_version_id,tax_component_id,component_code_snapshot,component_name_snapshot,jurisdiction_snapshot,tax_rate,calculation_order,calculation_type,fixed_amount)
                    VALUES (v_business.id,v_version,v_vat,'VAT_STD','Standard VAT','other',v_rate,1,'percentage',0)
                    ON CONFLICT (business_id,tax_profile_version_id,calculation_order) DO UPDATE SET
                        tax_rate=EXCLUDED.tax_rate,tax_component_id=EXCLUDED.tax_component_id,component_code_snapshot=EXCLUDED.component_code_snapshot,
                        component_name_snapshot=EXCLUDED.component_name_snapshot,jurisdiction_snapshot=EXCLUDED.jurisdiction_snapshot,calculation_type='percentage',fixed_amount=0;
                ELSE
                    INSERT INTO public.tax_profile_version_components
                        (business_id,tax_profile_version_id,tax_component_id,component_code_snapshot,component_name_snapshot,jurisdiction_snapshot,tax_rate,calculation_order,calculation_type,fixed_amount)
                    VALUES (v_business.id,v_version,v_sales,'SALES_STD','Standard Sales Tax','local',v_rate,1,'percentage',0)
                    ON CONFLICT (business_id,tax_profile_version_id,calculation_order) DO UPDATE SET
                        tax_rate=EXCLUDED.tax_rate,tax_component_id=EXCLUDED.tax_component_id,component_code_snapshot=EXCLUDED.component_code_snapshot,
                        component_name_snapshot=EXCLUDED.component_name_snapshot,jurisdiction_snapshot=EXCLUDED.jurisdiction_snapshot,calculation_type='percentage',fixed_amount=0;
                END IF;

                INSERT INTO public.tax_audit_logs (business_id,entity_type,entity_id,action,new_values,changed_by,source,tax_profile_id,tax_profile_version_id)
                VALUES (v_business.id,'tax_profile_version',v_version,'demo_seed',jsonb_build_object('profile_code',v_code,'status','active'),NULL,'migration',v_profile,v_version);
            END;
        END LOOP;

        SELECT pv.id INTO v_version
        FROM public.tax_profile_versions pv
        JOIN public.tax_profiles p ON p.id=pv.tax_profile_id
        WHERE pv.business_id=v_business.id AND p.profile_code='GST-18' AND pv.version_status='active'
        ORDER BY pv.created_at DESC LIMIT 1;

        INSERT INTO public.business_tax_settings
            (business_id,timezone_name,default_tax_profile_version_id,country,state,region,tax_registration_number,registration_type,default_tax_type_id,tax_jurisdiction,place_of_supply,intra_state_enabled,inter_state_enabled,configuration)
        VALUES
            (v_business.id,'Asia/Kolkata',v_version,'India','West Bengal','East',NULL,'Regular',v_type_gst,'GST','Within State',true,true,jsonb_build_object('demo',true))
        ON CONFLICT (business_id) DO UPDATE SET
            timezone_name=EXCLUDED.timezone_name,country=EXCLUDED.country,state=EXCLUDED.state,region=EXCLUDED.region,
            default_tax_profile_version_id=EXCLUDED.default_tax_profile_version_id,default_tax_type_id=EXCLUDED.default_tax_type_id,
            tax_jurisdiction=EXCLUDED.tax_jurisdiction,place_of_supply=EXCLUDED.place_of_supply,intra_state_enabled=true,inter_state_enabled=true,
            configuration=EXCLUDED.configuration,updated_at=now();

        INSERT INTO public.tax_mapping_rule_sets
            (business_id,rule_set_code,version_number,rule_set_status,effective_from,manual_override_allowed,conflict_policy)
        VALUES (v_business.id,'DEMO-MAPPING',1,'active',now(),true,'highest_priority')
        ON CONFLICT (business_id,rule_set_code,version_number) DO UPDATE SET
            rule_set_status='active',effective_from=now(),manual_override_allowed=true,conflict_policy='highest_priority',updated_at=now()
        RETURNING id INTO v_rule_set;

        SELECT pv.id INTO v_version
        FROM public.tax_profile_versions pv JOIN public.tax_profiles p ON p.id=pv.tax_profile_id
        WHERE pv.business_id=v_business.id AND p.profile_code='GST-18' AND pv.version_status='active'
        LIMIT 1;

        INSERT INTO public.tax_mapping_rules
            (business_id,rule_set_id,tax_profile_version_id,match_scope,is_active)
        VALUES (v_business.id,v_rule_set,v_version,'business_default',true)
        ON CONFLICT DO NOTHING;

        INSERT INTO public.tax_audit_logs (business_id,entity_type,entity_id,action,new_values,changed_by,source)
        VALUES (v_business.id,'tax_demo_seed',v_business.id,'demo_seed',jsonb_build_object('tax_types',3,'profiles',6,'mapping','DEMO-MAPPING'),NULL,'migration');
    END LOOP;
END $$;

COMMIT;
