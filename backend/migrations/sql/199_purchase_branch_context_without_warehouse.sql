BEGIN;

CREATE OR REPLACE FUNCTION public.fn_purchase_validate_branch(
    p_actor_user_id UUID,
    p_business_id UUID,
    p_branch_id UUID,
    p_warehouse_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
BEGIN
    IF p_branch_id IS NULL THEN
        RETURN;
    END IF;

    IF public.fn_is_super_admin(p_actor_user_id) THEN
        IF NOT EXISTS (
            SELECT 1
            FROM public.branches br
            WHERE br.id = p_branch_id
              AND br.business_id = p_business_id
              AND br.is_active
        ) THEN
            RAISE EXCEPTION 'Selected branch or warehouse is not available'
                USING ERRCODE = 'P0001';
        END IF;

        IF p_warehouse_id IS NOT NULL
           AND NOT EXISTS (
               SELECT 1
               FROM public.warehouses w
               WHERE w.id = p_warehouse_id
                 AND w.business_id = p_business_id
                 AND w.branch_id = p_branch_id
                 AND w.is_active
                 AND w.deleted_at IS NULL
           ) THEN
            RAISE EXCEPTION 'Selected branch or warehouse is not available'
                USING ERRCODE = 'P0001';
        END IF;
    ELSE
        PERFORM public.fn_validate_branch_context(
            p_business_id,
            p_actor_user_id,
            p_branch_id,
            p_warehouse_id
        );
    END IF;
END;
$function$;

ALTER FUNCTION public.fn_purchase_validate_branch(UUID, UUID, UUID, UUID)
OWNER TO nokshighor_purchase_manager;
REVOKE ALL ON FUNCTION public.fn_purchase_validate_branch(UUID, UUID, UUID, UUID)
FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_purchase_validate_branch(UUID, UUID, UUID, UUID)
TO nokshighor_app;

COMMIT;
