BEGIN;

DO $migration$
DECLARE
    v_version RECORD;
    v_latest_number INTEGER;
BEGIN
    FOR v_version IN
        SELECT v.id, v.business_id, v.tax_profile_id, v.version_number, v.version_status
        FROM public.tax_profile_versions v
        ORDER BY v.business_id, v.tax_profile_id, v.version_number
        FOR UPDATE
    LOOP
        SELECT MAX(other.version_number)
        INTO v_latest_number
        FROM public.tax_profile_versions other
        WHERE other.business_id = v_version.business_id
          AND other.tax_profile_id = v_version.tax_profile_id;

        IF v_version.version_number < v_latest_number
           AND v_version.version_status <> 'inactive' THEN
            UPDATE public.tax_profile_versions
            SET version_status = 'inactive',
                updated_at = now()
            WHERE id = v_version.id
              AND business_id = v_version.business_id;

            INSERT INTO public.tax_audit_logs (
                business_id, entity_type, entity_id, action,
                old_values, new_values, changed_by, source, remarks,
                tax_profile_id, tax_profile_version_id
            )
            VALUES (
                v_version.business_id, 'tax_profile_version', v_version.id,
                'status_changed',
                jsonb_build_object('version_status', v_version.version_status),
                jsonb_build_object('version_status', 'inactive'),
                NULL, 'migration', 'Historical version marked inactive',
                v_version.tax_profile_id, v_version.id
            );
        END IF;
    END LOOP;
END;
$migration$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_tax_profile_version_single_active
    ON public.tax_profile_versions (business_id, tax_profile_id)
    WHERE version_status = 'active';

CREATE OR REPLACE FUNCTION public.fn_tax_inactivate_prior_profile_versions()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_previous RECORD;
    v_latest_number INTEGER;
BEGIN
    SELECT COALESCE(MAX(v.version_number), 0) + 1
    INTO v_latest_number
    FROM public.tax_profile_versions v
    WHERE v.business_id = NEW.business_id
      AND v.tax_profile_id = NEW.tax_profile_id
      AND v.id <> NEW.id;

    IF NEW.version_number <> v_latest_number THEN
        RAISE EXCEPTION 'Invalid tax profile version sequence';
    END IF;

    FOR v_previous IN
        SELECT v.id, v.tax_profile_id, v.version_status
        FROM public.tax_profile_versions v
        WHERE v.business_id = NEW.business_id
          AND v.tax_profile_id = NEW.tax_profile_id
          AND v.version_number < NEW.version_number
          AND v.version_status <> 'inactive'
        FOR UPDATE
    LOOP
        UPDATE public.tax_profile_versions
        SET version_status = 'inactive',
            updated_at = now(),
            updated_by = NEW.created_by
        WHERE id = v_previous.id
          AND business_id = NEW.business_id;

        INSERT INTO public.tax_audit_logs (
            business_id, entity_type, entity_id, action,
            old_values, new_values, changed_by, actor_user_id,
            tax_profile_id, tax_profile_version_id
        )
        VALUES (
            NEW.business_id, 'tax_profile_version', v_previous.id,
            'status_changed',
            jsonb_build_object('version_status', v_previous.version_status),
            jsonb_build_object('version_status', 'inactive'),
            NEW.created_by, NEW.created_by,
            v_previous.tax_profile_id, v_previous.id
        );
    END LOOP;

    RETURN NEW;
END;
$function$;

ALTER FUNCTION public.fn_tax_inactivate_prior_profile_versions()
    OWNER TO nokshighor_tax_writer;
REVOKE ALL ON FUNCTION public.fn_tax_inactivate_prior_profile_versions()
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_tax_inactivate_prior_profile_versions()
    TO nokshighor_tax_writer;

DROP TRIGGER IF EXISTS trg_tax_inactivate_prior_profile_versions
    ON public.tax_profile_versions;
CREATE TRIGGER trg_tax_inactivate_prior_profile_versions
    AFTER INSERT ON public.tax_profile_versions
    FOR EACH ROW
    EXECUTE FUNCTION public.fn_tax_inactivate_prior_profile_versions();

