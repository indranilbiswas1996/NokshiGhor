BEGIN;

CREATE OR REPLACE FUNCTION public.fn_remove_tax_mapping_rule(
    p_user_id UUID,
    p_business_id UUID,
    p_rule_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_rule public.tax_mapping_rules%ROWTYPE;
BEGIN
    PERFORM public.fn_tax_assert_manage(p_user_id, p_business_id);

    SELECT rule.*
    INTO v_rule
    FROM public.tax_mapping_rules rule
    JOIN public.tax_mapping_rule_sets rule_set
      ON rule_set.business_id = rule.business_id
     AND rule_set.id = rule.rule_set_id
    WHERE rule.business_id = p_business_id
      AND rule.id = p_rule_id
      AND rule.is_active
      AND rule_set.rule_set_status = 'draft'
    FOR UPDATE OF rule;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Only active rules in a draft rule set can be removed';
    END IF;

    UPDATE public.tax_mapping_rules
    SET is_active = FALSE
    WHERE business_id = p_business_id
      AND id = p_rule_id;

    INSERT INTO public.tax_audit_logs (
        business_id,
        entity_type,
        entity_id,
        action,
        old_values,
        new_values,
        changed_by,
        actor_user_id,
        tax_profile_version_id
    )
    VALUES (
        p_business_id,
        'tax_mapping_rule',
        p_rule_id,
        'removed_from_draft',
        to_jsonb(v_rule),
        jsonb_build_object('is_active', FALSE),
        p_user_id,
        p_user_id,
        v_rule.tax_profile_version_id
    );

    RETURN TRUE;
END;
$function$;

ALTER FUNCTION public.fn_remove_tax_mapping_rule(UUID, UUID, UUID)
    OWNER TO nokshighor_tax_writer;

REVOKE ALL ON FUNCTION public.fn_remove_tax_mapping_rule(UUID, UUID, UUID)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_remove_tax_mapping_rule(UUID, UUID, UUID)
    TO nokshighor_app;

COMMIT;
