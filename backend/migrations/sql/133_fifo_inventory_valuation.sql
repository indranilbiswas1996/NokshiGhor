BEGIN;

GRANT SELECT (
    id, business_id, product_id, warehouse_id, movement_direction,
    quantity, unit_cost, movement_at, created_at
)
ON public.stock_ledger TO nokshighor_fifo_allocator;

CREATE OR REPLACE FUNCTION public.fn_fifo_current_inventory_value(
    p_business_id UUID,
    p_warehouse_id UUID,
    p_product_id UUID
)
RETURNS NUMERIC(14,2)
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
    WITH outflows AS (
        SELECT COALESCE(SUM(sl.quantity), 0) AS quantity
        FROM public.stock_ledger sl
        WHERE sl.business_id = p_business_id
          AND sl.warehouse_id = p_warehouse_id
          AND sl.product_id = p_product_id
          AND sl.movement_direction = 'OUT'
    ),
    inbound_layers AS (
        SELECT
            sl.quantity,
            sl.unit_cost,
            COALESCE(
                SUM(sl.quantity) OVER (
                    ORDER BY sl.movement_at, sl.created_at, sl.id
                    ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
                ),
                0
            ) AS quantity_before_layer
        FROM public.stock_ledger sl
        WHERE sl.business_id = p_business_id
          AND sl.warehouse_id = p_warehouse_id
          AND sl.product_id = p_product_id
          AND sl.movement_direction = 'IN'
    )
    SELECT COALESCE(
        SUM(
            ROUND(
                GREATEST(
                    0,
                    layers.quantity
                    - GREATEST(0, outflows.quantity - layers.quantity_before_layer)
                ) * layers.unit_cost,
                2
            )
        ),
        0
    )::NUMERIC(14,2)
    FROM inbound_layers layers
    CROSS JOIN outflows;
$function$;

ALTER FUNCTION public.fn_fifo_current_inventory_value(UUID, UUID, UUID)
OWNER TO nokshighor_fifo_allocator;
REVOKE ALL ON FUNCTION public.fn_fifo_current_inventory_value(UUID, UUID, UUID)
FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_fifo_current_inventory_value(UUID, UUID, UUID)
TO nokshighor_inventory_reader;

