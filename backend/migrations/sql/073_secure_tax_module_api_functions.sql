BEGIN;

CREATE OR REPLACE FUNCTION public.fn_tax_assert_manage(p_user_id UUID, p_business_id UUID)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
    IF public.fn_is_super_admin(p_user_id) THEN
        RETURN TRUE;
    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.business_users bu
        JOIN public.businesses b ON b.id = bu.business_id
        JOIN public.roles r ON r.id = bu.role_id
        JOIN public.role_permissions rp ON rp.role_id = r.id
        JOIN public.permissions p ON p.id = rp.permission_id
        WHERE bu.user_id = p_user_id
          AND bu.business_id = p_business_id
          AND bu.status = 'active'
          AND b.status = 'active'
          AND b.deleted_at IS NULL
          AND p.permission_key = 'tax.manage'
    ) THEN
        RETURN TRUE;
    END IF;

    RAISE EXCEPTION 'Tax management permission required' USING ERRCODE = '42501';
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_tax_assert_view(p_user_id UUID, p_business_id UUID)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
    IF public.fn_is_super_admin(p_user_id) THEN
        RETURN TRUE;
    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.business_users bu
        JOIN public.businesses b ON b.id = bu.business_id
        JOIN public.roles r ON r.id = bu.role_id
        JOIN public.role_permissions rp ON rp.role_id = r.id
        JOIN public.permissions p ON p.id = rp.permission_id
        WHERE bu.user_id = p_user_id
          AND bu.business_id = p_business_id
          AND bu.status = 'active'
          AND b.status = 'active'
          AND b.deleted_at IS NULL
          AND p.permission_key IN ('tax.view', 'tax.manage')
    ) THEN
        RETURN TRUE;
    END IF;

    RAISE EXCEPTION 'Tax view permission required' USING ERRCODE = '42501';
END;
$$;

-- Replace master creation functions so Super Admin can configure any business.
CREATE OR REPLACE FUNCTION public.fn_create_tax_type(p_user_id UUID, p_business_id UUID, p_tax_code VARCHAR, p_tax_name VARCHAR, p_description TEXT)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE v_id UUID;
BEGIN
    PERFORM public.fn_tax_assert_manage(p_user_id, p_business_id);
    IF btrim(COALESCE(p_tax_code,''))='' OR btrim(COALESCE(p_tax_name,''))='' THEN
        RAISE EXCEPTION 'Invalid tax type details';
    END IF;
    INSERT INTO public.tax_types (business_id, tax_code, tax_name, description, created_by)
    VALUES (p_business_id, btrim(p_tax_code), btrim(p_tax_name), p_description, p_user_id)
    RETURNING id INTO v_id;
    INSERT INTO public.tax_audit_logs (business_id, entity_type, entity_id, action, new_values, changed_by, actor_user_id)
    VALUES (p_business_id, 'tax_type', v_id, 'created', jsonb_build_object('tax_code',btrim(p_tax_code),'tax_name',btrim(p_tax_name)), p_user_id, p_user_id);
    RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_create_tax_component(p_user_id UUID, p_business_id UUID, p_component_code VARCHAR, p_component_name VARCHAR, p_jurisdiction_level VARCHAR, p_description TEXT)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE v_id UUID;
BEGIN
    PERFORM public.fn_tax_assert_manage(p_user_id, p_business_id);
    IF btrim(COALESCE(p_component_code,''))='' OR btrim(COALESCE(p_component_name,''))='' THEN
        RAISE EXCEPTION 'Invalid tax component details';
    END IF;
    IF p_jurisdiction_level NOT IN ('central','state','integrated','local','other') THEN
        RAISE EXCEPTION 'Invalid tax component jurisdiction';
    END IF;
    INSERT INTO public.tax_components (business_id, component_code, component_name, jurisdiction_level, description, created_by)
    VALUES (p_business_id, btrim(p_component_code), btrim(p_component_name), p_jurisdiction_level, p_description, p_user_id)
    RETURNING id INTO v_id;
    INSERT INTO public.tax_audit_logs (business_id, entity_type, entity_id, action, new_values, changed_by, actor_user_id)
    VALUES (p_business_id, 'tax_component', v_id, 'created', jsonb_build_object('component_code',btrim(p_component_code),'component_name',btrim(p_component_name)), p_user_id, p_user_id);
    RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_create_tax_profile(p_user_id UUID, p_business_id UUID, p_profile_code VARCHAR, p_profile_name VARCHAR, p_description TEXT)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE v_id UUID;
