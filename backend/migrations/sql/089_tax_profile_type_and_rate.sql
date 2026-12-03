BEGIN;

ALTER TABLE public.tax_profiles
    ADD COLUMN tax_type_id UUID,
    ADD COLUMN total_rate NUMERIC(12,4) NOT NULL DEFAULT 0;

ALTER TABLE public.tax_profiles
    ADD CONSTRAINT fk_tax_profiles_tax_type
        FOREIGN KEY (business_id, tax_type_id)
        REFERENCES public.tax_types (business_id, id)
        ON DELETE RESTRICT,
    ADD CONSTRAINT chk_tax_profiles_total_rate
        CHECK (total_rate >= 0);

WITH ranked_versions AS (
    SELECT
        v.id,
        v.business_id,
        v.tax_profile_id,
        v.tax_type_id,
        ROW_NUMBER() OVER (
            PARTITION BY v.business_id, v.tax_profile_id
            ORDER BY v.version_number DESC, v.created_at DESC
        ) AS version_rank
    FROM public.tax_profile_versions v
),
latest_versions AS (
    SELECT
        v.business_id,
        v.tax_profile_id,
        v.tax_type_id,
        COALESCE(SUM(c.tax_rate), 0)::NUMERIC(12,4) AS total_rate
    FROM ranked_versions v
    LEFT JOIN public.tax_profile_version_components c
        ON c.business_id = v.business_id
        AND c.tax_profile_version_id = v.id
    WHERE v.version_rank = 1
    GROUP BY v.business_id, v.tax_profile_id, v.tax_type_id
)
UPDATE public.tax_profiles p
SET tax_type_id = v.tax_type_id,
    total_rate = v.total_rate
FROM latest_versions v
WHERE p.business_id = v.business_id
    AND p.id = v.tax_profile_id;

GRANT SELECT (tax_type_id, total_rate)
ON public.tax_profiles TO nokshighor_tax_writer;

GRANT SELECT (id, business_id, tax_name, is_active, deleted_at)
ON public.tax_types TO nokshighor_tax_writer;

CREATE OR REPLACE FUNCTION public.fn_create_tax_profile_config(
    p_user_id UUID,
    p_business_id UUID,
    p_tax_type_id UUID,
    p_profile_code VARCHAR,
    p_description TEXT,
    p_total_rate NUMERIC
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_id UUID;
BEGIN
    PERFORM public.fn_tax_assert_manage(p_user_id, p_business_id);

    IF btrim(COALESCE(p_profile_code, '')) = '' THEN
        RAISE EXCEPTION 'Profile code is required';
    END IF;

    IF p_total_rate IS NULL OR p_total_rate < 0 OR p_total_rate > 99999999.9999 THEN
        RAISE EXCEPTION 'Invalid tax profile total rate';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.tax_types t
        WHERE t.id = p_tax_type_id
            AND t.business_id = p_business_id
            AND t.is_active
            AND t.deleted_at IS NULL
    ) THEN
        RAISE EXCEPTION 'An active tax type is required';
    END IF;

    INSERT INTO public.tax_profiles (
        business_id,
        profile_code,
        profile_name,
        description,
        tax_type_id,
        total_rate,
        created_by
    )
    VALUES (
        p_business_id,
        btrim(p_profile_code),
        btrim(p_profile_code),
        p_description,
        p_tax_type_id,
        p_total_rate,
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
        actor_user_id,
        tax_profile_id
    )
    VALUES (
        p_business_id,
        'tax_profile',
        v_id,
        'created',
        jsonb_build_object(
            'profile_code', btrim(p_profile_code),
            'tax_type_id', p_tax_type_id,
            'total_rate', p_total_rate
        ),
        p_user_id,
        p_user_id,
        v_id
    );

    RETURN v_id;
END;
$$;

ALTER FUNCTION public.fn_create_tax_profile_config(UUID, UUID, UUID, VARCHAR, TEXT, NUMERIC)
    OWNER TO nokshighor_tax_writer;
REVOKE ALL ON FUNCTION public.fn_create_tax_profile_config(UUID, UUID, UUID, VARCHAR, TEXT, NUMERIC)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_create_tax_profile_config(UUID, UUID, UUID, VARCHAR, TEXT, NUMERIC)
    TO nokshighor_app;

CREATE OR REPLACE FUNCTION public.fn_list_tax_profiles(p_user_id UUID, p_business_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_result JSONB;
BEGIN
    PERFORM public.fn_tax_assert_view(p_user_id, p_business_id);

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'id', p.id,
                'profile_code', p.profile_code,
                'profile_name', p.profile_name,
                'description', p.description,
                'tax_type_id', p.tax_type_id,
                'tax_type_name', t.tax_name,
                'total_rate', p.total_rate,
                'is_active', p.is_active
            )
            ORDER BY p.profile_name
        ),
        '[]'::jsonb
    )
    INTO v_result
    FROM public.tax_profiles p
    LEFT JOIN public.tax_types t
        ON t.id = p.tax_type_id
        AND t.business_id = p.business_id
    WHERE p.business_id = p_business_id
        AND p.deleted_at IS NULL;

    RETURN v_result;
END;
$$;

ALTER FUNCTION public.fn_list_tax_profiles(UUID, UUID)
    OWNER TO nokshighor_tax_writer;
REVOKE ALL ON FUNCTION public.fn_list_tax_profiles(UUID, UUID)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_list_tax_profiles(UUID, UUID)
    TO nokshighor_app;

COMMIT;