CREATE OR REPLACE FUNCTION public.fn_business_inventory_list(
    p_actor_user_id UUID,
    p_business_id UUID,
    p_branch_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_is_super_admin BOOLEAN;
    v_accessible_branch_ids UUID[] := ARRAY[]::UUID[];
    v_result JSONB;
BEGIN
    IF NOT public.fn_product_catalog_access(
        p_actor_user_id, p_business_id, FALSE
    ) THEN
        RAISE EXCEPTION 'Inventory access is not allowed'
            USING ERRCODE = '42501';
    END IF;

    v_is_super_admin := public.fn_is_super_admin(p_actor_user_id);

    IF NOT v_is_super_admin THEN
        SELECT COALESCE(array_agg(accessible.id), ARRAY[]::UUID[])
        INTO v_accessible_branch_ids
        FROM public.fn_accessible_branch_list(
            p_business_id, p_actor_user_id
        ) accessible;
    END IF;

    IF p_branch_id IS NOT NULL THEN
        IF v_is_super_admin THEN
            IF NOT EXISTS (
                SELECT 1
                FROM public.branches br
                WHERE br.id = p_branch_id
                  AND br.business_id = p_business_id
                  AND br.is_active
            ) THEN
                RAISE EXCEPTION 'Active branch not found'
                    USING ERRCODE = 'P0001';
            END IF;
        ELSE
            PERFORM public.fn_validate_branch_context(
                p_business_id, p_actor_user_id, p_branch_id, NULL
            );
        END IF;
    END IF;

    WITH accessible_branches AS (
        SELECT br.id, br.branch_name
        FROM public.branches br
        WHERE br.business_id = p_business_id
          AND br.is_active
          AND (p_branch_id IS NULL OR br.id = p_branch_id)
          AND EXISTS (
              SELECT 1
              FROM public.warehouses w
              WHERE w.business_id = br.business_id
                AND w.branch_id = br.id
                AND w.is_active
                AND w.deleted_at IS NULL
          )
          AND (
              v_is_super_admin
              OR br.id = ANY(v_accessible_branch_ids)
          )
    ),
    stock_locations AS (
        SELECT DISTINCT
            w.branch_id,
            w.id AS warehouse_id,
            sl.product_id
        FROM public.stock_ledger sl
        JOIN public.warehouses w
          ON w.business_id = sl.business_id
         AND w.id = sl.warehouse_id
        JOIN accessible_branches br ON br.id = w.branch_id
        WHERE sl.business_id = p_business_id
          AND w.is_active
          AND w.deleted_at IS NULL
    ),
    branch_balances AS (
        SELECT
            w.branch_id,
            sl.product_id,
            SUM(
                CASE sl.movement_direction
                    WHEN 'IN' THEN sl.quantity
                    ELSE -sl.quantity
                END
            ) AS available_quantity
        FROM public.stock_ledger sl
        JOIN public.warehouses w
          ON w.business_id = sl.business_id
         AND w.id = sl.warehouse_id
        JOIN accessible_branches br ON br.id = w.branch_id
        WHERE sl.business_id = p_business_id
          AND w.is_active
          AND w.deleted_at IS NULL
        GROUP BY w.branch_id, sl.product_id
    ),
    branch_valuations AS (
        SELECT
            locations.branch_id,
            locations.product_id,
            SUM(public.fn_fifo_current_inventory_value(
                p_business_id,
                locations.warehouse_id,
                locations.product_id
            )) AS estimated_purchase_value
        FROM stock_locations locations
        GROUP BY locations.branch_id, locations.product_id
    ),
    inventory_rows AS (
        SELECT
            p.id AS product_id,
            br.id AS branch_id,
            br.branch_name,
            p.product_name,
            p.is_active,
            p.sku,
            p.barcode,
            u.unit_name,
            u.unit_symbol,
            u.decimal_places,
            COALESCE(bb.available_quantity, 0) AS available_quantity,
            p.min_stock_level,
            p.purchase_price,
            COALESCE(bv.estimated_purchase_value, 0) AS estimated_purchase_value,
            CASE
                WHEN COALESCE(bb.available_quantity, 0) <= 0 THEN 'out_of_stock'
                WHEN COALESCE(bb.available_quantity, 0) <= p.min_stock_level THEN 'low_stock'
                ELSE 'in_stock'
            END AS stock_status
        FROM accessible_branches br
        CROSS JOIN public.products p
        JOIN public.units u ON u.id = p.unit_id
        LEFT JOIN branch_balances bb
          ON bb.branch_id = br.id
         AND bb.product_id = p.id
        LEFT JOIN branch_valuations bv
          ON bv.branch_id = br.id
         AND bv.product_id = p.id
        WHERE p.business_id = p_business_id
          AND p.track_inventory
          AND p.deleted_at IS NULL
    )
    SELECT jsonb_build_object(
        'items',
        COALESCE(
            jsonb_agg(
                jsonb_build_object(
                    'product_id', product_id,
                    'branch_id', branch_id,
                    'branch_name', branch_name,
                    'product_name', product_name,
                    'is_active', is_active,
                    'sku', sku,
                    'barcode', barcode,
                    'unit_name', unit_name,
                    'unit_symbol', unit_symbol,
                    'decimal_places', decimal_places,
                    'available_quantity', available_quantity,
                    'min_stock_level', min_stock_level,
                    'purchase_price', purchase_price,
                    'estimated_purchase_value', estimated_purchase_value,
                    'stock_status', stock_status
                )
                ORDER BY LOWER(product_name), branch_name
            ),
            '[]'::JSONB
        ),
        'summary',
        jsonb_build_object(
            'tracked_product_count', COUNT(DISTINCT product_id),
            'inventory_row_count', COUNT(*),
            'in_stock_count', COUNT(*) FILTER (WHERE stock_status = 'in_stock'),
            'low_stock_count', COUNT(*) FILTER (WHERE stock_status = 'low_stock'),
            'out_of_stock_count', COUNT(*) FILTER (WHERE stock_status = 'out_of_stock'),
            'estimated_purchase_value',
                COALESCE(SUM(estimated_purchase_value), 0)
        )
    )
    INTO v_result
    FROM inventory_rows;

    RETURN v_result;
END;
$function$;

ALTER FUNCTION public.fn_business_inventory_list(UUID, UUID, UUID)
OWNER TO nokshighor_inventory_reader;
REVOKE ALL ON FUNCTION public.fn_business_inventory_list(UUID, UUID, UUID)
FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_business_inventory_list(UUID, UUID, UUID)
TO nokshighor_app;

COMMENT ON FUNCTION public.fn_fifo_current_inventory_value(UUID, UUID, UUID)
IS 'Values a warehouse product from its remaining FIFO stock ledger layers.';
COMMENT ON FUNCTION public.fn_business_inventory_list(UUID, UUID, UUID)
IS 'Returns branch-scoped balances and FIFO-valued inventory from the append-only stock ledger.';

COMMIT;
