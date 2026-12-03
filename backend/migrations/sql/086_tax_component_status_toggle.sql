BEGIN;

CREATE OR REPLACE FUNCTION public.fn_set_tax_component_status(
    p_user_id UUID,
    p_business_id UUID,
    p_component_id UUID,
    p_is_active BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_old JSONB;
    v_new JSONB;
BEGIN
    PERFORM public.fn_tax_assert_manage(p_user_id, p_business_id);

    SELECT to_jsonb(c)
    INTO v_old
    FROM public.tax_components c
    WHERE c.business_id = p_business_id
      AND c.id = p_component_id
      AND c.deleted_at IS NULL
    FOR UPDATE;

    IF v_old IS NULL THEN
        RAISE EXCEPTION 'Tax component not found';
    END IF;

    UPDATE public.tax_components
    SET is_active = p_is_active,
        updated_at = now(),
        updated_by = p_user_id
    WHERE business_id = p_business_id
      AND id = p_component_id
      AND deleted_at IS NULL;

    SELECT to_jsonb(c)
    INTO v_new
    FROM public.tax_components c
    WHERE c.business_id = p_business_id
      AND c.id = p_component_id;

    INSERT INTO public.tax_audit_logs (
        business_id, entity_type, entity_id, action,
        old_values, new_values, changed_by, actor_user_id
    )
    VALUES (
        p_business_id, 'tax_component', p_component_id, 'status_changed',
        v_old, v_new, p_user_id, p_user_id
    );

    RETURN v_new;
END;
$$;

ALTER FUNCTION public.fn_set_tax_component_status(UUID,UUID,UUID,BOOLEAN)
OWNER TO nokshighor_tax_writer;

REVOKE ALL ON FUNCTION public.fn_set_tax_component_status(UUID,UUID,UUID,BOOLEAN)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.fn_set_tax_component_status(UUID,UUID,UUID,BOOLEAN)
TO nokshighor_app;

COMMIT;
