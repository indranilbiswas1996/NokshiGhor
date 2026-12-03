BEGIN;

CREATE OR REPLACE FUNCTION public.fn_create_tax_mapping_rule_set(p_user_id UUID,p_business_id UUID,p_rule_set_code VARCHAR,p_version_number INTEGER,p_manual_override_allowed BOOLEAN,p_conflict_policy VARCHAR,p_effective_from TIMESTAMPTZ,p_effective_to TIMESTAMPTZ)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v_id UUID;
BEGIN
    PERFORM public.fn_tax_assert_manage(p_user_id,p_business_id);
    IF btrim(COALESCE(p_rule_set_code,''))='' OR p_version_number<=0 THEN RAISE EXCEPTION 'Invalid mapping rule set'; END IF;
    IF p_conflict_policy NOT IN ('highest_priority','manual_review','no_assignment') THEN RAISE EXCEPTION 'Invalid conflict policy'; END IF;
    IF p_effective_from IS NOT NULL AND p_effective_to IS NOT NULL AND p_effective_to<=p_effective_from THEN RAISE EXCEPTION 'Invalid mapping rule period'; END IF;
    INSERT INTO public.tax_mapping_rule_sets (business_id,rule_set_code,version_number,rule_set_status,effective_from,effective_to,manual_override_allowed,conflict_policy,created_by)
    VALUES (p_business_id,btrim(p_rule_set_code),p_version_number,'draft',p_effective_from,p_effective_to,p_manual_override_allowed,p_conflict_policy,p_user_id)
    RETURNING id INTO v_id;
    INSERT INTO public.tax_audit_logs (business_id,entity_type,entity_id,action,new_values,changed_by,actor_user_id)
    VALUES (p_business_id,'tax_mapping_rule_set',v_id,'created',jsonb_build_object('rule_set_code',btrim(p_rule_set_code),'version_number',p_version_number),p_user_id,p_user_id);
    RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_create_tax_mapping_rule(p_user_id UUID,p_business_id UUID,p_rule_set_id UUID,p_tax_profile_version_id UUID,p_match_scope VARCHAR,p_product_id UUID,p_hsn_sac_code VARCHAR,p_category_id UUID)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v_id UUID;
BEGIN
    PERFORM public.fn_tax_assert_manage(p_user_id,p_business_id);
    IF NOT EXISTS (SELECT 1 FROM public.tax_mapping_rule_sets rs WHERE rs.business_id=p_business_id AND rs.id=p_rule_set_id) THEN RAISE EXCEPTION 'Mapping rule set not found'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.tax_profile_versions v WHERE v.business_id=p_business_id AND v.id=p_tax_profile_version_id) THEN RAISE EXCEPTION 'Tax profile version not found'; END IF;
    IF p_match_scope NOT IN ('product','hsn_sac','subcategory','category','business_default') THEN RAISE EXCEPTION 'Invalid mapping scope'; END IF;

    INSERT INTO public.tax_mapping_rules (business_id,rule_set_id,tax_profile_version_id,match_scope,product_id,hsn_sac_code,category_id,is_active,created_by)
    VALUES (p_business_id,p_rule_set_id,p_tax_profile_version_id,p_match_scope,p_product_id,NULLIF(btrim(COALESCE(p_hsn_sac_code,'')),''),p_category_id,true,p_user_id)
    RETURNING id INTO v_id;

    INSERT INTO public.tax_audit_logs (business_id,entity_type,entity_id,action,new_values,changed_by,actor_user_id,tax_profile_version_id)
    VALUES (p_business_id,'tax_mapping_rule',v_id,'created',jsonb_build_object('match_scope',p_match_scope,'tax_profile_version_id',p_tax_profile_version_id),p_user_id,p_user_id,p_tax_profile_version_id);
    RETURN v_id;
END;
$$;

ALTER FUNCTION public.fn_create_tax_mapping_rule_set(UUID,UUID,VARCHAR,INTEGER,BOOLEAN,VARCHAR,TIMESTAMPTZ,TIMESTAMPTZ) OWNER TO nokshighor_tax_writer;
ALTER FUNCTION public.fn_create_tax_mapping_rule(UUID,UUID,UUID,UUID,VARCHAR,UUID,VARCHAR,UUID) OWNER TO nokshighor_tax_writer;
REVOKE ALL ON FUNCTION public.fn_create_tax_mapping_rule_set(UUID,UUID,VARCHAR,INTEGER,BOOLEAN,VARCHAR,TIMESTAMPTZ,TIMESTAMPTZ) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_create_tax_mapping_rule(UUID,UUID,UUID,UUID,VARCHAR,UUID,VARCHAR,UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_create_tax_mapping_rule_set(UUID,UUID,VARCHAR,INTEGER,BOOLEAN,VARCHAR,TIMESTAMPTZ,TIMESTAMPTZ) TO nokshighor_app;
GRANT EXECUTE ON FUNCTION public.fn_create_tax_mapping_rule(UUID,UUID,UUID,UUID,VARCHAR,UUID,VARCHAR,UUID) TO nokshighor_app;

COMMIT;
