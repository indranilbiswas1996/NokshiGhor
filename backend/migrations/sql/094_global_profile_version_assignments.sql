BEGIN;

CREATE TABLE public.business_tax_profile_version_assignments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    business_id UUID NOT NULL,
    source_business_id UUID NOT NULL,
    tax_profile_version_id UUID NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by UUID,
    updated_at TIMESTAMPTZ,
    updated_by UUID,
    CONSTRAINT uq_business_tax_profile_version_assignment
        UNIQUE (business_id, source_business_id, tax_profile_version_id),
    CONSTRAINT fk_profile_version_assignment_business
        FOREIGN KEY (business_id) REFERENCES public.businesses(id) ON DELETE RESTRICT,
    CONSTRAINT fk_profile_version_assignment_source
        FOREIGN KEY (source_business_id, tax_profile_version_id)
        REFERENCES public.tax_profile_versions(business_id, id) ON DELETE RESTRICT
);

GRANT SELECT, INSERT, UPDATE
ON public.business_tax_profile_version_assignments
TO nokshighor_tax_writer;

GRANT SELECT (business_name)
ON public.businesses
TO nokshighor_tax_writer;

INSERT INTO public.business_tax_profile_version_assignments (
    business_id,
    source_business_id,
    tax_profile_version_id,
    is_active,
    created_by
)
SELECT
    v.business_id,
    v.business_id,
    v.id,
    v.version_status = 'active',
    v.created_by
FROM public.tax_profile_versions v
ON CONFLICT (business_id, source_business_id, tax_profile_version_id) DO NOTHING;

ALTER TABLE public.product_tax_assignments
    ADD COLUMN source_business_id UUID;

UPDATE public.product_tax_assignments
SET source_business_id = business_id
WHERE tax_profile_version_id IS NOT NULL;

ALTER TABLE public.product_tax_assignments
    DROP CONSTRAINT fk_product_tax_assignment_profile,
    DROP CONSTRAINT fk_product_tax_assignment_version,
    ADD CONSTRAINT fk_product_tax_assignment_version_source
        FOREIGN KEY (source_business_id, tax_profile_version_id, tax_profile_id)
        REFERENCES public.tax_profile_versions(business_id, id, tax_profile_id)
        ON DELETE RESTRICT,
    ADD CONSTRAINT chk_product_tax_assignment_source_pair
        CHECK (
            (tax_profile_id IS NULL AND tax_profile_version_id IS NULL AND source_business_id IS NULL)
            OR (tax_profile_id IS NOT NULL AND tax_profile_version_id IS NOT NULL AND source_business_id IS NOT NULL)
        );

ALTER TABLE public.tax_mapping_rules
    ADD COLUMN source_business_id UUID;

UPDATE public.tax_mapping_rules
SET source_business_id = business_id;

ALTER TABLE public.tax_mapping_rules
    ALTER COLUMN source_business_id SET NOT NULL,
    DROP CONSTRAINT fk_tax_rule_profile_version,
    ADD CONSTRAINT fk_tax_rule_profile_version_source
        FOREIGN KEY (source_business_id, tax_profile_version_id)
        REFERENCES public.tax_profile_versions(business_id, id)
        ON DELETE RESTRICT;

ALTER TABLE public.sale_item_tax_details
    ADD COLUMN source_business_id UUID;

-- Backfill the source reference without weakening append-only snapshot behavior.
ALTER TABLE public.sale_item_tax_details
    DISABLE TRIGGER trg_sale_item_tax_details_immutable;

UPDATE public.sale_item_tax_details
SET source_business_id = business_id
WHERE tax_profile_version_id IS NOT NULL;

ALTER TABLE public.sale_item_tax_details
    ENABLE TRIGGER trg_sale_item_tax_details_immutable;

ALTER TABLE public.sale_item_tax_details
    DROP CONSTRAINT fk_sale_tax_profile,
    DROP CONSTRAINT fk_sale_tax_profile_version,
    DROP CONSTRAINT fk_sale_tax_profile_version_consistency,
    ADD CONSTRAINT fk_sale_tax_profile_version_source
        FOREIGN KEY (source_business_id, tax_profile_version_id, tax_profile_id)
        REFERENCES public.tax_profile_versions(business_id, id, tax_profile_id)
        ON DELETE RESTRICT,
    ADD CONSTRAINT chk_sale_tax_source_business_pair
        CHECK (
            (tax_profile_id IS NULL AND tax_profile_version_id IS NULL AND source_business_id IS NULL)
            OR (tax_profile_id IS NOT NULL AND tax_profile_version_id IS NOT NULL AND source_business_id IS NOT NULL)
        );

