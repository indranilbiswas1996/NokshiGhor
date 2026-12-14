BEGIN;

CREATE OR REPLACE FUNCTION public.fn_list_tax_mapping_data(
    p_user_id UUID,
    p_business_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_rule_sets JSONB;
    v_rules JSONB;
BEGIN
    PERFORM public.fn_tax_assert_view(p_user_id, p_business_id);

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'id', rule_set.id,
                'rule_set_code', rule_set.rule_set_code,
                'version_number', rule_set.version_number,
                'rule_set_status', rule_set.rule_set_status,
                'manual_override_allowed', rule_set.manual_override_allowed,
                'conflict_policy', rule_set.conflict_policy,
                'effective_from', rule_set.effective_from,
                'effective_to', rule_set.effective_to,
                'schedule_id', schedule.id,
                'schedule_status', schedule.schedule_status,
                'created_at', rule_set.created_at
            )
            ORDER BY rule_set.created_at DESC
        ),
        '[]'::jsonb
    )
    INTO v_rule_sets
    FROM public.tax_mapping_rule_sets rule_set
    LEFT JOIN public.tax_schedules schedule
      ON schedule.business_id = rule_set.business_id
     AND schedule.rule_set_id = rule_set.id
     AND schedule.schedule_type = 'mapping_activation'
    WHERE rule_set.business_id = p_business_id;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'id', rule.id,
                'rule_set_id', rule.rule_set_id,
                'tax_profile_version_id', rule.tax_profile_version_id,
                'match_scope', rule.match_scope,
                'product_id', rule.product_id,
                'product_name', product.product_name,
                'product_sku', product.sku,
                'hsn_sac_code', rule.hsn_sac_code,
                'category_id', rule.category_id,
                'category_name', category.category_name,
                'priority', rule.priority,
                'is_active', rule.is_active,
                'tax_profile_id', version.tax_profile_id,
                'profile_code', profile.profile_code,
                'profile_name', profile.profile_name,
                'version_number', version.version_number,
                'version_status', version.version_status,
                'rule_set_code', rule_set.rule_set_code,
                'rule_set_version', rule_set.version_number,
                'rule_set_status', rule_set.rule_set_status
            )
            ORDER BY rule_set.created_at DESC, rule.priority, rule.created_at
        ),
        '[]'::jsonb
    )
    INTO v_rules
    FROM public.tax_mapping_rules rule
    JOIN public.tax_mapping_rule_sets rule_set
      ON rule_set.business_id = rule.business_id
     AND rule_set.id = rule.rule_set_id
    JOIN public.tax_profile_versions version
      ON version.business_id = rule.source_business_id
     AND version.id = rule.tax_profile_version_id
    JOIN public.tax_profiles profile
      ON profile.business_id = version.business_id
     AND profile.id = version.tax_profile_id
    LEFT JOIN public.products product
      ON product.business_id = rule.business_id
     AND product.id = rule.product_id
    LEFT JOIN public.categories category
      ON category.business_id = rule.business_id
     AND category.id = rule.category_id
    WHERE rule.business_id = p_business_id;

    RETURN jsonb_build_object('rule_sets', v_rule_sets, 'rules', v_rules);
END;
$function$;

CREATE OR REPLACE FUNCTION public.fn_list_tax_mapping_categories(
    p_user_id UUID,
    p_business_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_categories JSONB;
BEGIN
    PERFORM public.fn_tax_assert_view(p_user_id, p_business_id);

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'id', category.id,
                'parent_id', category.parent_id,
                'category_name', category.category_name,
                'is_active', category.is_active
            )
            ORDER BY category.parent_id NULLS FIRST, LOWER(category.category_name)
        ),
        '[]'::jsonb
    )
    INTO v_categories
    FROM public.categories category
    WHERE category.business_id = p_business_id
      AND category.is_active
      AND category.deleted_at IS NULL;

    RETURN v_categories;
END;
$function$;

