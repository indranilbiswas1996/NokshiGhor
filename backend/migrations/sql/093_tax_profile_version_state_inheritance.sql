BEGIN;

CREATE OR REPLACE FUNCTION public.fn_tax_inactivate_prior_profile_versions()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_previous RECORD;
    v_latest_number INTEGER;
    v_previous_status VARCHAR(20);
    v_new_status VARCHAR(20);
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

    SELECT v.version_status
    INTO v_previous_status
    FROM public.tax_profile_versions v
    WHERE v.business_id = NEW.business_id
      AND v.tax_profile_id = NEW.tax_profile_id
      AND v.version_number < NEW.version_number
    ORDER BY v.version_number DESC
    LIMIT 1;

    v_new_status := CASE
        WHEN v_previous_status = 'active' THEN 'active'
        ELSE 'inactive'
    END;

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

    UPDATE public.tax_profile_versions
    SET version_status = v_new_status,
        effective_from = CASE
            WHEN v_new_status = 'active' THEN COALESCE(effective_from, now())
            ELSE effective_from
        END,
        updated_at = now(),
        updated_by = NEW.created_by
    WHERE id = NEW.id
      AND business_id = NEW.business_id;

    INSERT INTO public.tax_audit_logs (
        business_id, entity_type, entity_id, action,
        old_values, new_values, changed_by, actor_user_id,
        tax_profile_id, tax_profile_version_id
    )
    VALUES (
        NEW.business_id, 'tax_profile_version', NEW.id,
        'status_changed',
        jsonb_build_object('version_status', NEW.version_status),
        jsonb_build_object('version_status', v_new_status),
        NEW.created_by, NEW.created_by,
        NEW.tax_profile_id, NEW.id
    );

    RETURN NEW;
END;
$function$;

ALTER FUNCTION public.fn_tax_inactivate_prior_profile_versions()
    OWNER TO nokshighor_tax_writer;
REVOKE ALL ON FUNCTION public.fn_tax_inactivate_prior_profile_versions()
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_tax_inactivate_prior_profile_versions()
    TO nokshighor_tax_writer;

COMMIT;
