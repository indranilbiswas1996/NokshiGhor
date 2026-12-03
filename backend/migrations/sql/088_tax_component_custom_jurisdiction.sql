BEGIN;

ALTER TABLE public.tax_components
    DROP CONSTRAINT chk_tax_component_jurisdiction,
    ADD CONSTRAINT chk_tax_component_jurisdiction
        CHECK (char_length(btrim(jurisdiction_level)) BETWEEN 1 AND 30);

CREATE OR REPLACE FUNCTION public.fn_create_tax_component(
    p_user_id UUID,
    p_business_id UUID,
    p_component_code VARCHAR,
    p_component_name VARCHAR,
    p_jurisdiction_level VARCHAR,
    p_description TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_id UUID;
    v_jurisdiction_level TEXT;
BEGIN
    PERFORM public.fn_tax_assert_manage(p_user_id, p_business_id);

    IF NULLIF(BTRIM(p_component_code), '') IS NULL
       OR NULLIF(BTRIM(p_component_name), '') IS NULL THEN
        RAISE EXCEPTION 'Invalid tax component details';
    END IF;

    v_jurisdiction_level := NULLIF(BTRIM(p_jurisdiction_level), '');
    IF v_jurisdiction_level IS NULL
       OR char_length(v_jurisdiction_level) > 30 THEN
        RAISE EXCEPTION 'Tax component jurisdiction must be 1 to 30 characters';
    END IF;

    INSERT INTO public.tax_components (
        business_id,
        component_code,
        component_name,
        jurisdiction_level,
        description,
        created_by
    )
    VALUES (
        p_business_id,
        BTRIM(p_component_code),
        BTRIM(p_component_name),
        v_jurisdiction_level,
        p_description,
        p_user_id
    )
    RETURNING id INTO v_id;

    INSERT INTO public.tax_audit_logs (
        business_id,
        entity_type,
        entity_id,
        action,
        new_values,
        changed_by,
        actor_user_id
    )
    VALUES (
        p_business_id,
        'tax_component',
        v_id,
        'created',
        jsonb_build_object(
            'component_code', BTRIM(p_component_code),
            'component_name', BTRIM(p_component_name),
            'jurisdiction_level', v_jurisdiction_level
        ),
        p_user_id,
        p_user_id
    );

    RETURN v_id;
END;
$$;

COMMIT;