CREATE OR REPLACE FUNCTION public.fn_schedule_tax_mapping_rule_set(
    p_user_id UUID,
    p_business_id UUID,
    p_rule_set_id UUID,
    p_effective_at TIMESTAMPTZ
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_rule_set public.tax_mapping_rule_sets%ROWTYPE;
    v_schedule_id UUID;
    v_timezone_name VARCHAR(64);
BEGIN
    PERFORM public.fn_tax_assert_manage(p_user_id, p_business_id);

    IF p_effective_at <= now() THEN
        RAISE EXCEPTION 'Mapping effective time must be in the future';
    END IF;

    PERFORM 1
    FROM public.businesses
    WHERE id = p_business_id
    FOR UPDATE;

    SELECT *
    INTO v_rule_set
    FROM public.tax_mapping_rule_sets
    WHERE business_id = p_business_id
      AND id = p_rule_set_id
      AND rule_set_status = 'draft'
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Only a draft mapping rule set can be scheduled';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.tax_mapping_rules rule
        WHERE rule.business_id = p_business_id
          AND rule.rule_set_id = p_rule_set_id
          AND rule.is_active
    ) THEN
        RAISE EXCEPTION 'Add at least one active rule before scheduling';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.tax_schedules schedule
        WHERE schedule.business_id = p_business_id
          AND schedule.schedule_type = 'mapping_activation'
          AND schedule.schedule_status = 'pending'
          AND schedule.effective_at >= p_effective_at
    ) THEN
        RAISE EXCEPTION 'Schedule mapping changes in chronological order';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.tax_mapping_rules rule
        JOIN public.tax_profile_versions version
          ON version.business_id = rule.source_business_id
         AND version.id = rule.tax_profile_version_id
        LEFT JOIN public.business_tax_profile_version_assignments assignment
          ON assignment.business_id = p_business_id
         AND assignment.source_business_id = version.business_id
         AND assignment.tax_profile_version_id = version.id
         AND assignment.is_active
        WHERE rule.business_id = p_business_id
          AND rule.rule_set_id = p_rule_set_id
          AND rule.is_active
          AND (
              version.version_status NOT IN ('active', 'draft', 'scheduled')
              OR version.effective_from > p_effective_at
              OR (version.effective_to IS NOT NULL AND version.effective_to <= p_effective_at)
              OR (
                  version.business_id <> p_business_id
                  AND (
                      assignment.tax_profile_version_id IS NULL
                      OR version.version_status NOT IN ('active', 'scheduled')
                  )
              )
          )
    ) THEN
        RAISE EXCEPTION 'Every active rule must use a valid tax version available to this business at the scheduled time';
    END IF;

    INSERT INTO public.business_tax_profile_version_assignments (
        business_id,
        source_business_id,
        tax_profile_version_id,
        is_active,
        created_by
    )
    SELECT DISTINCT
        p_business_id,
        version.business_id,
        version.id,
        TRUE,
        p_user_id
    FROM public.tax_mapping_rules rule
    JOIN public.tax_profile_versions version
      ON version.business_id = rule.source_business_id
     AND version.id = rule.tax_profile_version_id
    WHERE rule.business_id = p_business_id
      AND rule.rule_set_id = p_rule_set_id
      AND rule.is_active
      AND version.business_id = p_business_id
    ON CONFLICT (business_id, source_business_id, tax_profile_version_id)
    DO UPDATE SET is_active = TRUE, updated_at = now(), updated_by = p_user_id;

    UPDATE public.tax_profile_versions previous_version
    SET effective_to = p_effective_at,
        updated_at = now(),
        updated_by = p_user_id
    WHERE previous_version.business_id = p_business_id
      AND previous_version.version_status = 'active'
      AND (previous_version.effective_from IS NULL OR previous_version.effective_from < p_effective_at)
      AND (previous_version.effective_to IS NULL OR previous_version.effective_to > p_effective_at)
      AND EXISTS (
          SELECT 1
          FROM public.tax_mapping_rules rule
          JOIN public.tax_profile_versions next_version
            ON next_version.business_id = rule.source_business_id
           AND next_version.id = rule.tax_profile_version_id
          WHERE rule.business_id = p_business_id
            AND rule.rule_set_id = p_rule_set_id
            AND rule.is_active
            AND next_version.business_id = p_business_id
            AND next_version.tax_profile_id = previous_version.tax_profile_id
            AND next_version.id <> previous_version.id
      );

    UPDATE public.tax_profile_versions version
    SET version_status = 'scheduled',
        effective_from = COALESCE(version.effective_from, p_effective_at),
        updated_at = now(),
        updated_by = p_user_id
    WHERE version.business_id = p_business_id
      AND version.version_status = 'draft'
      AND EXISTS (
          SELECT 1
          FROM public.tax_mapping_rules rule
          WHERE rule.business_id = p_business_id
            AND rule.rule_set_id = p_rule_set_id
            AND rule.is_active
            AND rule.source_business_id = version.business_id
            AND rule.tax_profile_version_id = version.id
      );

    UPDATE public.tax_mapping_rule_sets
    SET effective_to = p_effective_at,
        updated_at = now(),
        updated_by = p_user_id
    WHERE business_id = p_business_id
      AND id <> p_rule_set_id
      AND rule_set_status IN ('active', 'scheduled')
      AND (effective_from IS NULL OR effective_from < p_effective_at)
      AND (effective_to IS NULL OR effective_to > p_effective_at);

    UPDATE public.tax_mapping_rule_sets
    SET rule_set_status = 'scheduled',
        effective_from = p_effective_at,
        effective_to = NULL,
        updated_at = now(),
        updated_by = p_user_id
    WHERE business_id = p_business_id
      AND id = p_rule_set_id;

    SELECT COALESCE(settings.timezone_name, 'Asia/Kolkata')
    INTO v_timezone_name
    FROM public.business_tax_settings settings
    WHERE settings.business_id = p_business_id;
    v_timezone_name := COALESCE(v_timezone_name, 'Asia/Kolkata');

    INSERT INTO public.tax_schedules (
        business_id,
        rule_set_id,
        target_entity_type,
        target_entity_id,
        effective_at,
        timezone_name,
        schedule_status,
        scheduled_by,
        schedule_type
    )
    VALUES (
        p_business_id,
        p_rule_set_id,
        'tax_mapping_rule_set',
        p_rule_set_id,
        p_effective_at,
        v_timezone_name,
        'pending',
        p_user_id,
        'mapping_activation'
    )
    RETURNING id INTO v_schedule_id;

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
        'tax_mapping_rule_set',
        p_rule_set_id,
        'scheduled',
        to_jsonb(v_rule_set),
        jsonb_build_object(
            'rule_set_status', 'scheduled',
            'effective_at', p_effective_at,
            'schedule_id', v_schedule_id
        ),
        p_user_id,
        p_user_id
    );

    RETURN v_schedule_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.fn_cancel_tax_mapping_schedule(
    p_user_id UUID,
    p_business_id UUID,
    p_schedule_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_schedule public.tax_schedules%ROWTYPE;
    v_next_effective_at TIMESTAMPTZ;
BEGIN
    PERFORM public.fn_tax_assert_manage(p_user_id, p_business_id);

    SELECT *
    INTO v_schedule
    FROM public.tax_schedules
    WHERE business_id = p_business_id
      AND id = p_schedule_id
      AND schedule_type = 'mapping_activation'
      AND schedule_status = 'pending'
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Pending mapping schedule not found';
    END IF;

    SELECT schedule.effective_at
    INTO v_next_effective_at
    FROM public.tax_schedules schedule
    WHERE schedule.business_id = p_business_id
      AND schedule.schedule_type = 'mapping_activation'
      AND schedule.schedule_status = 'pending'
      AND schedule.effective_at > v_schedule.effective_at
    ORDER BY schedule.effective_at
    LIMIT 1;

    UPDATE public.tax_schedules
    SET schedule_status = 'cancelled',
        cancelled_at = now(),
        cancelled_by = p_user_id,
        last_error = NULL
    WHERE business_id = p_business_id
      AND id = p_schedule_id;

    UPDATE public.tax_mapping_rule_sets
    SET rule_set_status = 'cancelled',
        updated_at = now(),
        updated_by = p_user_id
    WHERE business_id = p_business_id
      AND id = v_schedule.rule_set_id;

    UPDATE public.tax_mapping_rule_sets
    SET effective_to = v_next_effective_at,
        updated_at = now(),
        updated_by = p_user_id
    WHERE business_id = p_business_id
      AND id <> v_schedule.rule_set_id
      AND rule_set_status IN ('active', 'scheduled')
      AND effective_to = v_schedule.effective_at;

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
        'tax_mapping_rule_set',
        v_schedule.rule_set_id,
        'schedule_cancelled',
        to_jsonb(v_schedule),
        jsonb_build_object('schedule_status', 'cancelled'),
        p_user_id,
        p_user_id
    );

    RETURN TRUE;
