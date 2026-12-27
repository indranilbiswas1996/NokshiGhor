BEGIN;

ALTER TABLE public.business_tax_settings
    ADD COLUMN IF NOT EXISTS input_tax_recoverable BOOLEAN NOT NULL DEFAULT FALSE;

GRANT INSERT (
    business_id,
    timezone_name,
    default_tax_profile_version_id,
    country,
    state,
    region,
    tax_registration_number,
    registration_type,
    default_tax_type_id,
    tax_jurisdiction,
    place_of_supply,
    intra_state_enabled,
    inter_state_enabled,
    configuration,
    input_tax_recoverable,
    created_by,
    updated_by,
    updated_at
)
ON public.business_tax_settings TO nokshighor_tax_writer;

GRANT UPDATE (
    timezone_name,
    default_tax_profile_version_id,
    country,
    state,
    region,
    tax_registration_number,
    registration_type,
    default_tax_type_id,
    tax_jurisdiction,
    place_of_supply,
    intra_state_enabled,
    inter_state_enabled,
    configuration,
    input_tax_recoverable,
    updated_at,
    updated_by
)
ON public.business_tax_settings TO nokshighor_tax_writer;

CREATE OR REPLACE FUNCTION public.fn_upsert_business_tax_settings(
    p_user_id UUID,
    p_business_id UUID,
    p_settings JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_old JSONB;
    v_new JSONB;
BEGIN
    PERFORM public.fn_tax_assert_manage(p_user_id, p_business_id);

    SELECT to_jsonb(settings)
    INTO v_old
    FROM public.business_tax_settings settings
    WHERE settings.business_id = p_business_id;

    INSERT INTO public.business_tax_settings (
        business_id,
        timezone_name,
        default_tax_profile_version_id,
        country,
        state,
        region,
        tax_registration_number,
        registration_type,
        default_tax_type_id,
        tax_jurisdiction,
        place_of_supply,
        intra_state_enabled,
        inter_state_enabled,
        configuration,
        input_tax_recoverable,
        created_by,
        updated_by,
        updated_at
    )
    VALUES (
        p_business_id,
        COALESCE(p_settings->>'timezone_name', 'Asia/Kolkata'),
        NULLIF(p_settings->>'default_tax_profile_version_id', '')::UUID,
        p_settings->>'country',
        p_settings->>'state',
        p_settings->>'region',
        p_settings->>'tax_registration_number',
        p_settings->>'registration_type',
        NULLIF(p_settings->>'default_tax_type_id', '')::UUID,
        p_settings->>'tax_jurisdiction',
        p_settings->>'place_of_supply',
        COALESCE((p_settings->>'intra_state_enabled')::BOOLEAN, TRUE),
        COALESCE((p_settings->>'inter_state_enabled')::BOOLEAN, TRUE),
        COALESCE(p_settings->'configuration', '{}'::JSONB),
        COALESCE((p_settings->>'input_tax_recoverable')::BOOLEAN, FALSE),
        p_user_id,
        p_user_id,
        NOW()
    )
    ON CONFLICT (business_id) DO UPDATE SET
        timezone_name = EXCLUDED.timezone_name,
        country = EXCLUDED.country,
        state = EXCLUDED.state,
        region = EXCLUDED.region,
        tax_registration_number = EXCLUDED.tax_registration_number,
        registration_type = EXCLUDED.registration_type,
        default_tax_type_id = EXCLUDED.default_tax_type_id,
        default_tax_profile_version_id = EXCLUDED.default_tax_profile_version_id,
        tax_jurisdiction = EXCLUDED.tax_jurisdiction,
        place_of_supply = EXCLUDED.place_of_supply,
        intra_state_enabled = EXCLUDED.intra_state_enabled,
        inter_state_enabled = EXCLUDED.inter_state_enabled,
        configuration = EXCLUDED.configuration,
        input_tax_recoverable = EXCLUDED.input_tax_recoverable,
        updated_at = NOW(),
        updated_by = p_user_id;

    SELECT to_jsonb(settings)
    INTO v_new
    FROM public.business_tax_settings settings
    WHERE settings.business_id = p_business_id;

    INSERT INTO public.tax_audit_logs (
        business_id,
        entity_type,
        entity_id,
        action,
        old_values,
        new_values,
        changed_by,
        actor_user_id
    )
    VALUES (
        p_business_id,
        'business_tax_settings',
        p_business_id,
        'updated',
        v_old,
        v_new,
        p_user_id,
        p_user_id
    );

    RETURN v_new;
END;
$function$;

ALTER FUNCTION public.fn_upsert_business_tax_settings(UUID, UUID, JSONB)
    OWNER TO nokshighor_tax_writer;
REVOKE ALL ON FUNCTION public.fn_upsert_business_tax_settings(UUID, UUID, JSONB)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_upsert_business_tax_settings(UUID, UUID, JSONB)
    TO nokshighor_app;

COMMIT;
