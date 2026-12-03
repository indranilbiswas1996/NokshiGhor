BEGIN;

CREATE OR REPLACE FUNCTION public.fn_business_active_product_unit_list(
    p_actor_user_id UUID,
    p_business_id UUID
)
RETURNS TABLE (
    id UUID,
    unit_code VARCHAR(30),
    unit_name VARCHAR(80),
    unit_symbol VARCHAR(20),
    decimal_places SMALLINT,
    is_active BOOLEAN
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
BEGIN
    IF p_actor_user_id IS NULL OR p_business_id IS NULL OR NOT EXISTS (
        SELECT 1
        FROM public.business_users AS bu
        JOIN public.roles AS r ON r.id = bu.role_id
        JOIN public.businesses AS b ON b.id = bu.business_id
        WHERE bu.user_id = p_actor_user_id
          AND bu.business_id = p_business_id
          AND bu.status = 'active'
          AND LOWER(BTRIM(r.role_name)) IN ('owner', 'admin', 'branch admin')
          AND b.status = 'active'
          AND b.deleted_at IS NULL
    ) THEN
        RAISE EXCEPTION 'Active Owner, Admin, or Branch Admin membership is required';
    END IF;

    RETURN QUERY
    SELECT u.id, u.unit_code, u.unit_name, u.unit_symbol, u.decimal_places, u.is_active
    FROM public.business_unit_access AS bua
    JOIN public.units AS u ON u.id = bua.unit_id
    WHERE bua.business_id = p_business_id
      AND u.is_active
      AND (u.business_id IS NULL OR u.business_id = p_business_id)
    ORDER BY LOWER(u.unit_name), LOWER(u.unit_code);
END;
$function$;

ALTER FUNCTION public.fn_business_active_product_unit_list(UUID, UUID)
    OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_business_active_product_unit_list(UUID, UUID)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_business_active_product_unit_list(UUID, UUID)
    TO nokshighor_app;

COMMIT;
