BEGIN;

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
    IF NOT public.fn_is_super_admin(p_user_id)
       AND NOT EXISTS (
           SELECT 1
           FROM public.business_users bu
           JOIN public.businesses b ON b.id = bu.business_id
           JOIN public.roles r ON r.id = bu.role_id
           WHERE bu.user_id = p_user_id
             AND bu.business_id = p_business_id
             AND bu.status = 'active'
             AND b.status = 'active'
             AND b.deleted_at IS NULL
             AND LOWER(BTRIM(r.role_name)) = 'owner'
       )
    THEN
        RAISE EXCEPTION 'Super Admin or business Owner access is required'
            USING ERRCODE = '42501';
    END IF;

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
    JOIN public.tax_profiles profile
      ON profile.business_id = v.business_id
     AND profile.id = v.tax_profile_id
     AND profile.is_active
     AND profile.deleted_at IS NULL
    JOIN public.tax_types tax_type
      ON tax_type.business_id = v.business_id
     AND tax_type.id = v.tax_type_id
     AND tax_type.is_active
     AND UPPER(BTRIM(tax_type.tax_code)) = 'SALES'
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
                'effective_to', assignment.effective_to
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
    WHERE product.business_id = p_business_id
      AND product.deleted_at IS NULL;

    RETURN v_result;
END;
$function$;

ALTER FUNCTION public.fn_assign_product_tax(
    UUID, UUID, UUID, UUID, UUID, TIMESTAMPTZ, TIMESTAMPTZ, VARCHAR, UUID, BOOLEAN
) OWNER TO nokshighor_tax_writer;
ALTER FUNCTION public.fn_list_product_tax_assignments(UUID, UUID)
    OWNER TO nokshighor_tax_writer;

REVOKE ALL ON FUNCTION public.fn_assign_product_tax(
    UUID, UUID, UUID, UUID, UUID, TIMESTAMPTZ, TIMESTAMPTZ, VARCHAR, UUID, BOOLEAN
) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_list_product_tax_assignments(UUID, UUID)
    FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.fn_assign_product_tax(
    UUID, UUID, UUID, UUID, UUID, TIMESTAMPTZ, TIMESTAMPTZ, VARCHAR, UUID, BOOLEAN
) TO nokshighor_app;
GRANT EXECUTE ON FUNCTION public.fn_list_product_tax_assignments(UUID, UUID)
    TO nokshighor_app;

COMMIT;
