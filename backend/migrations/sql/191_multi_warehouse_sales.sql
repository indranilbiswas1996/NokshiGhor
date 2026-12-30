BEGIN;

ALTER TABLE public.sale_items
    ADD COLUMN warehouse_id UUID;

ALTER TABLE public.sale_items
    ADD CONSTRAINT fk_sale_items_warehouse_same_business
    FOREIGN KEY (business_id, warehouse_id)
    REFERENCES public.warehouses (business_id, id)
    ON DELETE RESTRICT;

CREATE INDEX idx_sale_items_warehouse
    ON public.sale_items (business_id, warehouse_id, product_id)
    WHERE deleted_at IS NULL;

GRANT SELECT (
    id, business_id, branch_id, warehouse_name, warehouse_code, is_active, deleted_at
)
    ON public.warehouses TO nokshighor_sales_reference_reader;
GRANT SELECT (id, business_id, branch_name, is_active)
    ON public.branches TO nokshighor_sales_reference_reader;
GRANT SELECT (business_id, product_id, warehouse_id, movement_direction, quantity)
    ON public.stock_ledger TO nokshighor_sales_reference_reader;
GRANT EXECUTE ON FUNCTION public.fn_accessible_branch_list(UUID, UUID)
    TO nokshighor_sales_reference_reader;
GRANT EXECUTE ON FUNCTION public.fn_is_super_admin(UUID)
    TO nokshighor_sales_reference_reader;
GRANT EXECUTE ON FUNCTION public.fn_validate_branch_context(UUID, UUID, UUID, UUID)
    TO nokshighor_sales_reference_reader;

CREATE OR REPLACE FUNCTION public.fn_get_sales_warehouse_stock(
    p_user_id UUID,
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
    IF p_user_id IS NULL OR p_business_id IS NULL THEN
        RAISE EXCEPTION 'User and business are required' USING ERRCODE = '42501';
    END IF;

    v_is_super_admin := public.fn_is_super_admin(p_user_id);

    IF NOT EXISTS (
        SELECT 1
        FROM public.businesses b
        WHERE b.id = p_business_id
          AND b.status = 'active'
          AND b.deleted_at IS NULL
    ) THEN
        RAISE EXCEPTION 'Active business was not found' USING ERRCODE = 'P0002';
    END IF;

    IF NOT v_is_super_admin AND NOT EXISTS (
        SELECT 1
        FROM public.business_users bu
        WHERE bu.business_id = p_business_id
          AND bu.user_id = p_user_id
          AND bu.status = 'active'
    ) THEN
        RAISE EXCEPTION 'Active business membership required' USING ERRCODE = '42501';
    END IF;

    SELECT COALESCE(array_agg(accessible.id), ARRAY[]::UUID[])
    INTO v_accessible_branch_ids
    FROM public.fn_accessible_branch_list(p_business_id, p_user_id) accessible;

    IF p_branch_id IS NOT NULL THEN
        PERFORM public.fn_validate_branch_context(
            p_business_id, p_user_id, p_branch_id, NULL
        );
    END IF;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'product_id', balance.product_id,
                'warehouse_id', balance.warehouse_id,
                'warehouse_name', balance.warehouse_name,
                'warehouse_code', balance.warehouse_code,
                'branch_id', balance.branch_id,
                'branch_name', balance.branch_name,
                'available_quantity', balance.available_quantity
            )
            ORDER BY balance.product_id, balance.warehouse_name, balance.warehouse_id
        ),
        '[]'::JSONB
    )
    INTO v_result
    FROM (
        SELECT
            sl.product_id,
            w.id AS warehouse_id,
            w.warehouse_name,
            w.warehouse_code,
            br.id AS branch_id,
            br.branch_name,
            SUM(
                CASE sl.movement_direction
                    WHEN 'IN' THEN sl.quantity
                    WHEN 'OUT' THEN -sl.quantity
                    ELSE 0
                END
            )::NUMERIC(14,3) AS available_quantity
        FROM public.stock_ledger sl
        JOIN public.warehouses w
          ON w.business_id = sl.business_id
         AND w.id = sl.warehouse_id
        JOIN public.branches br
          ON br.business_id = w.business_id
         AND br.id = w.branch_id
        WHERE sl.business_id = p_business_id
          AND w.is_active = TRUE
          AND w.deleted_at IS NULL
          AND br.is_active = TRUE
          AND br.id = ANY(v_accessible_branch_ids)
          AND (p_branch_id IS NULL OR br.id = p_branch_id)
        GROUP BY sl.product_id, w.id, w.warehouse_name, w.warehouse_code,
                 br.id, br.branch_name
        HAVING SUM(
            CASE sl.movement_direction
                WHEN 'IN' THEN sl.quantity
                WHEN 'OUT' THEN -sl.quantity
                ELSE 0
            END
        ) > 0
    ) balance;

    RETURN v_result;
