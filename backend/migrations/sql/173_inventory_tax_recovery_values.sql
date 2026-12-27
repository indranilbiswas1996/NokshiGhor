BEGIN;

GRANT SELECT (total_cost)
ON public.stock_ledger TO nokshighor_inventory_reader;

DROP FUNCTION public.fn_business_inventory_tax_recovery_balances(UUID, UUID, UUID);

CREATE FUNCTION public.fn_business_inventory_tax_recovery_balances(
    p_actor_user_id UUID,
    p_business_id UUID,
    p_branch_id UUID DEFAULT NULL
)
RETURNS TABLE (
    product_id UUID,
    branch_id UUID,
    input_tax_recoverable_quantity NUMERIC(14,3),
    input_tax_non_recoverable_quantity NUMERIC(14,3),
    unclassified_quantity NUMERIC(14,3),
    input_tax_recoverable_value NUMERIC(14,2),
    input_tax_non_recoverable_value NUMERIC(14,2)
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

    RETURN QUERY
    WITH accessible_branches AS (
        SELECT br.id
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
    inbound_layers AS (
        SELECT
            sl.id,
            sl.business_id,
            sl.product_id,
            sl.warehouse_id,
            w.branch_id,
            sl.quantity,
            sl.total_cost,
            sl.purchase_item_id,
            COALESCE(
                SUM(sl.quantity) OVER (
                    PARTITION BY sl.business_id, sl.product_id, sl.warehouse_id
                    ORDER BY sl.movement_at, sl.created_at, sl.id
                    ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
                ),
                0
            ) AS quantity_before_layer
        FROM public.stock_ledger sl
        JOIN public.warehouses w
          ON w.business_id = sl.business_id
         AND w.id = sl.warehouse_id
        JOIN accessible_branches br ON br.id = w.branch_id
        WHERE sl.business_id = p_business_id
          AND sl.movement_direction = 'IN'
          AND w.is_active
          AND w.deleted_at IS NULL
    ),
    outflows AS (
        SELECT
            sl.business_id,
            sl.product_id,
            sl.warehouse_id,
            SUM(sl.quantity) AS quantity
        FROM public.stock_ledger sl
        WHERE sl.business_id = p_business_id
          AND sl.movement_direction = 'OUT'
        GROUP BY sl.business_id, sl.product_id, sl.warehouse_id
    ),
    remaining_layers AS (
        SELECT
            layer.product_id,
            layer.branch_id,
            layer.purchase_item_id,
            layer.total_cost - ROUND(
                LEAST(
                    layer.quantity,
                    GREATEST(
                        0,
                        COALESCE(outflow.quantity, 0) - layer.quantity_before_layer
                    )
                ) * layer.total_cost / layer.quantity,
                2
            ) AS available_value,
            GREATEST(
                0,
                layer.quantity
                - GREATEST(
                    0,
                    COALESCE(outflow.quantity, 0) - layer.quantity_before_layer
                )
            )::NUMERIC(14,3) AS available_quantity
        FROM inbound_layers layer
        LEFT JOIN outflows outflow
          ON outflow.business_id = layer.business_id
         AND outflow.product_id = layer.product_id
         AND outflow.warehouse_id = layer.warehouse_id
    ),
    classified_layers AS (
        SELECT
            layer.product_id,
            layer.branch_id,
            layer.available_quantity,
            layer.available_value,
            pur.input_tax_recoverable_snapshot
        FROM remaining_layers layer
        LEFT JOIN public.purchase_items pi
          ON pi.id = layer.purchase_item_id
         AND pi.business_id = p_business_id
        LEFT JOIN public.purchases pur
          ON pur.id = pi.purchase_id
         AND pur.business_id = pi.business_id
    )
    SELECT
        layer.product_id,
        layer.branch_id,
        COALESCE(SUM(layer.available_quantity) FILTER (
            WHERE layer.input_tax_recoverable_snapshot IS TRUE
        ), 0)::NUMERIC(14,3),
        COALESCE(SUM(layer.available_quantity) FILTER (
            WHERE layer.input_tax_recoverable_snapshot IS FALSE
        ), 0)::NUMERIC(14,3),
        COALESCE(SUM(layer.available_quantity) FILTER (
            WHERE layer.input_tax_recoverable_snapshot IS NULL
        ), 0)::NUMERIC(14,3),
        COALESCE(SUM(layer.available_value) FILTER (
            WHERE layer.input_tax_recoverable_snapshot IS TRUE
        ), 0)::NUMERIC(14,2),
        COALESCE(SUM(layer.available_value) FILTER (
            WHERE layer.input_tax_recoverable_snapshot IS FALSE
        ), 0)::NUMERIC(14,2)
    FROM classified_layers layer
    WHERE layer.available_quantity > 0
    GROUP BY layer.product_id, layer.branch_id
    ORDER BY layer.product_id, layer.branch_id;
END;
$function$;

ALTER FUNCTION public.fn_business_inventory_tax_recovery_balances(UUID, UUID, UUID)
OWNER TO nokshighor_inventory_reader;
REVOKE ALL ON FUNCTION public.fn_business_inventory_tax_recovery_balances(UUID, UUID, UUID)
FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_business_inventory_tax_recovery_balances(UUID, UUID, UUID)
TO nokshighor_app;

COMMIT;
