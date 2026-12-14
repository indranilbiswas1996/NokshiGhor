BEGIN;

GRANT SELECT (id, business_id, posted_at)
ON public.purchases TO nokshighor_inventory_reader;
GRANT SELECT (id, business_id, purchase_id)
ON public.purchase_items TO nokshighor_inventory_reader;

CREATE OR REPLACE FUNCTION public.fn_business_product_stock_transactions(
    p_actor_user_id UUID,
    p_business_id UUID,
    p_product_id UUID
)
RETURNS TABLE (
    transaction_id UUID,
    movement_type TEXT,
    movement_at TIMESTAMPTZ,
    branch_id UUID,
    branch_name TEXT,
    quantity NUMERIC(14,3),
    unit_decimal_places INTEGER,
    unit_symbol TEXT,
    unit_cost NUMERIC(14,2),
    total_cost NUMERIC(14,2)
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_is_super_admin BOOLEAN;
    v_accessible_branch_ids UUID[] := ARRAY[]::UUID[];
BEGIN
    IF NOT public.fn_product_catalog_access(
        p_actor_user_id, p_business_id, FALSE
    ) THEN
        RAISE EXCEPTION 'Product catalog access is not allowed'
            USING ERRCODE = '42501';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.products AS p
        WHERE p.id = p_product_id
          AND p.business_id = p_business_id
          AND p.deleted_at IS NULL
    ) THEN
        RAISE EXCEPTION 'Product was not found' USING ERRCODE = 'P0002';
    END IF;

    v_is_super_admin := public.fn_is_super_admin(p_actor_user_id);
    IF NOT v_is_super_admin THEN
        SELECT COALESCE(array_agg(accessible.id), ARRAY[]::UUID[])
          INTO v_accessible_branch_ids
        FROM public.fn_accessible_branch_list(
            p_business_id, p_actor_user_id
        ) AS accessible;
    END IF;

    RETURN QUERY
    SELECT
        sl.id,
        sl.movement_type::TEXT,
        COALESCE(pur.posted_at, sl.movement_at),
        br.id,
        br.branch_name::TEXT,
        sl.quantity,
        u.decimal_places::INTEGER,
        u.unit_symbol::TEXT,
        sl.unit_cost,
        sl.total_cost
    FROM public.stock_ledger AS sl
    JOIN public.warehouses AS w
      ON w.business_id = sl.business_id
     AND w.id = sl.warehouse_id
    JOIN public.branches AS br
      ON br.business_id = w.business_id
     AND br.id = w.branch_id
    JOIN public.units AS u ON u.id = sl.unit_id
    LEFT JOIN public.purchase_items AS pi
      ON pi.business_id = sl.business_id
     AND pi.id = sl.purchase_item_id
    LEFT JOIN public.purchases AS pur
      ON pur.business_id = pi.business_id
     AND pur.id = pi.purchase_id
    WHERE sl.business_id = p_business_id
      AND sl.product_id = p_product_id
      AND sl.movement_type IN ('purchase_in', 'sale_out')
      AND w.is_active
      AND w.deleted_at IS NULL
      AND br.is_active
      AND (
          v_is_super_admin
          OR br.id = ANY(v_accessible_branch_ids)
      )
    ORDER BY COALESCE(pur.posted_at, sl.movement_at) DESC,
             sl.created_at DESC,
             sl.id DESC;
END;
$function$;

COMMIT;