CREATE INDEX idx_business_tax_profile_version_assignments_lookup
ON public.business_tax_profile_version_assignments (
    business_id,
    is_active,
    source_business_id,
    tax_profile_version_id
);

CREATE OR REPLACE FUNCTION public.fn_list_global_tax_profile_versions(
    p_user_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_result JSONB;
BEGIN
    IF NOT public.fn_is_super_admin(p_user_id) THEN
        RAISE EXCEPTION 'Super Admin access is required' USING ERRCODE = '42501';
    END IF;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'id', v.id,
                'source_business_id', v.business_id,
                'source_business_name', b.business_name,
                'tax_profile_id', v.tax_profile_id,
                'profile_code', p.profile_code,
                'profile_name', p.profile_name,
                'total_rate', p.total_rate,
                'tax_type_id', v.tax_type_id,
                'tax_type_code', t.tax_code,
                'tax_type_name', t.tax_name,
                'version_number', v.version_number,
                'version_status', v.version_status,
                'calculation_mode', v.calculation_mode,
                'rounding_mode', v.rounding_mode,
                'rounding_precision', v.rounding_precision,
                'effective_from', v.effective_from,
                'effective_to', v.effective_to,
                'components', COALESCE((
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
            ORDER BY b.business_name, p.profile_code, v.version_number DESC
        ),
        '[]'::JSONB
    )
    INTO v_result
    FROM public.tax_profile_versions v
    JOIN public.businesses b
      ON b.id = v.business_id
     AND b.status = 'active'
     AND b.deleted_at IS NULL
    JOIN public.tax_profiles p
      ON p.business_id = v.business_id
     AND p.id = v.tax_profile_id
     AND p.is_active
     AND p.deleted_at IS NULL
    JOIN public.tax_types t
      ON t.business_id = v.business_id
     AND t.id = v.tax_type_id
     AND t.is_active
     AND t.deleted_at IS NULL;

    RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.fn_list_business_tax_profile_version_assignments(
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

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'id', a.id,
                'business_id', a.business_id,
                'source_business_id', a.source_business_id,
                'source_business_name', source_business.business_name,
                'tax_profile_version_id', v.id,
                'tax_profile_id', v.tax_profile_id,
                'profile_code', p.profile_code,
                'profile_name', p.profile_name,
                'total_rate', p.total_rate,
                'tax_type_id', v.tax_type_id,
                'tax_type_code', t.tax_code,
                'tax_type_name', t.tax_name,
                'version_number', v.version_number,
                'version_status', v.version_status,
                'calculation_mode', v.calculation_mode,
                'rounding_mode', v.rounding_mode,
                'rounding_precision', v.rounding_precision,
                'effective_from', v.effective_from,
                'effective_to', v.effective_to,
                'is_active', a.is_active,
                'components', COALESCE((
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
            ORDER BY p.profile_code, v.version_number DESC
        ),
        '[]'::JSONB
    )
    INTO v_result
    FROM public.business_tax_profile_version_assignments a
    JOIN public.tax_profile_versions v
      ON v.business_id = a.source_business_id
     AND v.id = a.tax_profile_version_id
    JOIN public.tax_profiles p
      ON p.business_id = v.business_id
     AND p.id = v.tax_profile_id
    JOIN public.tax_types t
      ON t.business_id = v.business_id
     AND t.id = v.tax_type_id
    JOIN public.businesses source_business
      ON source_business.id = a.source_business_id
    WHERE a.business_id = p_business_id;

    RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.fn_create_business_tax_profile_version_assignment(
    p_user_id UUID,
    p_business_id UUID,
    p_source_business_id UUID,
    p_tax_profile_version_id UUID
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_assignment_id UUID;
    v_profile_id UUID;
BEGIN
    IF NOT public.fn_is_super_admin(p_user_id) THEN
        RAISE EXCEPTION 'Super Admin access is required' USING ERRCODE = '42501';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.businesses b
        WHERE b.id = p_business_id
          AND b.status = 'active'
          AND b.deleted_at IS NULL
    ) THEN
        RAISE EXCEPTION 'Target business not found';
    END IF;

    SELECT v.tax_profile_id
    INTO v_profile_id
    FROM public.tax_profile_versions v
    JOIN public.tax_profiles p
      ON p.business_id = v.business_id
     AND p.id = v.tax_profile_id
     AND p.is_active
     AND p.deleted_at IS NULL
    JOIN public.tax_types t
      ON t.business_id = v.business_id
     AND t.id = v.tax_type_id
     AND t.is_active
     AND t.deleted_at IS NULL
    JOIN public.businesses b
      ON b.id = v.business_id
     AND b.status = 'active'
     AND b.deleted_at IS NULL
    WHERE v.business_id = p_source_business_id
      AND v.id = p_tax_profile_version_id
      AND v.version_status = 'active'
    FOR SHARE OF v;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Active global tax profile version not found';
    END IF;

    INSERT INTO public.business_tax_profile_version_assignments (
        business_id,
        source_business_id,
        tax_profile_version_id,
        is_active,
        created_by
    )
    VALUES (
        p_business_id,
        p_source_business_id,
        p_tax_profile_version_id,
        TRUE,
        p_user_id
    )
    RETURNING id INTO v_assignment_id;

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
        'business_tax_profile_version_assignment',
        v_assignment_id,
        'created',
        jsonb_build_object(
            'source_business_id', p_source_business_id,
            'tax_profile_id', v_profile_id,
            'tax_profile_version_id', p_tax_profile_version_id,
            'is_active', TRUE
        ),
        p_user_id,
        p_user_id
    );

    RETURN v_assignment_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.fn_set_business_tax_profile_version_assignment_status(
    p_user_id UUID,
    p_business_id UUID,
    p_assignment_id UUID,
    p_is_active BOOLEAN
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_assignment RECORD;
BEGIN
    IF NOT public.fn_is_super_admin(p_user_id) THEN
        RAISE EXCEPTION 'Super Admin access is required' USING ERRCODE = '42501';
    END IF;

    SELECT a.*, v.tax_profile_id, v.version_status
    INTO v_assignment
    FROM public.business_tax_profile_version_assignments a
    JOIN public.tax_profile_versions v
      ON v.business_id = a.source_business_id
     AND v.id = a.tax_profile_version_id
    WHERE a.business_id = p_business_id
      AND a.id = p_assignment_id
    FOR UPDATE OF a;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Business profile version assignment not found';
    END IF;

    IF p_is_active AND v_assignment.version_status <> 'active' THEN
        RAISE EXCEPTION 'Only an active global profile version can be assigned as active';
    END IF;

    UPDATE public.business_tax_profile_version_assignments
    SET is_active = p_is_active,
        updated_at = now(),
        updated_by = p_user_id
    WHERE business_id = p_business_id
      AND id = p_assignment_id;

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
        'business_tax_profile_version_assignment',
        p_assignment_id,
        'status_changed',
        jsonb_build_object('is_active', v_assignment.is_active),
        jsonb_build_object(
            'is_active', p_is_active,
            'source_business_id', v_assignment.source_business_id,
            'tax_profile_id', v_assignment.tax_profile_id,
            'tax_profile_version_id', v_assignment.tax_profile_version_id
        ),
        p_user_id,
        p_user_id
    );

    RETURN TRUE;
END;
$function$;

CREATE OR REPLACE FUNCTION public.fn_assign_product_tax(
    p_user_id UUID,
    p_business_id UUID,
    p_product_id UUID,
    p_profile_id UUID,
    p_version_id UUID,
    p_effective_from TIMESTAMPTZ,
    p_effective_to TIMESTAMPTZ,
    p_source VARCHAR,
    p_mapping_rule_id UUID,
    p_manual_override BOOLEAN
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_id UUID;
    v_old JSONB;
    v_profile UUID;
    v_source_business_id UUID;
BEGIN
    PERFORM public.fn_tax_assert_manage(p_user_id, p_business_id);

    IF NOT EXISTS (
        SELECT 1
        FROM public.products pr
        WHERE pr.business_id = p_business_id
          AND pr.id = p_product_id
          AND pr.deleted_at IS NULL
    ) THEN
        RAISE EXCEPTION 'Product not found';
    END IF;

    SELECT v.tax_profile_id, v.business_id
    INTO v_profile, v_source_business_id
    FROM public.tax_profile_versions v
    JOIN public.business_tax_profile_version_assignments a
      ON a.business_id = p_business_id
     AND a.source_business_id = v.business_id
     AND a.tax_profile_version_id = v.id
     AND a.is_active
    WHERE v.id = p_version_id
      AND v.tax_profile_id = p_profile_id
      AND v.version_status IN ('active', 'draft', 'scheduled');

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Inactive or unassigned tax profile version';
    END IF;

    SELECT to_jsonb(a)
    INTO v_old
    FROM public.product_tax_assignments a
    WHERE a.business_id = p_business_id
      AND a.product_id = p_product_id
      AND a.assignment_status = 'active';

    UPDATE public.product_tax_assignments
    SET assignment_status = 'superseded',
        updated_at = now(),
        updated_by = p_user_id
    WHERE business_id = p_business_id
      AND product_id = p_product_id
      AND assignment_status = 'active';

    INSERT INTO public.product_tax_assignments (
        business_id,
        product_id,
        tax_profile_id,
        tax_profile_version_id,
        source_business_id,
        effective_from,
        effective_to,
        assignment_status,
        assignment_source,
        tax_mapping_rule_id,
        is_manual_override,
        created_by
    )
    VALUES (
        p_business_id,
        p_product_id,
        v_profile,
        p_version_id,
        v_source_business_id,
        COALESCE(p_effective_from, now()),
        p_effective_to,
        'active',
        p_source,
        p_mapping_rule_id,
        p_manual_override,
        p_user_id
    )
    RETURNING id INTO v_id;

    INSERT INTO public.product_tax_assignment_history (
        business_id,
        product_id,
        old_assignment,
        new_assignment,
        changed_by,
        source,
        tax_mapping_rule_id
    )
    VALUES (
        p_business_id,
        p_product_id,
        v_old,
        (SELECT to_jsonb(a) FROM public.product_tax_assignments a WHERE a.id = v_id),
        p_user_id,
        p_source,
        p_mapping_rule_id
    );

    RETURN v_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.fn_create_tax_mapping_rule(
    p_user_id UUID,
    p_business_id UUID,
    p_rule_set_id UUID,
    p_tax_profile_version_id UUID,
    p_match_scope VARCHAR,
    p_product_id UUID,
    p_hsn_sac_code VARCHAR,
    p_category_id UUID
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_id UUID;
    v_source_business_id UUID;
    v_profile_id UUID;
BEGIN
    PERFORM public.fn_tax_assert_manage(p_user_id, p_business_id);

    IF NOT EXISTS (
        SELECT 1
        FROM public.tax_mapping_rule_sets rs
        WHERE rs.business_id = p_business_id
          AND rs.id = p_rule_set_id
    ) THEN
        RAISE EXCEPTION 'Mapping rule set not found';
    END IF;

    SELECT v.business_id, v.tax_profile_id
    INTO v_source_business_id, v_profile_id
    FROM public.tax_profile_versions v
    JOIN public.business_tax_profile_version_assignments a
      ON a.business_id = p_business_id
     AND a.source_business_id = v.business_id
     AND a.tax_profile_version_id = v.id
     AND a.is_active
    WHERE v.id = p_tax_profile_version_id
      AND v.version_status IN ('active', 'draft', 'scheduled');

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Active tax profile version assignment not found';
    END IF;

    IF p_match_scope NOT IN ('product', 'hsn_sac', 'subcategory', 'category', 'business_default') THEN
        RAISE EXCEPTION 'Invalid mapping scope';
    END IF;

    INSERT INTO public.tax_mapping_rules (
        business_id,
        rule_set_id,
        tax_profile_version_id,
        source_business_id,
        match_scope,
        product_id,
        hsn_sac_code,
        category_id,
        is_active,
        created_by
    )
    VALUES (
        p_business_id,
        p_rule_set_id,
        p_tax_profile_version_id,
        v_source_business_id,
        p_match_scope,
        p_product_id,
        NULLIF(btrim(COALESCE(p_hsn_sac_code, '')), ''),
        p_category_id,
        TRUE,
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
        'tax_mapping_rule',
        v_id,
        'created',
        jsonb_build_object(
            'match_scope', p_match_scope,
            'tax_profile_id', v_profile_id,
            'tax_profile_version_id', p_tax_profile_version_id,
            'source_business_id', v_source_business_id
        ),
        p_user_id,
        p_user_id
    );

    RETURN v_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.fn_preview_product_tax_mapping(
    p_user_id UUID,
    p_business_id UUID,
    p_product_id UUID,
    p_hsn_sac_code VARCHAR,
    p_category_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_rule RECORD;
    v_result JSONB;
BEGIN
    PERFORM public.fn_tax_assert_view(p_user_id, p_business_id);

    SELECT r.*, rs.manual_override_allowed
    INTO v_rule
    FROM public.tax_mapping_rules r
    JOIN public.tax_mapping_rule_sets rs
      ON rs.business_id = r.business_id
     AND rs.id = r.rule_set_id
    JOIN public.business_tax_profile_version_assignments a
      ON a.business_id = p_business_id
     AND a.source_business_id = r.source_business_id
     AND a.tax_profile_version_id = r.tax_profile_version_id
     AND a.is_active
    WHERE r.business_id = p_business_id
      AND r.is_active = TRUE
      AND rs.rule_set_status = 'active'
      AND (
          (r.match_scope = 'product' AND r.product_id = p_product_id)
          OR (r.match_scope = 'hsn_sac' AND upper(r.hsn_sac_code) = upper(COALESCE(p_hsn_sac_code, '')))
          OR (r.match_scope IN ('category', 'subcategory') AND r.category_id = p_category_id)
          OR r.match_scope = 'business_default'
      )
    ORDER BY r.priority, r.created_at
    LIMIT 1;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('matched', FALSE, 'reason', 'No valid active tax mapping rule exists');
    END IF;

    SELECT jsonb_build_object(
        'matched', TRUE,
        'tax_profile_id', v.tax_profile_id,
        'tax_profile_version_id', v.id,
        'source_business_id', v.business_id,
        'version_number', v.version_number,
        'tax_mapping_rule_id', v_rule.id,
        'match_scope', v_rule.match_scope,
        'reason', 'Matched active rule: ' || v_rule.match_scope,
        'manual_override_allowed', v_rule.manual_override_allowed
    )
    INTO v_result
    FROM public.tax_profile_versions v
    WHERE v.business_id = v_rule.source_business_id
      AND v.id = v_rule.tax_profile_version_id
      AND v.version_status = 'active';

    IF v_result IS NULL THEN
        RETURN jsonb_build_object('matched', FALSE, 'reason', 'Assigned tax profile version is not active');
    END IF;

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
        p_category_id,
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

CREATE OR REPLACE FUNCTION public.fn_apply_sale_tax_snapshots(
    p_user_id UUID,
    p_business_id UUID,
    p_sale_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_sale public.sales%ROWTYPE;
    v_item public.sale_items%ROWTYPE;
    v_version public.tax_profile_versions%ROWTYPE;
    v_component public.tax_profile_version_components%ROWTYPE;
    v_assignment public.product_tax_assignments%ROWTYPE;
    v_rule public.tax_mapping_rules%ROWTYPE;
    v_tax_type public.tax_types%ROWTYPE;
    v_taxable NUMERIC(14,2);
    v_base NUMERIC(14,2);
    v_component_amount NUMERIC(14,2);
    v_total_component_tax NUMERIC(14,2);
    v_total_tax NUMERIC(14,2) := 0;
    v_total_percent NUMERIC(12,4);
    v_item_tax_rate NUMERIC(7,4);
    v_dependency_amount NUMERIC(14,2);
    v_snapshot_count INTEGER := 0;
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM public.business_users bu
        JOIN public.roles r ON r.id = bu.role_id
        JOIN public.role_permissions rp ON rp.role_id = r.id
        JOIN public.permissions p ON p.id = rp.permission_id
        WHERE bu.user_id = p_user_id
          AND bu.business_id = p_business_id
          AND bu.status = 'active'
          AND p.permission_key = 'sales.manage'
    ) AND NOT public.fn_is_super_admin(p_user_id) THEN
        RAISE EXCEPTION 'Sales tax permission denied' USING ERRCODE = '42501';
    END IF;

    SELECT s.*
    INTO v_sale
    FROM public.sales s
    WHERE s.business_id = p_business_id
      AND s.id = p_sale_id
      AND s.deleted_at IS NULL;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Sale not found';
    END IF;

    FOR v_item IN
        SELECT si.*
        FROM public.sale_items si
        WHERE si.business_id = p_business_id
          AND si.sale_id = p_sale_id
          AND si.deleted_at IS NULL
        FOR UPDATE
    LOOP
        v_version := NULL;
        v_assignment := NULL;
        v_rule := NULL;

        SELECT a.*
        INTO v_assignment
        FROM public.product_tax_assignments a
        WHERE a.business_id = p_business_id
          AND a.product_id = v_item.product_id
          AND a.assignment_status = 'active'
          AND a.effective_from <= v_sale.sale_date::TIMESTAMPTZ
          AND (a.effective_to IS NULL OR a.effective_to > v_sale.sale_date::TIMESTAMPTZ)
        ORDER BY a.effective_from DESC
        LIMIT 1;

        IF FOUND THEN
            SELECT v.*
            INTO v_version
            FROM public.tax_profile_versions v
            JOIN public.business_tax_profile_version_assignments a
              ON a.business_id = p_business_id
             AND a.source_business_id = v.business_id
             AND a.tax_profile_version_id = v.id
             AND a.is_active
            WHERE v.business_id = v_assignment.source_business_id
              AND v.id = v_assignment.tax_profile_version_id
              AND v.version_status = 'active';
        END IF;

        IF v_version.id IS NULL THEN
            SELECT r.*
            INTO v_rule
            FROM public.tax_mapping_rules r
            JOIN public.tax_mapping_rule_sets rs
              ON rs.business_id = r.business_id
             AND rs.id = r.rule_set_id
            JOIN public.business_tax_profile_version_assignments a
              ON a.business_id = p_business_id
             AND a.source_business_id = r.source_business_id
             AND a.tax_profile_version_id = r.tax_profile_version_id
             AND a.is_active
            WHERE r.business_id = p_business_id
              AND r.is_active = TRUE
              AND rs.rule_set_status = 'active'
              AND (
                  (r.match_scope = 'product' AND r.product_id = v_item.product_id)
                  OR (r.match_scope = 'hsn_sac' AND r.hsn_sac_code = v_item.hsn_sac_snapshot)
                  OR r.match_scope = 'business_default'
              )
            ORDER BY r.priority, r.created_at
            LIMIT 1;

            IF FOUND THEN
                SELECT v.*
                INTO v_version
                FROM public.tax_profile_versions v
                WHERE v.business_id = v_rule.source_business_id
                  AND v.id = v_rule.tax_profile_version_id
                  AND v.version_status = 'active';
            END IF;
        END IF;

        IF v_version.id IS NULL THEN
            SELECT v.*
            INTO v_version
            FROM public.tax_profile_versions v
            JOIN public.business_tax_settings s
              ON s.business_id = p_business_id
             AND s.default_tax_profile_version_id = v.id
            JOIN public.business_tax_profile_version_assignments a
              ON a.business_id = p_business_id
             AND a.source_business_id = v.business_id
             AND a.tax_profile_version_id = v.id
             AND a.is_active
            WHERE v.business_id = p_business_id
              AND v.version_status = 'active';
        END IF;

        v_taxable := round((v_item.quantity * v_item.unit_price) - v_item.discount_amount, 2);
        v_total_component_tax := 0;
        v_item_tax_rate := 0;

        IF v_version.id IS NULL THEN
            UPDATE public.sale_items si
            SET tax_rate = 0,
                tax_amount = 0,
                line_total = v_taxable,
                updated_at = now(),
                updated_by = p_user_id
            WHERE si.business_id = p_business_id
              AND si.id = v_item.id;
        ELSE
            SELECT t.*
            INTO v_tax_type
            FROM public.tax_types t
            WHERE t.business_id = v_version.business_id
              AND t.id = v_version.tax_type_id;

            SELECT COALESCE(sum(c.tax_rate), 0)
            INTO v_total_percent
            FROM public.tax_profile_version_components c
            WHERE c.business_id = v_version.business_id
              AND c.tax_profile_version_id = v_version.id
              AND c.calculation_type = 'percentage';

            IF EXISTS (
                SELECT 1
                FROM public.sale_item_tax_details d
                WHERE d.business_id = p_business_id
                  AND d.sale_id = p_sale_id
                  AND d.sale_item_id = v_item.id
            ) THEN
                CONTINUE;
            END IF;

            FOR v_component IN
                SELECT c.*
                FROM public.tax_profile_version_components c
                WHERE c.business_id = v_version.business_id
                  AND c.tax_profile_version_id = v_version.id
                ORDER BY c.calculation_order, c.id
            LOOP
                v_base := v_taxable;
                v_dependency_amount := 0;

                IF v_component.calculation_dependency_component_id IS NOT NULL THEN
                    SELECT COALESCE(d.tax_amount, 0)
                    INTO v_dependency_amount
                    FROM public.sale_item_tax_details d
                    WHERE d.business_id = p_business_id
                      AND d.sale_id = p_sale_id
                      AND d.sale_item_id = v_item.id
                      AND d.component_code_snapshot = (
                          SELECT vc.component_code_snapshot
                          FROM public.tax_profile_version_components vc
                          WHERE vc.id = v_component.calculation_dependency_component_id
                      );
                    v_base := round(v_taxable + v_dependency_amount, 2);
                END IF;

                IF v_component.calculation_type = 'fixed_amount' THEN
                    v_component_amount := public.fn_tax_round(
                        v_component.fixed_amount,
                        v_version.rounding_mode,
                        v_version.rounding_precision
                    );
                ELSIF v_version.calculation_mode = 'inclusive' AND v_total_percent > 0 THEN
                    v_component_amount := public.fn_tax_round(
                        v_taxable * v_component.tax_rate / (100 + v_total_percent),
                        v_version.rounding_mode,
                        v_version.rounding_precision
                    );
                ELSE
                    v_component_amount := public.fn_tax_round(
                        v_base * v_component.tax_rate / 100,
                        v_version.rounding_mode,
                        v_version.rounding_precision
                    );
                END IF;

                v_total_component_tax := v_total_component_tax + v_component_amount;
                v_item_tax_rate := v_item_tax_rate
                    + CASE WHEN v_component.calculation_type = 'percentage' THEN v_component.tax_rate ELSE 0 END;

                INSERT INTO public.sale_item_tax_details (
                    business_id,
                    sale_id,
                    sale_item_id,
                    product_id,
                    tax_profile_id,
                    tax_profile_version_id,
                    source_business_id,
                    tax_rule_set_id,
                    tax_mapping_rule_id,
                    profile_code_snapshot,
                    profile_name_snapshot,
                    profile_version_snapshot,
                    tax_type_code_snapshot,
                    tax_type_name_snapshot,
                    component_code_snapshot,
                    component_name_snapshot,
                    jurisdiction_snapshot,
                    taxable_amount,
                    tax_rate,
                    tax_amount,
                    calculation_order,
                    calculation_mode_snapshot,
                    effective_at_snapshot,
                    timezone_snapshot,
                    created_by
                )
                VALUES (
                    p_business_id,
                    p_sale_id,
                    v_item.id,
                    v_item.product_id,
                    v_version.tax_profile_id,
                    v_version.id,
                    v_version.business_id,
                    CASE WHEN v_rule.id IS NULL THEN NULL ELSE v_rule.rule_set_id END,
                    CASE WHEN v_rule.id IS NULL THEN NULL ELSE v_rule.id END,
                    (SELECT p.profile_code FROM public.tax_profiles p WHERE p.business_id = v_version.business_id AND p.id = v_version.tax_profile_id),
                    (SELECT p.profile_name FROM public.tax_profiles p WHERE p.business_id = v_version.business_id AND p.id = v_version.tax_profile_id),
                    v_version.version_number,
                    v_tax_type.tax_code,
                    v_tax_type.tax_name,
                    v_component.component_code_snapshot,
                    v_component.component_name_snapshot,
                    v_component.jurisdiction_snapshot,
                    v_taxable,
                    v_component.tax_rate,
                    v_component_amount,
                    v_component.calculation_order,
                    v_version.calculation_mode,
                    COALESCE(v_version.effective_from, now()),
                    COALESCE(
                        (SELECT timezone_name FROM public.business_tax_settings WHERE business_id = p_business_id),
                        'Asia/Kolkata'
                    ),
                    p_user_id
                );

                v_snapshot_count := v_snapshot_count + 1;
            END LOOP;

            v_total_component_tax := round(v_total_component_tax, 2);
            UPDATE public.sale_items si
            SET tax_rate = v_item_tax_rate,
                tax_amount = v_total_component_tax,
                line_total = v_taxable + v_total_component_tax,
                updated_at = now(),
                updated_by = p_user_id
            WHERE si.business_id = p_business_id
              AND si.id = v_item.id;
        END IF;

        v_total_tax := v_total_tax + COALESCE(
            (SELECT si.tax_amount FROM public.sale_items si WHERE si.business_id = p_business_id AND si.id = v_item.id),
            0
        );
    END LOOP;

    UPDATE public.sales s
    SET tax_amount = v_total_tax,
        total_amount = round(
            s.subtotal - s.discount_amount + v_total_tax
            + COALESCE(s.shipping_charge, 0)
            + COALESCE(s.other_charges, 0),
            2
        ),
        updated_at = now(),
        updated_by = p_user_id
    WHERE s.business_id = p_business_id
      AND s.id = p_sale_id;

    RETURN jsonb_build_object(
        'sale_id', p_sale_id,
        'tax_amount', v_total_tax,
        'snapshot_count', v_snapshot_count
    );
END;
$function$;

ALTER FUNCTION public.fn_list_global_tax_profile_versions(UUID)
    OWNER TO nokshighor_tax_writer;
ALTER FUNCTION public.fn_list_business_tax_profile_version_assignments(UUID, UUID)
    OWNER TO nokshighor_tax_writer;
ALTER FUNCTION public.fn_create_business_tax_profile_version_assignment(UUID, UUID, UUID, UUID)
    OWNER TO nokshighor_tax_writer;
ALTER FUNCTION public.fn_set_business_tax_profile_version_assignment_status(UUID, UUID, UUID, BOOLEAN)
    OWNER TO nokshighor_tax_writer;
ALTER FUNCTION public.fn_assign_product_tax(UUID, UUID, UUID, UUID, UUID, TIMESTAMPTZ, TIMESTAMPTZ, VARCHAR, UUID, BOOLEAN)
    OWNER TO nokshighor_tax_writer;
ALTER FUNCTION public.fn_create_tax_mapping_rule(UUID, UUID, UUID, UUID, VARCHAR, UUID, VARCHAR, UUID)
    OWNER TO nokshighor_tax_writer;
ALTER FUNCTION public.fn_preview_product_tax_mapping(UUID, UUID, UUID, VARCHAR, UUID)
    OWNER TO nokshighor_tax_writer;
ALTER FUNCTION public.fn_apply_sale_tax_snapshots(UUID, UUID, UUID)
    OWNER TO nokshighor_tax_writer;

REVOKE ALL ON FUNCTION public.fn_list_global_tax_profile_versions(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_list_business_tax_profile_version_assignments(UUID, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_create_business_tax_profile_version_assignment(UUID, UUID, UUID, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_set_business_tax_profile_version_assignment_status(UUID, UUID, UUID, BOOLEAN) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_assign_product_tax(UUID, UUID, UUID, UUID, UUID, TIMESTAMPTZ, TIMESTAMPTZ, VARCHAR, UUID, BOOLEAN) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_create_tax_mapping_rule(UUID, UUID, UUID, UUID, VARCHAR, UUID, VARCHAR, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_preview_product_tax_mapping(UUID, UUID, UUID, VARCHAR, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_apply_sale_tax_snapshots(UUID, UUID, UUID) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.fn_list_global_tax_profile_versions(UUID) TO nokshighor_app;
GRANT EXECUTE ON FUNCTION public.fn_list_business_tax_profile_version_assignments(UUID, UUID) TO nokshighor_app;
GRANT EXECUTE ON FUNCTION public.fn_create_business_tax_profile_version_assignment(UUID, UUID, UUID, UUID) TO nokshighor_app;
GRANT EXECUTE ON FUNCTION public.fn_set_business_tax_profile_version_assignment_status(UUID, UUID, UUID, BOOLEAN) TO nokshighor_app;
GRANT EXECUTE ON FUNCTION public.fn_assign_product_tax(UUID, UUID, UUID, UUID, UUID, TIMESTAMPTZ, TIMESTAMPTZ, VARCHAR, UUID, BOOLEAN) TO nokshighor_app;
GRANT EXECUTE ON FUNCTION public.fn_create_tax_mapping_rule(UUID, UUID, UUID, UUID, VARCHAR, UUID, VARCHAR, UUID) TO nokshighor_app;
GRANT EXECUTE ON FUNCTION public.fn_preview_product_tax_mapping(UUID, UUID, UUID, VARCHAR, UUID) TO nokshighor_app;
GRANT EXECUTE ON FUNCTION public.fn_apply_sale_tax_snapshots(UUID, UUID, UUID) TO nokshighor_app;

COMMIT;
