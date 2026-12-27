BEGIN;

ALTER TABLE public.purchases
    ADD COLUMN IF NOT EXISTS input_tax_recoverable_snapshot BOOLEAN;

COMMENT ON COLUMN public.purchases.input_tax_recoverable_snapshot
IS 'Input tax recovery setting captured when the purchase is posted; NULL for purchases posted before this snapshot was introduced.';

GRANT SELECT (business_id, input_tax_recoverable)
ON public.business_tax_settings TO nokshighor_purchase_manager;

GRANT UPDATE (input_tax_recoverable_snapshot)
ON public.purchases TO nokshighor_purchase_manager;

GRANT SELECT (total_cost)
ON public.stock_ledger TO nokshighor_fifo_allocator;

CREATE OR REPLACE FUNCTION public.fn_post_purchase(
    p_actor_user_id UUID,
    p_business_id UUID,
    p_purchase_id UUID,
    p_branch_id UUID DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_purchase RECORD;
    v_item RECORD;
    v_product_id UUID;
    v_item_count INTEGER;
    v_input_tax_recoverable BOOLEAN;
    v_stock_unit_cost NUMERIC(14,2);
    v_stock_total_cost NUMERIC(14,2);
BEGIN
    IF NOT public.fn_product_catalog_access(
        p_actor_user_id, p_business_id, TRUE
    ) THEN
        RAISE EXCEPTION 'Purchase management access is not allowed'
            USING ERRCODE = '42501';
    END IF;

    SELECT pur.id, pur.warehouse_id, pur.purchase_number, pur.purchase_status,
           pur.purchase_date
    INTO v_purchase
    FROM public.purchases pur
    WHERE pur.id = p_purchase_id
      AND pur.business_id = p_business_id
      AND pur.deleted_at IS NULL
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Purchase not found'
            USING ERRCODE = 'P0001';
    END IF;
    IF v_purchase.purchase_status <> 'draft' THEN
        RAISE EXCEPTION 'Only draft purchases can be posted'
            USING ERRCODE = 'P0001';
    END IF;

    PERFORM public.fn_purchase_validate_branch(
        p_actor_user_id, p_business_id, p_branch_id, v_purchase.warehouse_id
    );

    SELECT COUNT(*)
    INTO v_item_count
    FROM public.purchase_items pi
    WHERE pi.business_id = p_business_id
      AND pi.purchase_id = p_purchase_id
      AND pi.deleted_at IS NULL;

    IF v_item_count = 0 THEN
        RAISE EXCEPTION 'Cannot post a purchase without items'
            USING ERRCODE = 'P0001';
    END IF;

    SELECT COALESCE((
        SELECT settings.input_tax_recoverable
        FROM public.business_tax_settings settings
        WHERE settings.business_id = p_business_id
    ), FALSE)
    INTO v_input_tax_recoverable;

    FOR v_product_id IN
        SELECT DISTINCT pi.product_id
        FROM public.purchase_items pi
        WHERE pi.business_id = p_business_id
          AND pi.purchase_id = p_purchase_id
          AND pi.deleted_at IS NULL
        ORDER BY pi.product_id
    LOOP
        PERFORM pg_catalog.pg_advisory_xact_lock(
            pg_catalog.hashtextextended(
                p_business_id::TEXT || ':' || v_purchase.warehouse_id::TEXT
                || ':' || v_product_id::TEXT,
                0
            )
        );
    END LOOP;

    FOR v_item IN
        SELECT pi.id, pi.product_id, pi.quantity, pi.unit_id, pi.unit_cost,
               pi.tax_amount
        FROM public.purchase_items pi
        WHERE pi.business_id = p_business_id
          AND pi.purchase_id = p_purchase_id
          AND pi.deleted_at IS NULL
        ORDER BY pi.product_id, pi.id
    LOOP
        v_stock_total_cost := ROUND(v_item.quantity * v_item.unit_cost, 2);
        v_stock_unit_cost := v_item.unit_cost;
        IF NOT v_input_tax_recoverable THEN
            v_stock_total_cost := v_stock_total_cost + v_item.tax_amount;
            IF v_item.tax_amount > 0 THEN
                v_stock_unit_cost := ROUND(
                    v_stock_total_cost / v_item.quantity,
                    2
                );
            END IF;
        END IF;

        INSERT INTO public.stock_ledger (
            business_id, product_id, warehouse_id, movement_type,
            movement_direction, quantity, unit_id, unit_cost, total_cost,
            purchase_item_id, movement_at, notes, created_by
        )
        VALUES (
            p_business_id, v_item.product_id, v_purchase.warehouse_id,
            'purchase_in', 'IN', v_item.quantity, v_item.unit_id,
            v_stock_unit_cost,
            v_stock_total_cost,
            v_item.id, (v_purchase.purchase_date::TIMESTAMP AT TIME ZONE 'UTC'),
            'Purchase posting: ' || v_purchase.purchase_number,
            p_actor_user_id
        );
    END LOOP;

    UPDATE public.purchases
    SET purchase_status = 'posted',
        input_tax_recoverable_snapshot = v_input_tax_recoverable,
        posted_at = CURRENT_TIMESTAMP,
        posted_by = p_actor_user_id,
        updated_at = CURRENT_TIMESTAMP,
        updated_by = p_actor_user_id
    WHERE id = p_purchase_id
      AND business_id = p_business_id
      AND purchase_status = 'draft';

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Purchase posting status update failed'
            USING ERRCODE = 'P0001';
    END IF;

    RETURN p_purchase_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.fn_fifo_calculate_sale_allocation(
    p_business_id UUID,
    p_product_id UUID,
    p_warehouse_id UUID,
    p_quantity NUMERIC,
    p_exclude_ledger_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_previous_outflow NUMERIC(14,3);
    v_needed NUMERIC(14,3) := p_quantity;
    v_take NUMERIC(14,3);
    v_layer RECORD;
    v_allocations JSONB := '[]'::JSONB;
    v_layer_cost NUMERIC(14,2);
    v_total_cost NUMERIC(14,2) := 0;
BEGIN
    SELECT COALESCE(SUM(sl.quantity), 0)
    INTO v_previous_outflow
    FROM public.stock_ledger sl
    WHERE sl.business_id = p_business_id
      AND sl.product_id = p_product_id
      AND sl.warehouse_id = p_warehouse_id
      AND sl.movement_direction = 'OUT'
      AND (p_exclude_ledger_id IS NULL OR sl.id <> p_exclude_ledger_id);

    FOR v_layer IN
        WITH inbound_layers AS (
            SELECT
                sl.id,
                sl.quantity,
                sl.total_cost,
                sl.movement_at,
                sl.created_at,
                COALESCE(
                    SUM(sl.quantity) OVER (
                        ORDER BY sl.movement_at, sl.created_at, sl.id
                        ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
                    ),
                    0
                ) AS quantity_before_layer
            FROM public.stock_ledger sl
            WHERE sl.business_id = p_business_id
              AND sl.product_id = p_product_id
              AND sl.warehouse_id = p_warehouse_id
              AND sl.movement_direction = 'IN'
        )
        SELECT
            il.id,
            il.quantity,
            il.total_cost,
            ROUND(il.total_cost / il.quantity, 2) AS unit_cost,
            LEAST(
                il.quantity,
                GREATEST(0, v_previous_outflow - il.quantity_before_layer)
            )::NUMERIC(14,3) AS quantity_consumed_before_layer,
            GREATEST(
                0,
                il.quantity
                - GREATEST(0, v_previous_outflow - il.quantity_before_layer)
            )::NUMERIC(14,3) AS available_quantity
        FROM inbound_layers il
        WHERE GREATEST(
            0,
            il.quantity
            - GREATEST(0, v_previous_outflow - il.quantity_before_layer)
        ) > 0
        ORDER BY il.movement_at, il.created_at, il.id
    LOOP
        EXIT WHEN v_needed <= 0;

        v_take := LEAST(v_needed, v_layer.available_quantity);
        v_layer_cost := ROUND(
            (v_layer.quantity_consumed_before_layer + v_take)
                * v_layer.total_cost / v_layer.quantity,
            2
        ) - ROUND(
            v_layer.quantity_consumed_before_layer
                * v_layer.total_cost / v_layer.quantity,
            2
        );
        v_total_cost := v_total_cost + v_layer_cost;
        v_allocations := v_allocations || jsonb_build_array(
            jsonb_build_object(
                'inbound_ledger_id', v_layer.id,
                'quantity', v_take,
                'unit_cost', v_layer.unit_cost,
                'total_cost', v_layer_cost
            )
        );
        v_needed := v_needed - v_take;
    END LOOP;

    IF v_needed > 0 THEN
        RAISE EXCEPTION 'Insufficient FIFO stock layers for sale'
            USING ERRCODE = 'P0001';
    END IF;

    RETURN jsonb_build_object(
        'allocations', v_allocations,
        'total_cost', v_total_cost
    );
END;
$function$;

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
            sl.total_cost,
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
            layers.total_cost - ROUND(
                LEAST(
                    layers.quantity,
                    GREATEST(0, outflows.quantity - layers.quantity_before_layer)
                ) * layers.total_cost / layers.quantity,
                2
            )
        ),
        0
    )::NUMERIC(14,2)
    FROM inbound_layers layers
    CROSS JOIN outflows;
