BEGIN;

GRANT SELECT (input_tax_recoverable_snapshot)
ON public.purchases TO nokshighor_inventory_reader;
GRANT SELECT (business_id, id, purchase_id, quantity, tax_amount)
ON public.purchase_items TO nokshighor_inventory_reader;

CREATE OR REPLACE FUNCTION public.fn_business_inventory_recoverable_tax_amounts(
    p_actor_user_id UUID,
    p_business_id UUID,
    p_branch_id UUID DEFAULT NULL
)
RETURNS TABLE (
    product_id UUID,
    branch_id UUID,
    input_tax_recoverable_tax_amount NUMERIC(14,2)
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
            sl.business_id,
            sl.product_id,
            sl.warehouse_id,
            w.branch_id,
            sl.quantity,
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
            LEAST(
                layer.quantity,
                GREATEST(
                    0,
                    COALESCE(outflow.quantity, 0) - layer.quantity_before_layer
                )
            )::NUMERIC(14,3) AS consumed_quantity,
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
    recoverable_layers AS (
        SELECT
            layer.product_id,
            layer.branch_id,
            pi.tax_amount - ROUND(
                layer.consumed_quantity * pi.tax_amount / pi.quantity,
                2
            ) AS remaining_tax_amount
        FROM remaining_layers layer
        JOIN public.purchase_items pi
          ON pi.id = layer.purchase_item_id
         AND pi.business_id = p_business_id
        JOIN public.purchases pur
          ON pur.id = pi.purchase_id
         AND pur.business_id = pi.business_id
        WHERE pur.input_tax_recoverable_snapshot IS TRUE
          AND layer.available_quantity > 0
    )
    SELECT
        layer.product_id,
        layer.branch_id,
        COALESCE(SUM(layer.remaining_tax_amount), 0)::NUMERIC(14,2)
    FROM recoverable_layers layer
    GROUP BY layer.product_id, layer.branch_id
    ORDER BY layer.product_id, layer.branch_id;
END;
$function$;

ALTER FUNCTION public.fn_business_inventory_recoverable_tax_amounts(UUID, UUID, UUID)
OWNER TO nokshighor_inventory_reader;
REVOKE ALL ON FUNCTION public.fn_business_inventory_recoverable_tax_amounts(UUID, UUID, UUID)
FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_business_inventory_recoverable_tax_amounts(UUID, UUID, UUID)
TO nokshighor_app;

COMMIT;