END;
$function$;

ALTER FUNCTION public.fn_get_sales_warehouse_stock(UUID, UUID, UUID)
    OWNER TO nokshighor_sales_reference_reader;
REVOKE ALL ON FUNCTION public.fn_get_sales_warehouse_stock(UUID, UUID, UUID)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_get_sales_warehouse_stock(UUID, UUID, UUID)
    TO nokshighor_app;

GRANT SELECT (
    id, business_id, sale_id, product_id, track_inventory_snapshot,
    quantity, unit_price, discount_amount, deleted_at, warehouse_id
)
    ON public.sale_items TO nokshighor_sales_writer;
GRANT UPDATE (warehouse_id, updated_at, updated_by)
    ON public.sale_items TO nokshighor_sales_writer;
GRANT SELECT (id, business_id, sale_status, warehouse_id)
    ON public.sales TO nokshighor_sales_writer;
GRANT UPDATE (warehouse_id, updated_at, updated_by)
    ON public.sales TO nokshighor_sales_writer;
GRANT SELECT (id, business_id, branch_id, is_active, deleted_at)
    ON public.warehouses TO nokshighor_sales_writer;
GRANT SELECT (id, business_id, is_active)
    ON public.branches TO nokshighor_sales_writer;
GRANT SELECT (id, business_id, branch_id, is_active, deleted_at)
    ON public.warehouses TO nokshighor_sale_poster;
GRANT SELECT (id, business_id, is_active)
    ON public.branches TO nokshighor_sale_poster;
GRANT EXECUTE ON FUNCTION public.fn_is_super_admin(UUID)
    TO nokshighor_sales_writer;
GRANT EXECUTE ON FUNCTION public.fn_validate_branch_context(UUID, UUID, UUID, UUID)
    TO nokshighor_sales_writer;

CREATE OR REPLACE FUNCTION public.fn_set_sale_line_warehouses(
    p_business_id UUID,
    p_user_id UUID,
    p_sale_id UUID,
    p_branch_id UUID,
    p_items JSONB
)
RETURNS BOOLEAN
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_sale_status VARCHAR(30);
    v_item JSONB;
    v_product_id UUID;
    v_warehouse_id UUID;
    v_item_branch_id UUID;
    v_sale_branch_id UUID;
    v_sale_item_id UUID;
    v_quantity NUMERIC(14,3);
    v_unit_price NUMERIC(14,2);
    v_discount_amount NUMERIC(14,2);
    v_tracked BOOLEAN;
    v_item_count INTEGER;
    v_input_count INTEGER;
