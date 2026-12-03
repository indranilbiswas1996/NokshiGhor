DO $$
DECLARE
    v_actor UUID := '362838ee-36af-4297-8d9e-cc978cb7cb63';
    v_branch RECORD;
    v_product RECORD;
    v_cash_method UUID;
    v_sale_id UUID;
    v_details JSONB;
BEGIN
    FOR v_branch IN
        SELECT
            b.id AS business_id,
            b.business_name,
            br.id AS branch_id,
            br.branch_name,
            warehouse.id AS warehouse_id
        FROM public.businesses b
        JOIN public.branches br
          ON br.business_id = b.id
         AND br.is_active = TRUE
        LEFT JOIN LATERAL (
            SELECT w.id
            FROM public.warehouses w
            WHERE w.business_id = b.id
              AND w.branch_id = br.id
              AND w.is_active = TRUE
              AND w.deleted_at IS NULL
            ORDER BY w.is_default DESC, w.warehouse_name
            LIMIT 1
        ) AS warehouse ON TRUE
        WHERE b.status = 'active'
          AND b.deleted_at IS NULL
        ORDER BY b.business_name, br.branch_name
    LOOP
        IF v_branch.warehouse_id IS NULL THEN
            RAISE NOTICE 'Skipped %, %: no active branch warehouse',
                v_branch.business_name, v_branch.branch_name;
            CONTINUE;
        END IF;

        SELECT p.id, p.product_name, p.sku, p.selling_price
        INTO v_product
        FROM public.products p
        JOIN public.stock_ledger sl
          ON sl.business_id = p.business_id
         AND sl.product_id = p.id
         AND sl.warehouse_id = v_branch.warehouse_id
        WHERE p.business_id = v_branch.business_id
          AND p.is_active = TRUE
          AND p.track_inventory = TRUE
          AND p.selling_price > 0
          AND p.deleted_at IS NULL
        GROUP BY p.id
        HAVING SUM(CASE
            WHEN sl.movement_direction = 'IN' THEN sl.quantity
            WHEN sl.movement_direction = 'OUT' THEN -sl.quantity
            ELSE 0
        END) >= 1
        ORDER BY p.selling_price, p.product_name
        LIMIT 1;

        IF NOT FOUND THEN
            RAISE NOTICE 'Skipped %, %: no in-stock product',
                v_branch.business_name, v_branch.branch_name;
            CONTINUE;
        END IF;

        SELECT (method->>'id')::UUID
        INTO v_cash_method
        FROM jsonb_array_elements(
            public.fn_get_sales_payment_methods(v_actor, v_branch.business_id)
        ) AS method
        WHERE method->>'method_code' = 'cash'
        LIMIT 1;

        IF v_cash_method IS NULL THEN
            RAISE EXCEPTION 'Cash payment method is unavailable for %',
                v_branch.business_name;
        END IF;

        v_sale_id := public.fn_create_sales_draft(
            v_branch.business_id,
            v_actor,
            NULL,
            v_branch.warehouse_id,
            CURRENT_DATE,
            NULL,
            0,
            0,
            0,
            'POS walk-in sale',
            jsonb_build_array(jsonb_build_object(
                'product_id', v_product.id,
                'quantity', '1',
                'unit_price', NULL,
                'discount_amount', '0'
            ))
        );

        PERFORM public.fn_apply_sale_tax_snapshots(
            v_actor, v_branch.business_id, v_sale_id
        );
        PERFORM public.fn_validate_branch_context(
            v_branch.business_id, v_actor,
            v_branch.branch_id, v_branch.warehouse_id
        );
        PERFORM public.fn_validate_sale_branch(
            v_branch.business_id, v_actor,
            v_branch.branch_id, v_sale_id
        );
        PERFORM public.fn_post_sale(
            v_branch.business_id, v_actor, v_sale_id
        );
        PERFORM public.fn_record_sale_payment(
            v_branch.business_id, v_actor, v_sale_id,
            v_cash_method, NULL, NULL
        );

        v_details := public.fn_get_sale_details(
            v_actor, v_branch.business_id, v_sale_id
        );
        RAISE NOTICE 'Posted %, %, invoice %, product % (%), total %, paid in Cash',
            v_branch.business_name,
            v_branch.branch_name,
            v_details->>'sale_number',
            v_product.product_name,
            v_product.sku,
            v_details->>'total_amount';
    END LOOP;
END
$$;