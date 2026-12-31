BEGIN;

GRANT SELECT (warehouse_name)
    ON public.warehouses TO nokshighor_inventory_reader;
GRANT SELECT (expiry_date)
    ON public.stock_ledger TO nokshighor_inventory_reader;

CREATE OR REPLACE FUNCTION public.fn_business_inventory_expiry_batches(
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
          AND (
              v_is_super_admin
              OR br.id = ANY(v_accessible_branch_ids)
          )
    ),
    inbound_layers AS (
        SELECT
            sl.id,
            sl.product_id,
            sl.warehouse_id,
            sl.expiry_date,
            sl.quantity,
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
            sl.product_id,
            sl.warehouse_id,
            SUM(sl.quantity) AS quantity
        FROM public.stock_ledger sl
        JOIN public.warehouses w
          ON w.business_id = sl.business_id
         AND w.id = sl.warehouse_id
        JOIN accessible_branches br ON br.id = w.branch_id
        WHERE sl.business_id = p_business_id
          AND sl.movement_direction = 'OUT'
          AND w.is_active
          AND w.deleted_at IS NULL
        GROUP BY sl.product_id, sl.warehouse_id
    ),
    remaining_layers AS (
        SELECT
            layer.product_id,
            layer.warehouse_id,
            layer.expiry_date,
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
          ON outflow.product_id = layer.product_id
         AND outflow.warehouse_id = layer.warehouse_id
    ),
    expiry_rows AS (
        SELECT
            layer.product_id,
            br.id AS branch_id,
            w.id AS warehouse_id,
            w.warehouse_name,
            layer.expiry_date,
            (layer.expiry_date - CURRENT_DATE)::INTEGER AS days_left,
            SUM(layer.available_quantity)::NUMERIC(14,3) AS available_quantity
        FROM remaining_layers layer
        JOIN public.warehouses w
          ON w.id = layer.warehouse_id
         AND w.business_id = p_business_id
        JOIN accessible_branches br ON br.id = w.branch_id
        WHERE layer.expiry_date IS NOT NULL
          AND layer.available_quantity > 0
        GROUP BY
            layer.product_id, br.id, w.id, w.warehouse_name, layer.expiry_date
    )
    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'product_id', expiry_rows.product_id,
                'branch_id', expiry_rows.branch_id,
                'warehouse_id', expiry_rows.warehouse_id,
                'warehouse_name', expiry_rows.warehouse_name,
                'expiry_date', expiry_rows.expiry_date,
                'days_left', expiry_rows.days_left,
                'available_quantity', expiry_rows.available_quantity
            )
            ORDER BY expiry_rows.product_id, expiry_rows.branch_id,
                     expiry_rows.warehouse_name, expiry_rows.expiry_date
        ),
        '[]'::JSONB
    )
    INTO v_result
    FROM expiry_rows;

    RETURN v_result;
END;
$function$;

ALTER FUNCTION public.fn_business_inventory_expiry_batches(UUID, UUID, UUID)
    OWNER TO nokshighor_inventory_reader;
REVOKE ALL ON FUNCTION public.fn_business_inventory_expiry_batches(UUID, UUID, UUID)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_business_inventory_expiry_batches(UUID, UUID, UUID)
    TO nokshighor_app;

COMMIT;