BEGIN
    PERFORM public.fn_tax_assert_manage(p_user_id, p_business_id);
    IF btrim(COALESCE(p_profile_code,''))='' OR btrim(COALESCE(p_profile_name,''))='' THEN
        RAISE EXCEPTION 'Invalid tax profile details';
    END IF;
    INSERT INTO public.tax_profiles (business_id, profile_code, profile_name, description, created_by)
    VALUES (p_business_id, btrim(p_profile_code), btrim(p_profile_name), p_description, p_user_id)
    RETURNING id INTO v_id;
    INSERT INTO public.tax_audit_logs (business_id, entity_type, entity_id, action, new_values, changed_by, actor_user_id, tax_profile_id)
    VALUES (p_business_id, 'tax_profile', v_id, 'created', jsonb_build_object('profile_code',btrim(p_profile_code),'profile_name',btrim(p_profile_name)), p_user_id, p_user_id, v_id);
    RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_update_tax_type(p_user_id UUID, p_business_id UUID, p_id UUID, p_tax_code VARCHAR, p_tax_name VARCHAR, p_description TEXT, p_is_active BOOLEAN)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE v_old JSONB; v_new JSONB;
BEGIN
    PERFORM public.fn_tax_assert_manage(p_user_id,p_business_id);
    SELECT to_jsonb(t) INTO v_old FROM public.tax_types t WHERE t.business_id=p_business_id AND t.id=p_id AND t.deleted_at IS NULL;
    IF v_old IS NULL THEN RAISE EXCEPTION 'Tax type not found'; END IF;
    UPDATE public.tax_types SET tax_code=btrim(p_tax_code), tax_name=btrim(p_tax_name), description=p_description, is_active=p_is_active, updated_at=now(), updated_by=p_user_id
    WHERE business_id=p_business_id AND id=p_id AND deleted_at IS NULL;
    SELECT to_jsonb(t) INTO v_new FROM public.tax_types t WHERE t.business_id=p_business_id AND t.id=p_id;
    INSERT INTO public.tax_audit_logs (business_id,entity_type,entity_id,action,old_values,new_values,changed_by,actor_user_id)
    VALUES (p_business_id,'tax_type',p_id,'updated',v_old,v_new,p_user_id,p_user_id);
    RETURN v_new;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_update_tax_component(p_user_id UUID, p_business_id UUID, p_id UUID, p_component_code VARCHAR, p_component_name VARCHAR, p_jurisdiction_level VARCHAR, p_description TEXT, p_calculation_type VARCHAR, p_fixed_amount NUMERIC, p_display_order SMALLINT, p_dependency_id UUID, p_conditional_rules JSONB, p_is_active BOOLEAN)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE v_old JSONB; v_new JSONB;