$function$;

ALTER FUNCTION public.fn_post_purchase(UUID, UUID, UUID, UUID)
OWNER TO nokshighor_purchase_manager;
REVOKE ALL ON FUNCTION public.fn_post_purchase(UUID, UUID, UUID, UUID)
FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_post_purchase(UUID, UUID, UUID, UUID)
TO nokshighor_app;

COMMENT ON FUNCTION public.fn_post_purchase(UUID, UUID, UUID, UUID)
IS 'Posts a purchase atomically, snapshots input tax recovery, and creates stock receipt ledger entries using the resulting inventory cost.';

ALTER FUNCTION public.fn_fifo_calculate_sale_allocation(
    UUID, UUID, UUID, NUMERIC, UUID
)
OWNER TO nokshighor_fifo_allocator;
REVOKE ALL ON FUNCTION public.fn_fifo_calculate_sale_allocation(
    UUID, UUID, UUID, NUMERIC, UUID
)
FROM PUBLIC;

ALTER FUNCTION public.fn_fifo_current_inventory_value(UUID, UUID, UUID)
OWNER TO nokshighor_fifo_allocator;
REVOKE ALL ON FUNCTION public.fn_fifo_current_inventory_value(UUID, UUID, UUID)
FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_fifo_current_inventory_value(UUID, UUID, UUID)
TO nokshighor_inventory_reader;

COMMIT;
