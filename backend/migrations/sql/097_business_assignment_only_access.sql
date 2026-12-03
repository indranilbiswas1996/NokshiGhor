BEGIN;

INSERT INTO public.permissions (permission_key, description)
VALUES (
    'tax.assignment.view',
    'View profile version assignments for the active business'
)
ON CONFLICT (permission_key) DO NOTHING;

DELETE FROM public.role_permissions rp
USING public.roles r, public.permissions p
WHERE rp.role_id = r.id
  AND rp.permission_id = p.id
  AND (
      r.business_id IS NOT NULL
      OR EXISTS (
          SELECT 1
          FROM public.business_role_access bra
          WHERE bra.role_id = r.id
      )
  )
  AND p.permission_key IN ('tax.view', 'tax.manage');

INSERT INTO public.role_permissions (role_id, permission_id, created_by)
SELECT r.id, p.id, NULL
FROM public.roles r
CROSS JOIN public.permissions p
WHERE (
    r.business_id IS NOT NULL
    OR EXISTS (
        SELECT 1
        FROM public.business_role_access bra
        WHERE bra.role_id = r.id
    )
)
  AND p.permission_key = 'tax.assignment.view'
ON CONFLICT (role_id, permission_id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.fn_tax_assert_assignment_view(
    p_user_id UUID,
    p_business_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
BEGIN
    IF public.fn_is_super_admin(p_user_id) THEN
        RETURN TRUE;
    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.business_users bu
        JOIN public.businesses b ON b.id = bu.business_id
        JOIN public.roles r ON r.id = bu.role_id
        JOIN public.role_permissions rp ON rp.role_id = r.id
        JOIN public.permissions p ON p.id = rp.permission_id
        WHERE bu.user_id = p_user_id
          AND bu.business_id = p_business_id
          AND bu.status = 'active'
          AND b.status = 'active'
          AND b.deleted_at IS NULL
          AND p.permission_key = 'tax.assignment.view'
    ) THEN
        RETURN TRUE;
    END IF;

    RAISE EXCEPTION 'Business profile version assignment view permission required'
        USING ERRCODE = '42501';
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
    PERFORM public.fn_tax_assert_assignment_view(p_user_id, p_business_id);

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
    WHERE a.business_id = p_business_id
      AND (
          public.fn_is_super_admin(p_user_id)
          OR a.source_business_id = p_business_id
      );

    RETURN v_result;
END;
$function$;

ALTER FUNCTION public.fn_tax_assert_assignment_view(UUID, UUID)
    OWNER TO nokshighor_tax_writer;
ALTER FUNCTION public.fn_list_business_tax_profile_version_assignments(UUID, UUID)
    OWNER TO nokshighor_tax_writer;

REVOKE ALL ON FUNCTION public.fn_tax_assert_assignment_view(UUID, UUID)
    FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_list_business_tax_profile_version_assignments(UUID, UUID)
    FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.fn_tax_assert_assignment_view(UUID, UUID)
    TO nokshighor_tax_writer;
GRANT EXECUTE ON FUNCTION public.fn_list_business_tax_profile_version_assignments(UUID, UUID)
    TO nokshighor_app;

COMMIT;
