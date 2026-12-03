BEGIN;

CREATE OR REPLACE FUNCTION public.fn_validate_branch_context(
    p_business_id UUID,
    p_actor_user_id UUID,
    p_branch_id UUID,
    p_warehouse_id UUID DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_is_super_admin BOOLEAN;
BEGIN
    v_is_super_admin := public.fn_is_super_admin(p_actor_user_id);

    IF NOT EXISTS (
        SELECT 1
        FROM public.branches br
        JOIN public.businesses b ON b.id = br.business_id
        WHERE br.id = p_branch_id
          AND br.business_id = p_business_id
          AND br.is_active = TRUE
          AND b.status = 'active'
          AND b.deleted_at IS NULL
    ) THEN
        RAISE EXCEPTION 'Active branch not found';
    END IF;

    IF NOT v_is_super_admin
       AND NOT EXISTS (
            SELECT 1
            FROM public.business_users bu
            JOIN public.roles r
              ON r.id = bu.role_id
             AND (r.business_id = bu.business_id OR r.business_id IS NULL)
            WHERE bu.business_id = p_business_id
              AND bu.user_id = p_actor_user_id
              AND bu.status = 'active'
              AND LOWER(r.role_name) = 'owner'
       )
       AND NOT EXISTS (
            SELECT 1
            FROM public.branch_user_assignments bua
            JOIN public.business_users bu
              ON bu.id = bua.business_user_id
             AND bu.business_id = bua.business_id
            WHERE bua.business_id = p_business_id
              AND bua.branch_id = p_branch_id
              AND bu.user_id = p_actor_user_id
              AND bu.status = 'active'
              AND bua.assignment_status = 'active'
              AND bua.effective_from <= CURRENT_TIMESTAMP
              AND (bua.effective_to IS NULL OR bua.effective_to >= CURRENT_TIMESTAMP)
       ) THEN
        RAISE EXCEPTION 'User does not have access to this branch';
    END IF;

    IF p_warehouse_id IS NOT NULL AND NOT EXISTS (
        SELECT 1
        FROM public.warehouses w
        WHERE w.id = p_warehouse_id
          AND w.business_id = p_business_id
          AND w.branch_id = p_branch_id
          AND w.is_active = TRUE
          AND w.deleted_at IS NULL
    ) THEN
        RAISE EXCEPTION 'Warehouse does not belong to the selected branch';
    END IF;

    RETURN TRUE;
END;
$function$;

ALTER FUNCTION public.fn_validate_branch_context(UUID, UUID, UUID, UUID)
    OWNER TO nokshighor_branch_manager;
REVOKE ALL ON FUNCTION public.fn_validate_branch_context(UUID, UUID, UUID, UUID)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_validate_branch_context(UUID, UUID, UUID, UUID)
    TO nokshighor_app, nokshighor_sales_reader;

COMMIT;