BEGIN
    IF p_business_id IS NULL OR p_user_id IS NULL OR p_sale_id IS NULL
       OR jsonb_typeof(p_items) <> 'array' THEN
        RAISE EXCEPTION 'Invalid sale warehouse assignment' USING ERRCODE = 'P0001';
    END IF;

    IF NOT public.fn_is_super_admin(p_user_id) AND NOT EXISTS (
        SELECT 1
        FROM public.business_users bu
        JOIN public.businesses b ON b.id = bu.business_id
        WHERE bu.business_id = p_business_id
          AND bu.user_id = p_user_id
          AND bu.status = 'active'
          AND b.status = 'active'
          AND b.deleted_at IS NULL
    ) THEN
        RAISE EXCEPTION 'Active business membership required' USING ERRCODE = '42501';
    END IF;

    SELECT s.sale_status INTO v_sale_status
    FROM public.sales s
    WHERE s.id = p_sale_id
      AND s.business_id = p_business_id
      AND s.deleted_at IS NULL
    FOR UPDATE;

    IF NOT FOUND OR v_sale_status <> 'draft' THEN
        RAISE EXCEPTION 'Only an active draft can be assigned warehouses' USING ERRCODE = 'P0001';
    END IF;

    SELECT COUNT(*) INTO v_item_count
    FROM public.sale_items si
    WHERE si.business_id = p_business_id
      AND si.sale_id = p_sale_id
      AND si.deleted_at IS NULL;

    SELECT COUNT(*) INTO v_input_count
    FROM jsonb_array_elements(p_items);

    IF v_item_count <> v_input_count THEN
        RAISE EXCEPTION 'Sale item count does not match warehouse assignments' USING ERRCODE = 'P0001';
    END IF;

    FOR v_item IN SELECT value FROM jsonb_array_elements(p_items)
    LOOP
        v_product_id := NULLIF(v_item->>'product_id', '')::UUID;
        v_warehouse_id := NULLIF(v_item->>'warehouse_id', '')::UUID;
                v_quantity := NULLIF(v_item->>'quantity', '')::NUMERIC(14,3);
                v_discount_amount := COALESCE(
                        NULLIF(v_item->>'discount_amount', '')::NUMERIC(14,2), 0
                );

                SELECT COALESCE(
                        NULLIF(v_item->>'unit_price', '')::NUMERIC(14,2),
                        p.selling_price
                ) INTO v_unit_price
                FROM public.products p
                WHERE p.business_id = p_business_id
                    AND p.id = v_product_id;

                SELECT si.id INTO v_sale_item_id
                FROM public.sale_items si
                WHERE si.business_id = p_business_id
                    AND si.sale_id = p_sale_id
                    AND si.product_id = v_product_id
                    AND si.quantity = v_quantity
                    AND si.unit_price = v_unit_price
                    AND si.discount_amount = v_discount_amount
                    AND si.warehouse_id IS NULL
                    AND si.deleted_at IS NULL
                ORDER BY si.id
                LIMIT 1
                FOR UPDATE;

                IF NOT FOUND THEN
                        RAISE EXCEPTION 'Sale item could not be matched to its warehouse source' USING ERRCODE = 'P0001';
                END IF;

                SELECT si.track_inventory_snapshot INTO v_tracked
                FROM public.sale_items si
                WHERE si.business_id = p_business_id
                    AND si.id = v_sale_item_id;

        IF v_tracked AND v_warehouse_id IS NULL THEN
            RAISE EXCEPTION 'Choose a warehouse for every inventory product' USING ERRCODE = 'P0001';
        END IF;

        v_item_branch_id := NULL;
        IF v_warehouse_id IS NOT NULL THEN
            SELECT w.branch_id INTO v_item_branch_id
            FROM public.warehouses w
            JOIN public.branches br
              ON br.business_id = w.business_id
             AND br.id = w.branch_id
             AND br.is_active = TRUE
            WHERE w.id = v_warehouse_id
              AND w.business_id = p_business_id
              AND w.is_active = TRUE
              AND w.deleted_at IS NULL;

            IF NOT FOUND THEN
                RAISE EXCEPTION 'Selected warehouse is unavailable' USING ERRCODE = 'P0001';
            END IF;

            IF p_branch_id IS NOT NULL AND v_item_branch_id <> p_branch_id THEN
                RAISE EXCEPTION 'All sale warehouses must belong to the selected branch' USING ERRCODE = 'P0001';
            END IF;

            PERFORM public.fn_validate_branch_context(
                p_business_id, p_user_id, v_item_branch_id, v_warehouse_id
            );

            IF v_sale_branch_id IS NULL THEN
                v_sale_branch_id := v_item_branch_id;
            ELSIF v_sale_branch_id <> v_item_branch_id THEN
                RAISE EXCEPTION 'All warehouses in a sale must belong to the same branch' USING ERRCODE = 'P0001';
            END IF;
        END IF;

        UPDATE public.sale_items
        SET warehouse_id = v_warehouse_id,
            updated_at = CURRENT_TIMESTAMP,
            updated_by = p_user_id
                WHERE business_id = p_business_id
                    AND id = v_sale_item_id;
    END LOOP;

    IF v_sale_branch_id IS NOT NULL AND p_branch_id IS NOT NULL
       AND v_sale_branch_id <> p_branch_id THEN
        RAISE EXCEPTION 'Sale warehouse does not belong to selected branch' USING ERRCODE = 'P0001';
    END IF;

    UPDATE public.sales s
    SET warehouse_id = COALESCE(
            (SELECT si.warehouse_id
             FROM public.sale_items si
             WHERE si.business_id = p_business_id
               AND si.sale_id = p_sale_id
               AND si.warehouse_id IS NOT NULL
               AND si.deleted_at IS NULL
             ORDER BY si.id
             LIMIT 1),
            s.warehouse_id
        ),
        updated_at = CURRENT_TIMESTAMP,
        updated_by = p_user_id
    WHERE s.id = p_sale_id
      AND s.business_id = p_business_id;

    RETURN TRUE;
