BEGIN;

CREATE OR REPLACE FUNCTION public.fn_get_tax_profile_version(
    p_user_id UUID,
    p_business_id UUID,
    p_version_id UUID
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

    SELECT jsonb_build_object(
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
        'status', v.version_status,
        'version_notes', v.version_notes,
        'notes', v.version_notes,
        'created_at', v.created_at,
        'components',
        COALESCE(
            (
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
            ),
            '[]'::JSONB
        )
    )
    INTO v_result
    FROM public.tax_profile_versions v
    WHERE v.id = p_version_id
      AND v.business_id = p_business_id;

    RETURN v_result;
END;
$function$;

ALTER FUNCTION public.fn_get_tax_profile_version(UUID, UUID, UUID)
OWNER TO nokshighor_tax_writer;

REVOKE ALL ON FUNCTION public.fn_get_tax_profile_version(UUID, UUID, UUID)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.fn_get_tax_profile_version(UUID, UUID, UUID)
TO nokshighor_app;

COMMIT;