CREATE OR REPLACE FUNCTION public.fn_set_tax_profile_version_status(
    p_user_id UUID,
    p_business_id UUID,
    p_version_id UUID,
    p_is_active BOOLEAN
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_profile_id UUID;
    v_version_number INTEGER;
    v_old_status VARCHAR(20);
    v_new_status VARCHAR(20);
    v_previous RECORD;
BEGIN
    PERFORM public.fn_tax_assert_manage(p_user_id, p_business_id);

    SELECT v.tax_profile_id, v.version_number, v.version_status
    INTO v_profile_id, v_version_number, v_old_status
    FROM public.tax_profile_versions v
    WHERE v.id = p_version_id
      AND v.business_id = p_business_id;

    IF v_profile_id IS NULL THEN
        RAISE EXCEPTION 'Tax profile version not found';
    END IF;

    PERFORM 1
    FROM public.tax_profiles p
    WHERE p.id = v_profile_id
      AND p.business_id = p_business_id
    FOR UPDATE;

    IF p_is_active AND EXISTS (
        SELECT 1
        FROM public.tax_profile_versions v
        WHERE v.business_id = p_business_id
          AND v.tax_profile_id = v_profile_id
          AND v.version_number > v_version_number
    ) THEN
        RAISE EXCEPTION 'Only the latest tax profile version can be active';
    END IF;

    SELECT v.version_status
    INTO v_old_status
    FROM public.tax_profile_versions v
    WHERE v.id = p_version_id
      AND v.business_id = p_business_id
    FOR UPDATE;

    IF p_is_active THEN
        FOR v_previous IN
            SELECT v.id, v.version_status
            FROM public.tax_profile_versions v
            WHERE v.business_id = p_business_id
              AND v.tax_profile_id = v_profile_id
              AND v.id <> p_version_id
              AND v.version_status = 'active'
            FOR UPDATE
        LOOP
            UPDATE public.tax_profile_versions
            SET version_status = 'inactive',
                updated_at = now(),
                updated_by = p_user_id
            WHERE id = v_previous.id
              AND business_id = p_business_id;

            INSERT INTO public.tax_audit_logs (
                business_id, entity_type, entity_id, action,
                old_values, new_values, changed_by, actor_user_id,
                tax_profile_id, tax_profile_version_id
            )
            VALUES (
                p_business_id, 'tax_profile_version', v_previous.id,
                'status_changed',
                jsonb_build_object('version_status', v_previous.version_status),
                jsonb_build_object('version_status', 'inactive'),
                p_user_id, p_user_id, v_profile_id, v_previous.id
            );
        END LOOP;

        v_new_status := 'active';
    ELSE
        v_new_status := 'inactive';
    END IF;

    UPDATE public.tax_profile_versions
    SET version_status = v_new_status,
        effective_from = CASE
            WHEN v_new_status = 'active' THEN COALESCE(effective_from, now())
            ELSE effective_from
        END,
        updated_at = now(),
        updated_by = p_user_id
    WHERE id = p_version_id
      AND business_id = p_business_id;

    INSERT INTO public.tax_audit_logs (
        business_id, entity_type, entity_id, action,
        old_values, new_values, changed_by, actor_user_id,
        tax_profile_id, tax_profile_version_id
    )
    VALUES (
        p_business_id, 'tax_profile_version', p_version_id,
        'status_changed',
        jsonb_build_object('version_status', v_old_status),
        jsonb_build_object('version_status', v_new_status),
        p_user_id, p_user_id, v_profile_id, p_version_id
    );

    RETURN TRUE;
END;
$function$;

ALTER FUNCTION public.fn_set_tax_profile_version_status(UUID, UUID, UUID, BOOLEAN)
    OWNER TO nokshighor_tax_writer;
REVOKE ALL ON FUNCTION public.fn_set_tax_profile_version_status(UUID, UUID, UUID, BOOLEAN)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_set_tax_profile_version_status(UUID, UUID, UUID, BOOLEAN)
    TO nokshighor_app;

COMMIT;