END;
$function$;

ALTER FUNCTION public.fn_set_sale_line_warehouses(UUID, UUID, UUID, UUID, JSONB)
    OWNER TO nokshighor_sales_writer;
REVOKE ALL ON FUNCTION public.fn_set_sale_line_warehouses(UUID, UUID, UUID, UUID, JSONB)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_set_sale_line_warehouses(UUID, UUID, UUID, UUID, JSONB)
    TO nokshighor_app;

GRANT SELECT (id, business_id, branch_id, is_active, deleted_at)
    ON public.warehouses TO nokshighor_sale_poster;
GRANT SELECT (warehouse_id)
    ON public.sale_items TO nokshighor_sale_poster;

CREATE OR REPLACE FUNCTION public.fn_post_sale(
    p_business_id UUID,
    p_user_id UUID,
    p_sale_id UUID
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_sale_status VARCHAR(30);
    v_sale_number VARCHAR(80);
    v_header_warehouse_id UUID;
    v_item_count INTEGER;
    v_inventory_item_count INTEGER;
    v_unassigned_count INTEGER;
    v_available_quantity NUMERIC(14,3);
    v_item RECORD;
    v_stock_check RECORD;
BEGIN
    IF p_business_id IS NULL OR p_user_id IS NULL OR p_sale_id IS NULL THEN
        RAISE EXCEPTION 'Business, user and sale are required';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.business_users bu
        JOIN public.businesses b ON b.id = bu.business_id
        WHERE bu.business_id = p_business_id
          AND bu.user_id = p_user_id
          AND bu.status = 'active'
          AND b.status = 'active'
          AND b.deleted_at IS NULL
    ) AND NOT public.fn_is_super_admin(p_user_id) THEN
        RAISE EXCEPTION 'Active business membership required';
    END IF;

    SELECT s.sale_status, s.sale_number, s.warehouse_id
    INTO v_sale_status, v_sale_number, v_header_warehouse_id
    FROM public.sales s
    WHERE s.business_id = p_business_id
      AND s.id = p_sale_id
      AND s.deleted_at IS NULL
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Sale not found';
    END IF;
    IF v_sale_status <> 'draft' THEN
        RAISE EXCEPTION 'Only draft sales can be posted';
    END IF;

    SELECT COUNT(*),
           COUNT(*) FILTER (WHERE si.track_inventory_snapshot),
           COUNT(*) FILTER (
               WHERE si.track_inventory_snapshot
                 AND COALESCE(si.warehouse_id, v_header_warehouse_id) IS NULL
           )
    INTO v_item_count, v_inventory_item_count, v_unassigned_count
    FROM public.sale_items si
    WHERE si.business_id = p_business_id
      AND si.sale_id = p_sale_id
      AND si.deleted_at IS NULL;

    IF v_item_count = 0 THEN
        RAISE EXCEPTION 'Cannot post a sale without items';
    END IF;
    IF v_unassigned_count > 0 THEN
        RAISE EXCEPTION 'A warehouse is required for every inventory sale item';
    END IF;

    FOR v_stock_check IN
        SELECT DISTINCT si.product_id,
               COALESCE(si.warehouse_id, v_header_warehouse_id) AS warehouse_id
        FROM public.sale_items si
        WHERE si.business_id = p_business_id
          AND si.sale_id = p_sale_id
          AND si.deleted_at IS NULL
          AND si.track_inventory_snapshot
        ORDER BY warehouse_id, si.product_id
    LOOP
        IF NOT EXISTS (
            SELECT 1 FROM public.warehouses w
            JOIN public.branches br
              ON br.business_id = w.business_id
             AND br.id = w.branch_id
            WHERE w.id = v_stock_check.warehouse_id
              AND w.business_id = p_business_id
              AND w.is_active
              AND w.deleted_at IS NULL
              AND br.is_active
        ) THEN
            RAISE EXCEPTION 'Sale warehouse is inactive or unavailable';
        END IF;

        PERFORM pg_catalog.pg_advisory_xact_lock(
            pg_catalog.hashtextextended(
                p_business_id::TEXT || ':' || v_stock_check.warehouse_id::TEXT
                    || ':' || v_stock_check.product_id::TEXT,
                0
            )
        );
    END LOOP;

    FOR v_stock_check IN
        SELECT si.product_id,
               COALESCE(si.warehouse_id, v_header_warehouse_id) AS warehouse_id,
               SUM(si.quantity)::NUMERIC(14,3) AS required_quantity
        FROM public.sale_items si
        WHERE si.business_id = p_business_id
          AND si.sale_id = p_sale_id
          AND si.deleted_at IS NULL
          AND si.track_inventory_snapshot
        GROUP BY si.product_id, COALESCE(si.warehouse_id, v_header_warehouse_id)
        ORDER BY warehouse_id, si.product_id
    LOOP
        SELECT COALESCE(SUM(
            CASE sl.movement_direction
                WHEN 'IN' THEN sl.quantity
                WHEN 'OUT' THEN -sl.quantity
                ELSE 0
            END
        ), 0)::NUMERIC(14,3)
        INTO v_available_quantity
        FROM public.stock_ledger sl
        WHERE sl.business_id = p_business_id
          AND sl.product_id = v_stock_check.product_id
          AND sl.warehouse_id = v_stock_check.warehouse_id;

        IF v_available_quantity < v_stock_check.required_quantity THEN
            RAISE EXCEPTION
                'Insufficient stock for product % in warehouse %. Available: %, Required: %',
                v_stock_check.product_id,
                v_stock_check.warehouse_id,
                v_available_quantity,
                v_stock_check.required_quantity;
        END IF;
    END LOOP;

    FOR v_item IN
        SELECT si.id,
               si.product_id,
               si.quantity,
               si.unit_id,
               si.cost_price_snapshot,
               COALESCE(si.warehouse_id, v_header_warehouse_id) AS warehouse_id
        FROM public.sale_items si
        WHERE si.business_id = p_business_id
          AND si.sale_id = p_sale_id
          AND si.deleted_at IS NULL
          AND si.track_inventory_snapshot
        ORDER BY warehouse_id, si.product_id, si.id
    LOOP
        INSERT INTO public.stock_ledger (
            business_id, product_id, warehouse_id, movement_type,
            movement_direction, quantity, unit_id, unit_cost, total_cost,
            sale_item_id, movement_at, notes, created_by
        )
        VALUES (
            p_business_id, v_item.product_id, v_item.warehouse_id,
            'sale_out', 'OUT', v_item.quantity, v_item.unit_id,
            COALESCE(v_item.cost_price_snapshot, 0),
            ROUND(v_item.quantity * COALESCE(v_item.cost_price_snapshot, 0), 2),
            v_item.id, CURRENT_TIMESTAMP, 'Sale posting: ' || v_sale_number, p_user_id
        );
    END LOOP;

    UPDATE public.sales
    SET sale_status = 'posted',
        posted_at = CURRENT_TIMESTAMP,
        posted_by = p_user_id,
        updated_at = CURRENT_TIMESTAMP,
        updated_by = p_user_id
    WHERE business_id = p_business_id
      AND id = p_sale_id
      AND sale_status = 'draft';

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Sale posting status update failed';
    END IF;

    RETURN p_sale_id;
END;
$function$;

ALTER FUNCTION public.fn_post_sale(UUID, UUID, UUID)
    OWNER TO nokshighor_sale_poster;
REVOKE ALL ON FUNCTION public.fn_post_sale(UUID, UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_post_sale(UUID, UUID, UUID) TO nokshighor_app;

COMMIT;
