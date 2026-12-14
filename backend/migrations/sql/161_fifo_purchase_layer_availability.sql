BEGIN;

GRANT SELECT (
    business_id, outbound_ledger_id, inbound_ledger_id, quantity
)
ON public.stock_ledger_fifo_allocations TO nokshighor_inventory_reader;

DROP FUNCTION public.fn_business_product_stock_transactions(UUID, UUID, UUID);

CREATE FUNCTION public.fn_business_product_stock_transactions(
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
    total_cost NUMERIC(14,2),
    available_quantity NUMERIC(14,3),
    sources JSONB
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
    WITH accessible_branches AS (
        SELECT br.id, br.branch_name
        FROM public.branches AS br
        WHERE br.business_id = p_business_id
          AND br.is_active
          AND (
              v_is_super_admin
              OR br.id = ANY(v_accessible_branch_ids)
          )
    ),
    inbound_layers AS (
        SELECT
            sl.id,
            sl.business_id,
            sl.product_id,
            sl.warehouse_id,
            sl.quantity,
            COALESCE(
                SUM(sl.quantity) OVER (
                    PARTITION BY sl.business_id, sl.product_id, sl.warehouse_id
                    ORDER BY sl.movement_at, sl.created_at, sl.id
                    ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
                ),
                0
            ) AS quantity_before_layer
        FROM public.stock_ledger AS sl
        WHERE sl.business_id = p_business_id
          AND sl.product_id = p_product_id
          AND sl.movement_direction = 'IN'
    ),
    outflows AS (
        SELECT
            sl.business_id,
            sl.product_id,
            sl.warehouse_id,
            SUM(sl.quantity) AS quantity
        FROM public.stock_ledger AS sl
        WHERE sl.business_id = p_business_id
          AND sl.product_id = p_product_id
          AND sl.movement_direction = 'OUT'
        GROUP BY sl.business_id, sl.product_id, sl.warehouse_id
    ),
    remaining_layers AS (
        SELECT
            layer.id,
            GREATEST(
                0,
                layer.quantity
                - GREATEST(
                    0,
                    COALESCE(outflow.quantity, 0) - layer.quantity_before_layer
                )
            )::NUMERIC(14,3) AS available_quantity
        FROM inbound_layers AS layer
        LEFT JOIN outflows AS outflow
          ON outflow.business_id = layer.business_id
         AND outflow.product_id = layer.product_id
         AND outflow.warehouse_id = layer.warehouse_id
    ),
    sale_sources AS (
        SELECT
            allocation.outbound_ledger_id,
            jsonb_agg(
                jsonb_build_object(
                    'transaction_id', inbound.id,
                    'movement_type', inbound.movement_type,
                    'movement_at', COALESCE(pur.posted_at, inbound.movement_at),
                    'quantity', allocation.quantity,
                    'unit_decimal_places', source_unit.decimal_places,
                    'unit_symbol', source_unit.unit_symbol
                )
                ORDER BY COALESCE(pur.posted_at, inbound.movement_at),
                         inbound.created_at,
                         inbound.id
            ) AS sources
        FROM public.stock_ledger_fifo_allocations AS allocation
        JOIN public.stock_ledger AS outbound
          ON outbound.business_id = allocation.business_id
         AND outbound.id = allocation.outbound_ledger_id
        JOIN public.stock_ledger AS inbound
          ON inbound.business_id = allocation.business_id
         AND inbound.id = allocation.inbound_ledger_id
        JOIN public.units AS source_unit ON source_unit.id = inbound.unit_id
        LEFT JOIN public.purchase_items AS source_item
          ON source_item.business_id = inbound.business_id
         AND source_item.id = inbound.purchase_item_id
        LEFT JOIN public.purchases AS pur
          ON pur.business_id = source_item.business_id
         AND pur.id = source_item.purchase_id
        WHERE allocation.business_id = p_business_id
          AND outbound.product_id = p_product_id
          AND outbound.movement_type = 'sale_out'
        GROUP BY allocation.outbound_ledger_id
    )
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
        sl.total_cost,
        CASE
            WHEN sl.movement_type = 'purchase_in' THEN remaining.available_quantity
            ELSE NULL
        END,
        COALESCE(sources.sources, '[]'::JSONB)
    FROM public.stock_ledger AS sl
    JOIN public.warehouses AS w
      ON w.business_id = sl.business_id
     AND w.id = sl.warehouse_id
    JOIN accessible_branches AS br ON br.id = w.branch_id
    JOIN public.units AS u ON u.id = sl.unit_id
    LEFT JOIN public.purchase_items AS item
      ON item.business_id = sl.business_id
     AND item.id = sl.purchase_item_id
    LEFT JOIN public.purchases AS pur
      ON pur.business_id = item.business_id
     AND pur.id = item.purchase_id
    LEFT JOIN remaining_layers AS remaining ON remaining.id = sl.id
    LEFT JOIN sale_sources AS sources ON sources.outbound_ledger_id = sl.id
    WHERE sl.business_id = p_business_id
      AND sl.product_id = p_product_id
      AND sl.movement_type IN ('purchase_in', 'sale_out')
      AND w.is_active
      AND w.deleted_at IS NULL
    ORDER BY COALESCE(pur.posted_at, sl.movement_at) DESC,
             sl.created_at DESC,
             sl.id DESC;
END;
$function$;

ALTER FUNCTION public.fn_business_product_stock_transactions(UUID, UUID, UUID)
    OWNER TO nokshighor_inventory_reader;
REVOKE ALL ON FUNCTION public.fn_business_product_stock_transactions(UUID, UUID, UUID)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_business_product_stock_transactions(UUID, UUID, UUID)
    TO nokshighor_app;

COMMIT;