END;
$function$;

CREATE OR REPLACE FUNCTION public.fn_preview_product_tax_mapping_at(
    p_user_id UUID,
    p_business_id UUID,
    p_product_id UUID,
    p_hsn_sac_code VARCHAR,
    p_category_id UUID,
    p_effective_at TIMESTAMPTZ
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_rule RECORD;
    v_product_category_id UUID;
    v_parent_category_id UUID;
    v_effective_at TIMESTAMPTZ := COALESCE(p_effective_at, now());
    v_result JSONB;
BEGIN
    PERFORM public.fn_tax_assert_view(p_user_id, p_business_id);

    SELECT product.category_id, category.parent_id
    INTO v_product_category_id, v_parent_category_id
    FROM public.products product
    LEFT JOIN public.categories category
      ON category.business_id = product.business_id
     AND category.id = product.category_id
    WHERE product.business_id = p_business_id
      AND product.id = p_product_id;

    v_product_category_id := COALESCE(v_product_category_id, p_category_id);
    IF v_product_category_id = p_category_id AND v_parent_category_id IS NULL THEN
        SELECT category.parent_id
        INTO v_parent_category_id
        FROM public.categories category
        WHERE category.business_id = p_business_id
          AND category.id = v_product_category_id;
    END IF;

    SELECT rule.*, rule_set.manual_override_allowed
    INTO v_rule
    FROM public.tax_mapping_rules rule
    JOIN public.tax_mapping_rule_sets rule_set
      ON rule_set.business_id = rule.business_id
     AND rule_set.id = rule.rule_set_id
    JOIN public.tax_profile_versions version
      ON version.business_id = rule.source_business_id
     AND version.id = rule.tax_profile_version_id
     AND version.version_status IN ('active', 'scheduled')
     AND (version.effective_from IS NULL OR version.effective_from <= v_effective_at)
     AND (version.effective_to IS NULL OR version.effective_to > v_effective_at)
    JOIN public.business_tax_profile_version_assignments assignment
      ON assignment.business_id = p_business_id
     AND assignment.source_business_id = rule.source_business_id
     AND assignment.tax_profile_version_id = rule.tax_profile_version_id
     AND assignment.is_active
    WHERE rule.business_id = p_business_id
      AND rule.is_active
      AND rule_set.rule_set_status IN ('active', 'scheduled')
      AND (rule_set.effective_from IS NULL OR rule_set.effective_from <= v_effective_at)
      AND (rule_set.effective_to IS NULL OR rule_set.effective_to > v_effective_at)
      AND (
          rule_set.rule_set_status = 'active'
          OR EXISTS (
              SELECT 1
              FROM public.tax_schedules schedule
              WHERE schedule.business_id = p_business_id
                AND schedule.rule_set_id = rule_set.id
                AND schedule.schedule_type = 'mapping_activation'
                AND schedule.schedule_status IN ('pending', 'activated')
                AND schedule.effective_at <= v_effective_at
          )
      )
      AND (
          (rule.match_scope = 'product' AND rule.product_id = p_product_id)
          OR (
              rule.match_scope = 'hsn_sac'
              AND UPPER(rule.hsn_sac_code) = UPPER(COALESCE(p_hsn_sac_code, ''))
          )
          OR (
              rule.match_scope = 'subcategory'
              AND rule.category_id = v_product_category_id
              AND v_parent_category_id IS NOT NULL
          )
          OR (
              rule.match_scope = 'category'
              AND rule.category_id = COALESCE(v_parent_category_id, v_product_category_id)
          )
          OR rule.match_scope = 'business_default'
      )
    ORDER BY rule.priority, rule.created_at
    LIMIT 1;

    IF NOT FOUND THEN
        RETURN jsonb_build_object(
            'matched', FALSE,
            'reason', 'No active mapping rule applies at the selected time',
            'effective_at', v_effective_at
        );
    END IF;

    SELECT jsonb_build_object(
        'matched', TRUE,
        'tax_profile_id', version.tax_profile_id,
        'tax_profile_version_id', version.id,
        'profile_code', profile.profile_code,
        'profile_name', profile.profile_name,
        'version_number', version.version_number,
        'tax_mapping_rule_id', v_rule.id,
        'match_scope', v_rule.match_scope,
        'reason', 'Matched ' || v_rule.match_scope || ' rule',
        'effective_at', v_effective_at,
        'manual_override_allowed', v_rule.manual_override_allowed
    )
    INTO v_result
    FROM public.tax_profile_versions version
    JOIN public.tax_profiles profile
      ON profile.business_id = version.business_id
     AND profile.id = version.tax_profile_id
    WHERE version.business_id = v_rule.source_business_id
      AND version.id = v_rule.tax_profile_version_id;

    INSERT INTO public.tax_mapping_history (
        business_id,
        product_id,
        hsn_sac_code,
        category_id,
        tax_profile_id,
        tax_profile_version_id,
        tax_mapping_rule_id,
        resolution_reason,
        source,
        resolved_by
    )
    VALUES (
        p_business_id,
        p_product_id,
        p_hsn_sac_code,
        v_product_category_id,
        (v_result->>'tax_profile_id')::UUID,
        (v_result->>'tax_profile_version_id')::UUID,
        v_rule.id,
        v_result->>'reason',
        'preview',
        p_user_id
    );

    RETURN v_result;
END;
$function$;

DO $migration$
DECLARE
    v_definition TEXT;
    v_updated TEXT;
    v_join_anchor TEXT;
    v_rule_insert_anchor TEXT;
BEGIN
    v_definition := pg_catalog.pg_get_functiondef(
        'public.fn_create_tax_mapping_rule(uuid,uuid,uuid,uuid,character varying,uuid,character varying,uuid)'::REGPROCEDURE
    );
    v_definition := replace(v_definition, E'\r\n', E'\n');
    v_updated := v_definition;

    v_join_anchor :=
        '    JOIN public.business_tax_profile_version_assignments a' || E'\n' ||
        '      ON a.business_id = p_business_id' || E'\n' ||
        '     AND a.source_business_id = v.business_id' || E'\n' ||
        '     AND a.tax_profile_version_id = v.id' || E'\n' ||
        '     AND a.is_active' || E'\n' ||
        '    WHERE v.id = p_tax_profile_version_id';
    v_updated := replace(
        v_updated,
        v_join_anchor,
        '    LEFT JOIN public.business_tax_profile_version_assignments a' || E'\n' ||
        '      ON a.business_id = p_business_id' || E'\n' ||
        '     AND a.source_business_id = v.business_id' || E'\n' ||
        '     AND a.tax_profile_version_id = v.id' || E'\n' ||
        '     AND a.is_active' || E'\n' ||
        '    WHERE v.id = p_tax_profile_version_id' || E'\n' ||
        '      AND (v.business_id = p_business_id OR a.id IS NOT NULL)'
    );

    v_rule_insert_anchor := '    INSERT INTO public.tax_mapping_rules (';
    v_updated := replace(
        v_updated,
        v_rule_insert_anchor,
        '    IF v_source_business_id = p_business_id THEN' || E'\n' ||
        '        INSERT INTO public.business_tax_profile_version_assignments (' || E'\n' ||
        '            business_id, source_business_id, tax_profile_version_id, is_active, created_by' || E'\n' ||
        '        ) VALUES (' || E'\n' ||
        '            p_business_id, v_source_business_id, p_tax_profile_version_id, TRUE, p_user_id' || E'\n' ||
        '        )' || E'\n' ||
        '        ON CONFLICT (business_id, source_business_id, tax_profile_version_id)' || E'\n' ||
        '        DO UPDATE SET is_active = TRUE, updated_at = now(), updated_by = p_user_id;' || E'\n' ||
        '    END IF;' || E'\n\n' ||
        v_rule_insert_anchor
    );

    IF v_updated = v_definition
       OR v_updated NOT LIKE '%LEFT JOIN public.business_tax_profile_version_assignments%'
       OR v_updated NOT LIKE '%DO UPDATE SET is_active = TRUE%'
    THEN
        RAISE EXCEPTION 'Could not safely enable local draft tax versions for mapping rules';
    END IF;

    EXECUTE v_updated;
END;
$migration$;

DO $migration$
DECLARE
    v_definition TEXT;
    v_updated TEXT;
    v_loop_start INTEGER;
    v_assignment_start INTEGER;
    v_mapping_start INTEGER;
    v_default_start INTEGER;
    v_assignment_block TEXT;
    v_mapping_block TEXT;
    v_original_assignment_block TEXT;
    v_original_mapping_block TEXT;
    v_anchor TEXT;
BEGIN
    v_definition := pg_catalog.pg_get_functiondef(
        'public.fn_apply_sale_tax_snapshots(uuid,uuid,uuid)'::REGPROCEDURE
    );
    v_definition := replace(v_definition, E'\r\n', E'\n');
    v_updated := replace(
        v_definition,
        '    v_rule public.tax_mapping_rules%ROWTYPE;',
        '    v_rule public.tax_mapping_rules%ROWTYPE;' || E'\n' ||
        '    v_product_category_id UUID;' || E'\n' ||
        '    v_parent_category_id UUID;' || E'\n' ||
        '    v_tax_effective_at TIMESTAMPTZ;'
    );
    v_updated := replace(
        v_updated,
        '    IF NOT FOUND THEN' || E'\n' ||
        '        RAISE EXCEPTION ''Sale not found'';' || E'\n' ||
        '    END IF;' || E'\n\n' ||
        '    FOR v_item IN',
        '    IF NOT FOUND THEN' || E'\n' ||
        '        RAISE EXCEPTION ''Sale not found'';' || E'\n' ||
        '    END IF;' || E'\n' ||
        '    v_tax_effective_at := COALESCE(v_sale.posted_at, v_sale.created_at, v_sale.sale_date::TIMESTAMPTZ);' || E'\n\n' ||
        '    FOR v_item IN'
    );

    v_loop_start := strpos(v_updated, '        v_assignment := NULL;');
    IF v_loop_start = 0 THEN
        RAISE EXCEPTION 'Sale resolver assignment block was not found';
    END IF;

    v_assignment_start := v_loop_start
        + strpos(substring(v_updated FROM v_loop_start), '        SELECT a.*') - 1;
    v_mapping_start := v_assignment_start
        + strpos(substring(v_updated FROM v_assignment_start),
            '        IF v_version.id IS NULL THEN' || E'\n' || '            SELECT r.*') - 1;
    v_default_start := v_mapping_start
        + strpos(substring(v_updated FROM v_mapping_start),
            '        IF v_version.id IS NULL THEN' || E'\n' || '            SELECT v.*') - 1;

    IF v_assignment_start < v_loop_start
       OR v_mapping_start < v_assignment_start
       OR v_default_start < v_mapping_start
    THEN
        RAISE EXCEPTION 'Sale resolver mapping/assignment ordering anchors were not found';
    END IF;

    v_assignment_block := substring(
        v_updated FROM v_assignment_start FOR v_mapping_start - v_assignment_start
    );
    v_mapping_block := substring(
        v_updated FROM v_mapping_start FOR v_default_start - v_mapping_start
    );
    v_original_assignment_block := v_assignment_block;
    v_original_mapping_block := v_mapping_block;

    v_anchor := '        IF FOUND THEN' || E'\n' || '            SELECT v.*';
    v_assignment_block := replace(
        v_assignment_block,
        v_anchor,
        '        IF FOUND AND v_version.id IS NULL THEN' || E'\n' || '            SELECT v.*'
    );
    v_assignment_block := replace(
        v_assignment_block,
        'v_sale.sale_date::TIMESTAMPTZ',
        'v_tax_effective_at'
    );
    v_assignment_block := replace(
        v_assignment_block,
        '              AND v.version_status = ''active'';',
        '              AND v.version_status = ''active''' || E'\n' ||
        '              AND (v.effective_from IS NULL OR v.effective_from <= v_tax_effective_at)' || E'\n' ||
        '              AND (v.effective_to IS NULL OR v.effective_to > v_tax_effective_at);'
    );

    v_mapping_block :=
        '        SELECT product.category_id, category.parent_id' || E'\n' ||
        '        INTO v_product_category_id, v_parent_category_id' || E'\n' ||
        '        FROM public.products product' || E'\n' ||
        '        LEFT JOIN public.categories category' || E'\n' ||
        '          ON category.business_id = product.business_id' || E'\n' ||
        '         AND category.id = product.category_id' || E'\n' ||
        '        WHERE product.business_id = p_business_id' || E'\n' ||
        '          AND product.id = v_item.product_id;' || E'\n\n' ||
        v_mapping_block;

    v_mapping_block := replace(
        v_mapping_block,
        '            JOIN public.business_tax_profile_version_assignments a',
        '            JOIN public.tax_profile_versions candidate' || E'\n' ||
        '              ON candidate.business_id = r.source_business_id' || E'\n' ||
        '             AND candidate.id = r.tax_profile_version_id' || E'\n' ||
        '             AND candidate.version_status IN (''active'', ''scheduled'')' || E'\n' ||
        '             AND (candidate.effective_from IS NULL OR candidate.effective_from <= v_tax_effective_at)' || E'\n' ||
        '             AND (candidate.effective_to IS NULL OR candidate.effective_to > v_tax_effective_at)' || E'\n' ||
        '            JOIN public.business_tax_profile_version_assignments a'
    );
    v_mapping_block := replace(
        v_mapping_block,
        '              AND rs.rule_set_status = ''active''',
        '              AND rs.rule_set_status IN (''active'', ''scheduled'')' || E'\n' ||
        '              AND (rs.effective_from IS NULL OR rs.effective_from <= v_tax_effective_at)' || E'\n' ||
        '              AND (rs.effective_to IS NULL OR rs.effective_to > v_tax_effective_at)' || E'\n' ||
        '              AND (' || E'\n' ||
        '                  rs.rule_set_status = ''active''' || E'\n' ||
        '                  OR EXISTS (' || E'\n' ||
        '                      SELECT 1 FROM public.tax_schedules schedule' || E'\n' ||
        '                      WHERE schedule.business_id = p_business_id' || E'\n' ||
        '                        AND schedule.rule_set_id = rs.id' || E'\n' ||
        '                        AND schedule.schedule_type = ''mapping_activation''' || E'\n' ||
        '                        AND schedule.schedule_status IN (''pending'', ''activated'')' || E'\n' ||
        '                        AND schedule.effective_at <= v_tax_effective_at' || E'\n' ||
        '                  )' || E'\n' ||
        '              )'
    );
    v_mapping_block := replace(
        v_mapping_block,
        '                  (r.match_scope = ''product'' AND r.product_id = v_item.product_id)' || E'\n' ||
        '                  OR (r.match_scope = ''hsn_sac'' AND r.hsn_sac_code = v_item.hsn_sac_snapshot)' || E'\n' ||
        '                  OR r.match_scope = ''business_default''',
        '                  (r.match_scope = ''product'' AND r.product_id = v_item.product_id)' || E'\n' ||
        '                  OR (r.match_scope = ''hsn_sac'' AND UPPER(r.hsn_sac_code) = UPPER(v_item.hsn_sac_snapshot))' || E'\n' ||
        '                  OR (r.match_scope = ''subcategory'' AND r.category_id = v_product_category_id AND v_parent_category_id IS NOT NULL)' || E'\n' ||
        '                  OR (r.match_scope = ''category'' AND r.category_id = COALESCE(v_parent_category_id, v_product_category_id))' || E'\n' ||
        '                  OR r.match_scope = ''business_default'''
    );
    v_mapping_block := replace(
        v_mapping_block,
        '                  AND v.version_status = ''active'';',
        '                  AND v.version_status IN (''active'', ''scheduled'')' || E'\n' ||
        '                  AND (v.effective_from IS NULL OR v.effective_from <= v_tax_effective_at)' || E'\n' ||
        '                  AND (v.effective_to IS NULL OR v.effective_to > v_tax_effective_at);'
    );

    v_updated := replace(
        v_updated,
        v_original_assignment_block || v_original_mapping_block,
        v_mapping_block || v_assignment_block
    );
    IF v_updated = v_definition
       OR v_updated NOT LIKE '%v_tax_effective_at := COALESCE(v_sale.posted_at%'
       OR v_updated NOT LIKE '%r.match_scope = ''subcategory''%'
       OR v_updated NOT LIKE '%schedule.effective_at <= v_tax_effective_at%'
       OR v_updated NOT LIKE '%IF FOUND AND v_version.id IS NULL THEN%'
       OR v_updated LIKE '%AND rs.rule_set_status = ''active''%'
    THEN
        RAISE EXCEPTION 'Could not safely enable scheduled tax mapping in sale resolution';
    END IF;

    EXECUTE v_updated;
END;
$migration$;

ALTER FUNCTION public.fn_list_tax_mapping_data(UUID, UUID)
    OWNER TO nokshighor_tax_writer;
ALTER FUNCTION public.fn_list_tax_mapping_categories(UUID, UUID)
    OWNER TO nokshighor_tax_writer;
ALTER FUNCTION public.fn_schedule_tax_mapping_rule_set(UUID, UUID, UUID, TIMESTAMPTZ)
    OWNER TO nokshighor_tax_writer;
ALTER FUNCTION public.fn_cancel_tax_mapping_schedule(UUID, UUID, UUID)
    OWNER TO nokshighor_tax_writer;
ALTER FUNCTION public.fn_preview_product_tax_mapping_at(UUID, UUID, UUID, VARCHAR, UUID, TIMESTAMPTZ)
    OWNER TO nokshighor_tax_writer;

REVOKE ALL ON FUNCTION public.fn_list_tax_mapping_data(UUID, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_list_tax_mapping_categories(UUID, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_schedule_tax_mapping_rule_set(UUID, UUID, UUID, TIMESTAMPTZ) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_cancel_tax_mapping_schedule(UUID, UUID, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_preview_product_tax_mapping_at(UUID, UUID, UUID, VARCHAR, UUID, TIMESTAMPTZ) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.fn_list_tax_mapping_data(UUID, UUID) TO nokshighor_app;
GRANT EXECUTE ON FUNCTION public.fn_list_tax_mapping_categories(UUID, UUID) TO nokshighor_app;
GRANT EXECUTE ON FUNCTION public.fn_schedule_tax_mapping_rule_set(UUID, UUID, UUID, TIMESTAMPTZ) TO nokshighor_app;
GRANT EXECUTE ON FUNCTION public.fn_cancel_tax_mapping_schedule(UUID, UUID, UUID) TO nokshighor_app;
GRANT EXECUTE ON FUNCTION public.fn_preview_product_tax_mapping_at(UUID, UUID, UUID, VARCHAR, UUID, TIMESTAMPTZ) TO nokshighor_app;

COMMIT;
