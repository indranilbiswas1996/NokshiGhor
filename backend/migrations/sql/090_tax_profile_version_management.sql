BEGIN;

ALTER TABLE public.tax_profile_versions
    DROP CONSTRAINT chk_tax_version_status,
    ADD CONSTRAINT chk_tax_version_status
        CHECK (
            version_status IN (
                'draft',
                'scheduled',
                'active',
                'inactive',
                'retired',
                'cancelled'
            )
        );

CREATE OR REPLACE FUNCTION public.fn_create_tax_profile_version(
    p_user_id UUID,
    p_business_id UUID,
    p_tax_profile_id UUID,
    p_version_number INTEGER,
    p_tax_type_id UUID,
    p_calculation_mode VARCHAR,
    p_rounding_mode VARCHAR,
    p_rounding_precision SMALLINT,
    p_effective_from TIMESTAMPTZ,
    p_effective_to TIMESTAMPTZ,
    p_version_notes TEXT,
    p_components JSONB
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_id UUID;
    v_item JSONB;
    v_component UUID;
    v_order SMALLINT;
    v_rate NUMERIC(7,4);
    v_profile_rate NUMERIC(12,4);
    v_component_total NUMERIC(12,4);
    v_meta RECORD;
BEGIN
    PERFORM public.fn_tax_assert_manage(p_user_id, p_business_id);

    IF p_version_number <= 0 THEN
        RAISE EXCEPTION 'Invalid version number';
    END IF;
    IF p_calculation_mode NOT IN ('exclusive', 'inclusive') THEN
        RAISE EXCEPTION 'Invalid calculation mode';
    END IF;
    IF p_rounding_mode NOT IN ('half_up', 'half_even', 'down', 'up') THEN
        RAISE EXCEPTION 'Invalid rounding mode';
    END IF;
    IF p_rounding_precision NOT BETWEEN 0 AND 4 THEN
        RAISE EXCEPTION 'Invalid rounding precision';
    END IF;
    IF p_effective_from IS NOT NULL
       AND p_effective_to IS NOT NULL
       AND p_effective_to <= p_effective_from THEN
        RAISE EXCEPTION 'Invalid effective period';
    END IF;
    IF p_components IS NULL
       OR jsonb_typeof(p_components) <> 'array'
       OR jsonb_array_length(p_components) = 0 THEN
        RAISE EXCEPTION 'At least one tax component is required';
    END IF;
    IF EXISTS (
        SELECT 1
        FROM public.tax_profile_versions v
        WHERE v.business_id = p_business_id
          AND v.tax_profile_id = p_tax_profile_id
          AND v.version_number = p_version_number
    ) THEN
        RAISE EXCEPTION 'Duplicate tax profile version number';
    END IF;
    IF EXISTS (
        SELECT 1
        FROM public.tax_profile_versions v
        WHERE v.business_id = p_business_id
          AND v.tax_profile_id = p_tax_profile_id
          AND v.version_status IN ('draft', 'scheduled', 'active')
          AND p_effective_from IS NOT NULL
          AND (v.effective_from IS NULL OR v.effective_from < COALESCE(p_effective_to, 'infinity'::timestamptz))
          AND (v.effective_to IS NULL OR v.effective_to > p_effective_from)
    ) THEN
        RAISE EXCEPTION 'Overlapping tax profile version effective period';
    END IF;

    SELECT p.total_rate
    INTO v_profile_rate
    FROM public.tax_profiles p
    WHERE p.business_id = p_business_id
      AND p.id = p_tax_profile_id
      AND p.is_active
      AND p.deleted_at IS NULL;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Active tax profile not found';
    END IF;
    IF NOT EXISTS (
        SELECT 1
        FROM public.tax_types t
        WHERE t.business_id = p_business_id
          AND t.id = p_tax_type_id
          AND t.is_active
          AND t.deleted_at IS NULL
    ) THEN
        RAISE EXCEPTION 'Active tax type not found';
    END IF;

    SELECT COALESCE(SUM((component->>'tax_rate')::NUMERIC(7,4)), 0)
    INTO v_component_total
    FROM jsonb_array_elements(p_components) AS components(component);
    IF v_component_total <> v_profile_rate THEN
        RAISE EXCEPTION 'Tax component total must exactly match tax profile total';
    END IF;
    IF EXISTS (
        SELECT 1
        FROM public.tax_profile_versions v
        WHERE v.business_id = p_business_id
          AND v.tax_profile_id = p_tax_profile_id
          AND v.tax_type_id = p_tax_type_id
          AND v.calculation_mode = p_calculation_mode
          AND v.rounding_mode = p_rounding_mode
          AND v.rounding_precision = p_rounding_precision
          AND (
              SELECT COUNT(*)
              FROM public.tax_profile_version_components c
              WHERE c.business_id = v.business_id
                AND c.tax_profile_version_id = v.id
          ) = jsonb_array_length(p_components)
          AND NOT EXISTS (
              SELECT 1
              FROM jsonb_array_elements(p_components) AS requested(item)
              WHERE NOT EXISTS (
                  SELECT 1
                  FROM public.tax_profile_version_components c
                  WHERE c.business_id = v.business_id
                    AND c.tax_profile_version_id = v.id
                    AND c.tax_component_id = NULLIF(requested.item->>'tax_component_id', '')::UUID
                    AND c.tax_rate = (requested.item->>'tax_rate')::NUMERIC(7,4)
                    AND c.calculation_order = COALESCE(
                        (requested.item->>'calculation_order')::SMALLINT,
                        1
                    )
              )
          )
    ) THEN
        RAISE EXCEPTION 'Duplicate tax profile version details';
    END IF;

    INSERT INTO public.tax_profile_versions (
        business_id, tax_profile_id, version_number, tax_type_id,
        calculation_mode, rounding_mode, rounding_precision,
        effective_from, effective_to, version_status, version_notes, created_by
    )
    VALUES (
        p_business_id, p_tax_profile_id, p_version_number, p_tax_type_id,
        p_calculation_mode, p_rounding_mode, p_rounding_precision,
        p_effective_from, p_effective_to, 'draft', p_version_notes, p_user_id
    )
    RETURNING id INTO v_id;

    FOR v_item IN SELECT value FROM jsonb_array_elements(p_components) LOOP
        v_component := NULLIF(v_item->>'tax_component_id', '')::UUID;
        v_order := COALESCE((v_item->>'calculation_order')::SMALLINT, 1);
        v_rate := COALESCE((v_item->>'tax_rate')::NUMERIC(7,4), 0);
        IF v_component IS NULL OR v_order <= 0 OR v_rate < 0 OR v_rate > 100 THEN
            RAISE EXCEPTION 'Invalid tax profile component configuration';
        END IF;

        SELECT c.component_code, c.component_name, c.jurisdiction_level,
               c.calculation_type, c.fixed_amount,
               c.calculation_dependency_id, c.conditional_rules
        INTO v_meta
        FROM public.tax_components c
        WHERE c.business_id = p_business_id
          AND c.id = v_component
          AND c.is_active
          AND c.deleted_at IS NULL;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Active tax component not found';
        END IF;

        INSERT INTO public.tax_profile_version_components (
            business_id, tax_profile_version_id, tax_component_id,
            component_code_snapshot, component_name_snapshot, jurisdiction_snapshot,
            tax_rate, calculation_order, calculation_type, fixed_amount,
            calculation_dependency_component_id, conditional_rules_snapshot,
            relevant_configuration_snapshot, created_by
        )
        VALUES (
            p_business_id, v_id, v_component, v_meta.component_code,
            v_meta.component_name, v_meta.jurisdiction_level, v_rate,
            v_order, v_meta.calculation_type, v_meta.fixed_amount,
            v_meta.calculation_dependency_id, v_meta.conditional_rules,
            jsonb_build_object(
                'calculation_type', v_meta.calculation_type,
                'fixed_amount', v_meta.fixed_amount
            ),
            p_user_id
        );
    END LOOP;

    INSERT INTO public.tax_audit_logs (
        business_id, entity_type, entity_id, action, new_values,
        changed_by, actor_user_id, tax_profile_id, tax_profile_version_id
    )
    VALUES (
        p_business_id, 'tax_profile_version', v_id, 'created',
        jsonb_build_object(
            'version_number', p_version_number,
            'calculation_mode', p_calculation_mode
        ),
        p_user_id, p_user_id, p_tax_profile_id, v_id
    );

    RETURN v_id;
END;
$function$;

ALTER FUNCTION public.fn_create_tax_profile_version(
    UUID, UUID, UUID, INTEGER, UUID, VARCHAR, VARCHAR, SMALLINT,
    TIMESTAMPTZ, TIMESTAMPTZ, TEXT, JSONB
) OWNER TO nokshighor_tax_writer;
REVOKE ALL ON FUNCTION public.fn_create_tax_profile_version(
    UUID, UUID, UUID, INTEGER, UUID, VARCHAR, VARCHAR, SMALLINT,
    TIMESTAMPTZ, TIMESTAMPTZ, TEXT, JSONB
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_create_tax_profile_version(
    UUID, UUID, UUID, INTEGER, UUID, VARCHAR, VARCHAR, SMALLINT,
    TIMESTAMPTZ, TIMESTAMPTZ, TEXT, JSONB
) TO nokshighor_app;

CREATE OR REPLACE FUNCTION public.fn_list_tax_profile_versions(
    p_user_id UUID,
    p_business_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_result JSONB;
BEGIN
    PERFORM public.fn_tax_assert_view(p_user_id, p_business_id);

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', v.id,
            'business_id', v.business_id,
            'tax_profile_id', v.tax_profile_id,
            'version_number', v.version_number,
            'tax_type_id', v.tax_type_id,
            'calculation_mode', v.calculation_mode,
            'rounding_mode', v.rounding_mode,
            'rounding_precision', v.rounding_precision,
            'effective_from', v.effective_from,
            'effective_to', v.effective_to,
            'version_status', v.version_status,
            'version_notes', v.version_notes,
            'created_at', v.created_at,
            'components',
            COALESCE((
                SELECT jsonb_agg(
                    jsonb_build_object(
                        'id', c.id,
                        'tax_component_id', c.tax_component_id,
                        'component_code_snapshot', c.component_code_snapshot,
                        'component_name_snapshot', c.component_name_snapshot,
                        'jurisdiction_snapshot', c.jurisdiction_snapshot,
                        'tax_rate', c.tax_rate,
                        'calculation_order', c.calculation_order
                    )
                    ORDER BY c.calculation_order
                )
                FROM public.tax_profile_version_components c
                WHERE c.business_id = v.business_id
                  AND c.tax_profile_version_id = v.id
            ), '[]'::JSONB)
        )
        ORDER BY v.created_at DESC, v.version_number DESC
    ), '[]'::JSONB)
    INTO v_result
    FROM public.tax_profile_versions v
    WHERE v.business_id = p_business_id;

    RETURN v_result;
END;
$function$;

ALTER FUNCTION public.fn_list_tax_profile_versions(UUID, UUID)
    OWNER TO nokshighor_tax_writer;
REVOKE ALL ON FUNCTION public.fn_list_tax_profile_versions(UUID, UUID)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_list_tax_profile_versions(UUID, UUID)
    TO nokshighor_app;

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
    v_old_status VARCHAR(20);
    v_new_status VARCHAR(20);
    v_previous RECORD;
BEGIN
    PERFORM public.fn_tax_assert_manage(p_user_id, p_business_id);

    SELECT v.tax_profile_id
    INTO v_profile_id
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
                old_values, new_values, changed_by
            )
            VALUES (
                p_business_id, 'tax_profile_version', v_previous.id,
                'status_changed',
                jsonb_build_object('version_status', v_previous.version_status),
                jsonb_build_object('version_status', 'inactive'),
                p_user_id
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
        old_values, new_values, changed_by
    )
    VALUES (
        p_business_id, 'tax_profile_version', p_version_id,
        'status_changed',
        jsonb_build_object('version_status', v_old_status),
        jsonb_build_object('version_status', v_new_status),
        p_user_id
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