BEGIN
    PERFORM public.fn_tax_assert_manage(p_user_id,p_business_id);
    IF p_calculation_type NOT IN ('percentage','fixed_amount') THEN RAISE EXCEPTION 'Invalid calculation type'; END IF;
    IF p_fixed_amount < 0 THEN RAISE EXCEPTION 'Fixed amount must not be negative'; END IF;
    IF p_dependency_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.tax_components c WHERE c.business_id=p_business_id AND c.id=p_dependency_id AND c.deleted_at IS NULL) THEN
        RAISE EXCEPTION 'Calculation dependency not found';
    END IF;
    IF p_dependency_id=p_id THEN RAISE EXCEPTION 'Circular tax component dependency is not allowed'; END IF;
    SELECT to_jsonb(c) INTO v_old FROM public.tax_components c WHERE c.business_id=p_business_id AND c.id=p_id AND c.deleted_at IS NULL;
    IF v_old IS NULL THEN RAISE EXCEPTION 'Tax component not found'; END IF;
    UPDATE public.tax_components SET component_code=btrim(p_component_code), component_name=btrim(p_component_name), jurisdiction_level=p_jurisdiction_level,
        description=p_description, calculation_type=p_calculation_type, fixed_amount=p_fixed_amount, display_order=p_display_order,
        calculation_dependency_id=p_dependency_id, conditional_rules=COALESCE(p_conditional_rules,'{}'::jsonb), is_active=p_is_active,
        updated_at=now(), updated_by=p_user_id
    WHERE business_id=p_business_id AND id=p_id AND deleted_at IS NULL;
    SELECT to_jsonb(c) INTO v_new FROM public.tax_components c WHERE c.business_id=p_business_id AND c.id=p_id;
    INSERT INTO public.tax_audit_logs (business_id,entity_type,entity_id,action,old_values,new_values,changed_by,actor_user_id)
    VALUES (p_business_id,'tax_component',p_id,'updated',v_old,v_new,p_user_id,p_user_id);
    RETURN v_new;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_update_tax_profile(p_user_id UUID, p_business_id UUID, p_id UUID, p_profile_code VARCHAR, p_profile_name VARCHAR, p_description TEXT, p_is_active BOOLEAN)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE v_old JSONB; v_new JSONB;
