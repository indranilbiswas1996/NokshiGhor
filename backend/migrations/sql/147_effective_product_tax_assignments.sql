BEGIN;

CREATE OR REPLACE FUNCTION public.fn_list_product_tax_assignments(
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
    v_result JSONB;
BEGIN
    PERFORM public.fn_tax_assert_assignment_view(p_user_id, p_business_id);

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'product_id', product.id,
                'product_name', product.product_name,
                'sku', product.sku,
                'is_active', product.is_active,
                'assignment_id', assignment.id,
                'tax_profile_id', assignment.tax_profile_id,
                'tax_profile_version_id', assignment.tax_profile_version_id,
                'source_business_id', assignment.source_business_id,
                'profile_code', assignment.profile_code,
                'profile_name', assignment.profile_name,
                'total_rate', assignment.total_rate,
                'tax_type_code', assignment.tax_type_code,
                'tax_type_name', assignment.tax_type_name,
                'version_number', assignment.version_number,
                'effective_from', assignment.effective_from,
                'effective_to', assignment.effective_to,
                'effective_tax_profile_id', COALESCE(mapping.tax_profile_id, assignment.tax_profile_id),
                'effective_tax_profile_version_id', COALESCE(mapping.tax_profile_version_id, assignment.tax_profile_version_id),
                'effective_source_business_id', COALESCE(mapping.source_business_id, assignment.source_business_id),
                'effective_profile_code', COALESCE(mapping.profile_code, assignment.profile_code),
                'effective_profile_name', COALESCE(mapping.profile_name, assignment.profile_name),
                'effective_total_rate', COALESCE(mapping.total_rate, assignment.total_rate),
                'effective_tax_type_code', COALESCE(mapping.tax_type_code, assignment.tax_type_code),
                'effective_tax_type_name', COALESCE(mapping.tax_type_name, assignment.tax_type_name),
                'effective_version_number', COALESCE(mapping.version_number, assignment.version_number),
                'effective_mapping_rule_id', mapping.mapping_rule_id,
                'effective_rule_set_code', mapping.rule_set_code,
                'effective_rule_set_version', mapping.rule_set_version,
                'effective_mapping_at', mapping.effective_at,
                'next_mapping_effective_at', next_mapping.effective_at
            )
            ORDER BY LOWER(product.product_name), product.id
        ),
        '[]'::JSONB
    )
    INTO v_result
    FROM public.products product
    LEFT JOIN LATERAL (
        SELECT
            current_assignment.id,
            current_assignment.tax_profile_id,
            current_assignment.tax_profile_version_id,
            current_assignment.source_business_id,
            current_assignment.effective_from,
            current_assignment.effective_to,
            profile.profile_code,
            profile.profile_name,
            profile.total_rate,
            tax_type.tax_code AS tax_type_code,
            tax_type.tax_name AS tax_type_name,
            version.version_number
        FROM public.product_tax_assignments current_assignment
        JOIN public.tax_profile_versions version
          ON version.business_id = current_assignment.source_business_id
         AND version.id = current_assignment.tax_profile_version_id
        JOIN public.tax_profiles profile
          ON profile.business_id = version.business_id
         AND profile.id = version.tax_profile_id
        JOIN public.tax_types tax_type
          ON tax_type.business_id = version.business_id
         AND tax_type.id = version.tax_type_id
        WHERE current_assignment.business_id = product.business_id
          AND current_assignment.product_id = product.id
          AND current_assignment.assignment_status = 'active'
        ORDER BY current_assignment.effective_from DESC, current_assignment.created_at DESC
        LIMIT 1
    ) assignment ON TRUE
    LEFT JOIN LATERAL (
        SELECT
            version.tax_profile_id,
            version.id AS tax_profile_version_id,
            rule.source_business_id,
            profile.profile_code,
            profile.profile_name,
            profile.total_rate,
            tax_type.tax_code AS tax_type_code,
            tax_type.tax_name AS tax_type_name,
            version.version_number,
            rule.id AS mapping_rule_id,
            rule_set.rule_set_code,
            rule_set.version_number AS rule_set_version,
            COALESCE(schedule.effective_at, rule_set.effective_from) AS effective_at
        FROM public.tax_mapping_rules rule
        JOIN public.tax_mapping_rule_sets rule_set
          ON rule_set.business_id = rule.business_id
         AND rule_set.id = rule.rule_set_id
        JOIN public.tax_profile_versions version
          ON version.business_id = rule.source_business_id
         AND version.id = rule.tax_profile_version_id
         AND version.version_status IN ('active', 'scheduled')
         AND (version.effective_from IS NULL OR version.effective_from <= now())
         AND (version.effective_to IS NULL OR version.effective_to > now())
        JOIN public.tax_profiles profile
          ON profile.business_id = version.business_id
         AND profile.id = version.tax_profile_id
        JOIN public.tax_types tax_type
          ON tax_type.business_id = version.business_id
         AND tax_type.id = version.tax_type_id
        JOIN public.business_tax_profile_version_assignments version_assignment
          ON version_assignment.business_id = product.business_id
         AND version_assignment.source_business_id = rule.source_business_id
         AND version_assignment.tax_profile_version_id = rule.tax_profile_version_id
         AND version_assignment.is_active
        LEFT JOIN public.tax_schedules schedule
          ON schedule.business_id = rule_set.business_id
         AND schedule.rule_set_id = rule_set.id
         AND schedule.schedule_type = 'mapping_activation'
         AND schedule.schedule_status IN ('pending', 'activated')
        LEFT JOIN public.categories product_category
          ON product_category.business_id = product.business_id
         AND product_category.id = product.category_id
        WHERE rule.business_id = product.business_id
          AND rule.is_active
          AND rule_set.rule_set_status IN ('active', 'scheduled')
          AND (rule_set.effective_from IS NULL OR rule_set.effective_from <= now())
          AND (rule_set.effective_to IS NULL OR rule_set.effective_to > now())
          AND (
              rule_set.rule_set_status = 'active'
              OR (
                  schedule.effective_at IS NOT NULL
                  AND schedule.effective_at <= now()
              )
          )
          AND (
              (rule.match_scope = 'product' AND rule.product_id = product.id)
              OR (
                  rule.match_scope = 'hsn_sac'
                  AND UPPER(rule.hsn_sac_code) = UPPER(COALESCE(product.hsn_sac_code, ''))
              )
              OR (
                  rule.match_scope = 'subcategory'
                  AND rule.category_id = product.category_id
                  AND product_category.parent_id IS NOT NULL
              )
              OR (
                  rule.match_scope = 'category'
                  AND rule.category_id = COALESCE(product_category.parent_id, product.category_id)
              )
              OR rule.match_scope = 'business_default'
          )
        ORDER BY rule.priority, rule.created_at
        LIMIT 1
    ) mapping ON TRUE
    LEFT JOIN LATERAL (
        SELECT MIN(schedule.effective_at) AS effective_at
        FROM public.tax_schedules schedule
        WHERE schedule.business_id = product.business_id
          AND schedule.schedule_type = 'mapping_activation'
          AND schedule.schedule_status = 'pending'
          AND schedule.effective_at > now()
    ) next_mapping ON TRUE
    WHERE product.business_id = p_business_id
      AND product.deleted_at IS NULL;

    RETURN v_result;
END;
$function$;

ALTER FUNCTION public.fn_list_product_tax_assignments(UUID, UUID)
    OWNER TO nokshighor_tax_writer;

REVOKE ALL ON FUNCTION public.fn_list_product_tax_assignments(UUID, UUID)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_list_product_tax_assignments(UUID, UUID)
    TO nokshighor_app;

COMMIT;