BEGIN
    PERFORM public.fn_tax_assert_manage(p_user_id,p_business_id);
    SELECT to_jsonb(p) INTO v_old FROM public.tax_profiles p WHERE p.business_id=p_business_id AND p.id=p_id AND p.deleted_at IS NULL;
    IF v_old IS NULL THEN RAISE EXCEPTION 'Tax profile not found'; END IF;
    UPDATE public.tax_profiles SET profile_code=btrim(p_profile_code), profile_name=btrim(p_profile_name), description=p_description,
        is_active=p_is_active, updated_at=now(), updated_by=p_user_id
    WHERE business_id=p_business_id AND id=p_id AND deleted_at IS NULL;
    SELECT to_jsonb(p) INTO v_new FROM public.tax_profiles p WHERE p.business_id=p_business_id AND p.id=p_id;
    INSERT INTO public.tax_audit_logs (business_id,entity_type,entity_id,action,old_values,new_values,changed_by,actor_user_id,tax_profile_id)
    VALUES (p_business_id,'tax_profile',p_id,'updated',v_old,v_new,p_user_id,p_user_id,p_id);
    RETURN v_new;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_list_tax_types(p_user_id UUID,p_business_id UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v_result JSONB;
BEGIN
    PERFORM public.fn_tax_assert_view(p_user_id,p_business_id);
    SELECT COALESCE(jsonb_agg(jsonb_build_object('id',t.id,'tax_code',t.tax_code,'tax_name',t.tax_name,'description',t.description,'is_active',t.is_active) ORDER BY t.tax_name), '[]'::jsonb)
    INTO v_result FROM public.tax_types t WHERE t.business_id=p_business_id AND t.deleted_at IS NULL;
    RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_list_tax_components(p_user_id UUID,p_business_id UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v_result JSONB;
BEGIN
    PERFORM public.fn_tax_assert_view(p_user_id,p_business_id);
    SELECT COALESCE(jsonb_agg(jsonb_build_object('id',c.id,'component_code',c.component_code,'component_name',c.component_name,'jurisdiction_level',c.jurisdiction_level,
        'description',c.description,'calculation_type',c.calculation_type,'fixed_amount',c.fixed_amount,'display_order',c.display_order,
        'calculation_dependency_id',c.calculation_dependency_id,'conditional_rules',c.conditional_rules,'is_active',c.is_active) ORDER BY c.display_order,c.component_name), '[]'::jsonb)
    INTO v_result FROM public.tax_components c WHERE c.business_id=p_business_id AND c.deleted_at IS NULL;
    RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_list_tax_profiles(p_user_id UUID,p_business_id UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v_result JSONB;
BEGIN
    PERFORM public.fn_tax_assert_view(p_user_id,p_business_id);
    SELECT COALESCE(jsonb_agg(jsonb_build_object('id',p.id,'profile_code',p.profile_code,'profile_name',p.profile_name,'description',p.description,'is_active',p.is_active) ORDER BY p.profile_name), '[]'::jsonb)
    INTO v_result FROM public.tax_profiles p WHERE p.business_id=p_business_id AND p.deleted_at IS NULL;
    RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_upsert_business_tax_settings(p_user_id UUID,p_business_id UUID,p_settings JSONB)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v_old JSONB; v_new JSONB;
BEGIN
    PERFORM public.fn_tax_assert_manage(p_user_id,p_business_id);
    SELECT to_jsonb(s) INTO v_old FROM public.business_tax_settings s WHERE s.business_id=p_business_id;
    INSERT INTO public.business_tax_settings (business_id,timezone_name,default_tax_profile_version_id,country,state,region,tax_registration_number,registration_type,
        default_tax_type_id,tax_jurisdiction,place_of_supply,intra_state_enabled,inter_state_enabled,configuration,created_by,updated_by,updated_at)
    VALUES (p_business_id,COALESCE(p_settings->>'timezone_name','Asia/Kolkata'),NULLIF(p_settings->>'default_tax_profile_version_id','')::uuid,
        p_settings->>'country',p_settings->>'state',p_settings->>'region',p_settings->>'tax_registration_number',p_settings->>'registration_type',
        NULLIF(p_settings->>'default_tax_type_id','')::uuid,p_settings->>'tax_jurisdiction',p_settings->>'place_of_supply',
        COALESCE((p_settings->>'intra_state_enabled')::boolean,true),COALESCE((p_settings->>'inter_state_enabled')::boolean,true),
        COALESCE(p_settings->'configuration','{}'::jsonb),p_user_id,p_user_id,now())
    ON CONFLICT (business_id) DO UPDATE SET timezone_name=EXCLUDED.timezone_name,country=EXCLUDED.country,state=EXCLUDED.state,region=EXCLUDED.region,
        tax_registration_number=EXCLUDED.tax_registration_number,registration_type=EXCLUDED.registration_type,default_tax_type_id=EXCLUDED.default_tax_type_id,
        default_tax_profile_version_id=EXCLUDED.default_tax_profile_version_id,tax_jurisdiction=EXCLUDED.tax_jurisdiction,place_of_supply=EXCLUDED.place_of_supply,
        intra_state_enabled=EXCLUDED.intra_state_enabled,inter_state_enabled=EXCLUDED.inter_state_enabled,configuration=EXCLUDED.configuration,
        updated_at=now(),updated_by=p_user_id;
    SELECT to_jsonb(s) INTO v_new FROM public.business_tax_settings s WHERE s.business_id=p_business_id;
    INSERT INTO public.tax_audit_logs (business_id,entity_type,entity_id,action,old_values,new_values,changed_by,actor_user_id)
    VALUES (p_business_id,'business_tax_settings',p_business_id,'updated',v_old,v_new,p_user_id,p_user_id);
    RETURN v_new;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_get_business_tax_settings(p_user_id UUID,p_business_id UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v_result JSONB;
BEGIN
    PERFORM public.fn_tax_assert_view(p_user_id,p_business_id);
    SELECT to_jsonb(s) INTO v_result FROM public.business_tax_settings s WHERE s.business_id=p_business_id;
    RETURN COALESCE(v_result,'{}'::jsonb);
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_assign_product_tax(p_user_id UUID,p_business_id UUID,p_product_id UUID,p_profile_id UUID,p_version_id UUID,p_effective_from TIMESTAMPTZ,p_effective_to TIMESTAMPTZ,p_source VARCHAR,p_mapping_rule_id UUID,p_manual_override BOOLEAN)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v_id UUID; v_old JSONB; v_profile UUID;
BEGIN
    PERFORM public.fn_tax_assert_manage(p_user_id,p_business_id);
    IF NOT EXISTS (SELECT 1 FROM public.products pr WHERE pr.business_id=p_business_id AND pr.id=p_product_id AND pr.deleted_at IS NULL) THEN RAISE EXCEPTION 'Product not found'; END IF;
    SELECT tax_profile_id INTO v_profile FROM public.tax_profile_versions v WHERE v.business_id=p_business_id AND v.id=p_version_id AND v.tax_profile_id=p_profile_id AND v.version_status IN ('active','draft','scheduled');
    IF NOT FOUND THEN RAISE EXCEPTION 'Inactive or incompatible tax profile version'; END IF;
    SELECT to_jsonb(a) INTO v_old FROM public.product_tax_assignments a WHERE a.business_id=p_business_id AND a.product_id=p_product_id AND a.assignment_status='active';
    UPDATE public.product_tax_assignments SET assignment_status='superseded',updated_at=now(),updated_by=p_user_id WHERE business_id=p_business_id AND product_id=p_product_id AND assignment_status='active';
    INSERT INTO public.product_tax_assignments (business_id,product_id,tax_profile_id,tax_profile_version_id,effective_from,effective_to,assignment_status,assignment_source,tax_mapping_rule_id,is_manual_override,created_by)
    VALUES (p_business_id,p_product_id,p_profile_id,p_version_id,COALESCE(p_effective_from,now()),p_effective_to,'active',p_source,p_mapping_rule_id,p_manual_override,p_user_id)
    RETURNING id INTO v_id;
    INSERT INTO public.product_tax_assignment_history (business_id,product_id,old_assignment,new_assignment,changed_by,source,tax_mapping_rule_id)
    VALUES (p_business_id,p_product_id,v_old,(SELECT to_jsonb(a) FROM public.product_tax_assignments a WHERE a.id=v_id),p_user_id,p_source,p_mapping_rule_id);
    RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_preview_product_tax_mapping(p_user_id UUID,p_business_id UUID,p_product_id UUID,p_hsn_sac_code VARCHAR,p_category_id UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v_rule RECORD; v_result JSONB;
BEGIN
    PERFORM public.fn_tax_assert_view(p_user_id,p_business_id);
    SELECT r.*,rs.manual_override_allowed INTO v_rule
    FROM public.tax_mapping_rules r JOIN public.tax_mapping_rule_sets rs ON rs.business_id=r.business_id AND rs.id=r.rule_set_id
    WHERE r.business_id=p_business_id AND r.is_active=true AND rs.rule_set_status='active'
      AND ((r.match_scope='product' AND r.product_id=p_product_id)
        OR (r.match_scope='hsn_sac' AND upper(r.hsn_sac_code)=upper(COALESCE(p_hsn_sac_code,'')))
        OR (r.match_scope IN ('category','subcategory') AND r.category_id=p_category_id)
        OR r.match_scope='business_default')
    ORDER BY r.priority,r.created_at LIMIT 1;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('matched',false,'reason','No valid active tax mapping rule exists');
    END IF;
    SELECT jsonb_build_object('matched',true,'tax_profile_id',v_version.tax_profile_id,'tax_profile_version_id',v_version.id,'version_number',v_version.version_number,
        'tax_mapping_rule_id',v_rule.id,'match_scope',v_rule.match_scope,'reason','Matched active rule: '||v_rule.match_scope,'manual_override_allowed',v_rule.manual_override_allowed)
    INTO v_result FROM public.tax_profile_versions v_version WHERE v_version.id=v_rule.tax_profile_version_id;
    INSERT INTO public.tax_mapping_history (business_id,product_id,hsn_sac_code,category_id,tax_profile_id,tax_profile_version_id,tax_mapping_rule_id,resolution_reason,source,resolved_by)
    VALUES (p_business_id,p_product_id,p_hsn_sac_code,p_category_id,(v_result->>'tax_profile_id')::uuid,(v_result->>'tax_profile_version_id')::uuid,v_rule.id,v_result->>'reason','preview',p_user_id);
    RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_tax_audit_history(p_user_id UUID,p_business_id UUID,p_limit INTEGER DEFAULT 100)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v_result JSONB;
BEGIN
    PERFORM public.fn_tax_assert_view(p_user_id,p_business_id);
    SELECT COALESCE(jsonb_agg(row_to_json(a)::jsonb ORDER BY a.changed_at DESC),'[]'::jsonb)
    INTO v_result FROM (SELECT * FROM public.tax_audit_logs WHERE business_id=p_business_id ORDER BY changed_at DESC LIMIT GREATEST(1,LEAST(p_limit,500))) a;
    RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_create_tax_profile_version(p_user_id UUID,p_business_id UUID,p_tax_profile_id UUID,p_version_number INTEGER,p_tax_type_id UUID,p_calculation_mode VARCHAR,p_rounding_mode VARCHAR,p_rounding_precision SMALLINT,p_effective_from TIMESTAMPTZ,p_effective_to TIMESTAMPTZ,p_version_notes TEXT,p_components JSONB)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v_id UUID; v_item JSONB; v_component UUID; v_order SMALLINT; v_rate NUMERIC(7,4); v_meta RECORD;
BEGIN
    PERFORM public.fn_tax_assert_manage(p_user_id,p_business_id);
    IF p_calculation_mode NOT IN ('exclusive','inclusive') THEN RAISE EXCEPTION 'Invalid calculation mode'; END IF;
    IF p_rounding_mode NOT IN ('half_up','half_even','down','up') THEN RAISE EXCEPTION 'Invalid rounding mode'; END IF;
    IF p_effective_from IS NOT NULL AND p_effective_to IS NOT NULL AND p_effective_to<=p_effective_from THEN RAISE EXCEPTION 'Invalid effective period'; END IF;
    IF p_components IS NULL OR jsonb_typeof(p_components)<>'array' OR jsonb_array_length(p_components)=0 THEN RAISE EXCEPTION 'At least one tax component is required'; END IF;
    IF EXISTS (SELECT 1 FROM public.tax_profile_versions v WHERE v.business_id=p_business_id AND v.tax_profile_id=p_tax_profile_id AND v.version_number=p_version_number) THEN RAISE EXCEPTION 'Duplicate tax profile version number'; END IF;
    IF EXISTS (
        SELECT 1 FROM public.tax_profile_versions v
        WHERE v.business_id=p_business_id AND v.tax_profile_id=p_tax_profile_id
          AND v.version_status IN ('draft','scheduled','active')
          AND p_effective_from IS NOT NULL
          AND (v.effective_from IS NULL OR v.effective_from < COALESCE(p_effective_to,'infinity'::timestamptz))
          AND (v.effective_to IS NULL OR v.effective_to > p_effective_from)
    ) THEN RAISE EXCEPTION 'Overlapping tax profile version effective period'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.tax_profiles p WHERE p.business_id=p_business_id AND p.id=p_tax_profile_id AND p.is_active AND p.deleted_at IS NULL) THEN RAISE EXCEPTION 'Active tax profile not found'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.tax_types t WHERE t.business_id=p_business_id AND t.id=p_tax_type_id AND t.is_active AND t.deleted_at IS NULL) THEN RAISE EXCEPTION 'Active tax type not found'; END IF;

    INSERT INTO public.tax_profile_versions (business_id,tax_profile_id,version_number,tax_type_id,calculation_mode,rounding_mode,rounding_precision,effective_from,effective_to,version_status,version_notes,created_by)
    VALUES (p_business_id,p_tax_profile_id,p_version_number,p_tax_type_id,p_calculation_mode,p_rounding_mode,p_rounding_precision,p_effective_from,p_effective_to,'draft',p_version_notes,p_user_id)
    RETURNING id INTO v_id;

    FOR v_item IN SELECT value FROM jsonb_array_elements(p_components) LOOP
        v_component:=NULLIF(v_item->>'tax_component_id','')::uuid;
        v_order:=COALESCE((v_item->>'calculation_order')::smallint,1);
        v_rate:=COALESCE((v_item->>'tax_rate')::numeric(7,4),0);
        IF v_component IS NULL OR v_order<=0 OR v_rate<0 OR v_rate>100 THEN RAISE EXCEPTION 'Invalid tax profile component configuration'; END IF;
        SELECT c.component_code,c.component_name,c.jurisdiction_level,c.calculation_type,c.fixed_amount,c.calculation_dependency_id,c.conditional_rules
        INTO v_meta FROM public.tax_components c WHERE c.business_id=p_business_id AND c.id=v_component AND c.is_active AND c.deleted_at IS NULL;
        IF NOT FOUND THEN RAISE EXCEPTION 'Active tax component not found'; END IF;
        INSERT INTO public.tax_profile_version_components (business_id,tax_profile_version_id,tax_component_id,component_code_snapshot,component_name_snapshot,jurisdiction_snapshot,
            tax_rate,calculation_order,calculation_type,fixed_amount,calculation_dependency_component_id,conditional_rules_snapshot,relevant_configuration_snapshot,created_by)
        VALUES (p_business_id,v_id,v_component,v_meta.component_code,v_meta.component_name,v_meta.jurisdiction_level,v_rate,v_order,v_meta.calculation_type,v_meta.fixed_amount,
            v_meta.calculation_dependency_id,v_meta.conditional_rules,jsonb_build_object('calculation_type',v_meta.calculation_type,'fixed_amount',v_meta.fixed_amount),p_user_id);
    END LOOP;

    INSERT INTO public.tax_audit_logs (business_id,entity_type,entity_id,action,new_values,changed_by,actor_user_id,tax_profile_id,tax_profile_version_id)
    VALUES (p_business_id,'tax_profile_version',v_id,'created',jsonb_build_object('version_number',p_version_number,'calculation_mode',p_calculation_mode),p_user_id,p_user_id,p_tax_profile_id,v_id);
    RETURN v_id;
END;
$$;

ALTER FUNCTION public.fn_create_tax_profile_version(UUID,UUID,UUID,INTEGER,UUID,VARCHAR,VARCHAR,SMALLINT,TIMESTAMPTZ,TIMESTAMPTZ,TEXT,JSONB) OWNER TO nokshighor_tax_writer;
REVOKE ALL ON FUNCTION public.fn_create_tax_profile_version(UUID,UUID,UUID,INTEGER,UUID,VARCHAR,VARCHAR,SMALLINT,TIMESTAMPTZ,TIMESTAMPTZ,TEXT,JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_create_tax_profile_version(UUID,UUID,UUID,INTEGER,UUID,VARCHAR,VARCHAR,SMALLINT,TIMESTAMPTZ,TIMESTAMPTZ,TEXT,JSONB) TO nokshighor_app;

ALTER FUNCTION public.fn_tax_assert_manage(UUID,UUID) OWNER TO nokshighor_tax_writer;
ALTER FUNCTION public.fn_tax_assert_view(UUID,UUID) OWNER TO nokshighor_tax_writer;
ALTER FUNCTION public.fn_create_tax_type(UUID,UUID,VARCHAR,VARCHAR,TEXT) OWNER TO nokshighor_tax_writer;
ALTER FUNCTION public.fn_create_tax_component(UUID,UUID,VARCHAR,VARCHAR,VARCHAR,TEXT) OWNER TO nokshighor_tax_writer;
ALTER FUNCTION public.fn_create_tax_profile(UUID,UUID,VARCHAR,VARCHAR,TEXT) OWNER TO nokshighor_tax_writer;
ALTER FUNCTION public.fn_update_tax_type(UUID,UUID,UUID,VARCHAR,VARCHAR,TEXT,BOOLEAN) OWNER TO nokshighor_tax_writer;
ALTER FUNCTION public.fn_update_tax_component(UUID,UUID,UUID,VARCHAR,VARCHAR,VARCHAR,TEXT,VARCHAR,NUMERIC,SMALLINT,UUID,JSONB,BOOLEAN) OWNER TO nokshighor_tax_writer;
ALTER FUNCTION public.fn_update_tax_profile(UUID,UUID,UUID,VARCHAR,VARCHAR,TEXT,BOOLEAN) OWNER TO nokshighor_tax_writer;
ALTER FUNCTION public.fn_list_tax_types(UUID,UUID) OWNER TO nokshighor_tax_writer;
ALTER FUNCTION public.fn_list_tax_components(UUID,UUID) OWNER TO nokshighor_tax_writer;
ALTER FUNCTION public.fn_list_tax_profiles(UUID,UUID) OWNER TO nokshighor_tax_writer;
ALTER FUNCTION public.fn_upsert_business_tax_settings(UUID,UUID,JSONB) OWNER TO nokshighor_tax_writer;
ALTER FUNCTION public.fn_get_business_tax_settings(UUID,UUID) OWNER TO nokshighor_tax_writer;
ALTER FUNCTION public.fn_assign_product_tax(UUID,UUID,UUID,UUID,UUID,TIMESTAMPTZ,TIMESTAMPTZ,VARCHAR,UUID,BOOLEAN) OWNER TO nokshighor_tax_writer;
ALTER FUNCTION public.fn_preview_product_tax_mapping(UUID,UUID,UUID,VARCHAR,UUID) OWNER TO nokshighor_tax_writer;
ALTER FUNCTION public.fn_tax_audit_history(UUID,UUID,INTEGER) OWNER TO nokshighor_tax_writer;

GRANT EXECUTE ON FUNCTION public.fn_tax_assert_manage(UUID,UUID) TO nokshighor_app;
GRANT EXECUTE ON FUNCTION public.fn_tax_assert_view(UUID,UUID) TO nokshighor_app;
GRANT EXECUTE ON FUNCTION public.fn_create_tax_type(UUID,UUID,VARCHAR,VARCHAR,TEXT) TO nokshighor_app;
GRANT EXECUTE ON FUNCTION public.fn_create_tax_component(UUID,UUID,VARCHAR,VARCHAR,VARCHAR,TEXT) TO nokshighor_app;
GRANT EXECUTE ON FUNCTION public.fn_create_tax_profile(UUID,UUID,VARCHAR,VARCHAR,TEXT) TO nokshighor_app;
GRANT EXECUTE ON FUNCTION public.fn_update_tax_type(UUID,UUID,UUID,VARCHAR,VARCHAR,TEXT,BOOLEAN) TO nokshighor_app;
GRANT EXECUTE ON FUNCTION public.fn_update_tax_component(UUID,UUID,UUID,VARCHAR,VARCHAR,VARCHAR,TEXT,VARCHAR,NUMERIC,SMALLINT,UUID,JSONB,BOOLEAN) TO nokshighor_app;
GRANT EXECUTE ON FUNCTION public.fn_update_tax_profile(UUID,UUID,UUID,VARCHAR,VARCHAR,TEXT,BOOLEAN) TO nokshighor_app;
GRANT EXECUTE ON FUNCTION public.fn_list_tax_types(UUID,UUID) TO nokshighor_app;
GRANT EXECUTE ON FUNCTION public.fn_list_tax_components(UUID,UUID) TO nokshighor_app;
GRANT EXECUTE ON FUNCTION public.fn_list_tax_profiles(UUID,UUID) TO nokshighor_app;
GRANT EXECUTE ON FUNCTION public.fn_upsert_business_tax_settings(UUID,UUID,JSONB) TO nokshighor_app;
GRANT EXECUTE ON FUNCTION public.fn_get_business_tax_settings(UUID,UUID) TO nokshighor_app;
GRANT EXECUTE ON FUNCTION public.fn_assign_product_tax(UUID,UUID,UUID,UUID,UUID,TIMESTAMPTZ,TIMESTAMPTZ,VARCHAR,UUID,BOOLEAN) TO nokshighor_app;
GRANT EXECUTE ON FUNCTION public.fn_preview_product_tax_mapping(UUID,UUID,UUID,VARCHAR,UUID) TO nokshighor_app;
GRANT EXECUTE ON FUNCTION public.fn_tax_audit_history(UUID,UUID,INTEGER) TO nokshighor_app;

COMMIT;
