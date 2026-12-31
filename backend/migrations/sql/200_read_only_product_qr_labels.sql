BEGIN;

GRANT SELECT (manufacturer_qr)
ON public.products TO nokshighor_inventory_reader;
GRANT SELECT (
    id, movement_at, created_at, purchase_item_id
)
ON public.stock_ledger TO nokshighor_inventory_reader;
GRANT SELECT (id, business_id, purchase_id)
ON public.purchase_items TO nokshighor_inventory_reader;
GRANT SELECT (id, business_id, input_tax_recoverable_snapshot)
ON public.purchases TO nokshighor_inventory_reader;

CREATE OR REPLACE FUNCTION public.fn_product_qr_page_access(
    p_actor_user_id UUID,
    p_business_id UUID
)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
    SELECT p_actor_user_id IS NOT NULL
       AND p_business_id IS NOT NULL
       AND EXISTS (
            SELECT 1
            FROM public.businesses b
            WHERE b.id = p_business_id
              AND b.status = 'active'
              AND b.deleted_at IS NULL
       )
       AND (
            public.fn_is_super_admin(p_actor_user_id)
            OR EXISTS (
                SELECT 1
                FROM public.business_users bu
                JOIN public.roles r ON r.id = bu.role_id
                WHERE bu.user_id = p_actor_user_id
                  AND bu.business_id = p_business_id
                  AND bu.status = 'active'
                  AND LOWER(BTRIM(r.role_name)) IN ('owner', 'branch admin')
            )
       );
$function$;

ALTER FUNCTION public.fn_product_qr_page_access(UUID, UUID)
OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_product_qr_page_access(UUID, UUID)
FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_product_qr_page_access(UUID, UUID)
TO nokshighor_inventory_reader;

CREATE OR REPLACE FUNCTION public.fn_business_product_qr_labels(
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
    v_is_global_reader BOOLEAN;
    v_accessible_branch_ids UUID[] := ARRAY[]::UUID[];
    v_result JSONB;
BEGIN
    IF NOT public.fn_product_qr_page_access(
        p_actor_user_id, p_business_id
    ) THEN
        RAISE EXCEPTION 'Product QR label access is not allowed'
            USING ERRCODE = '42501';
    END IF;

    v_is_global_reader := public.fn_is_super_admin(p_actor_user_id)
        OR EXISTS (
            SELECT 1
            FROM public.business_users bu
            JOIN public.roles r ON r.id = bu.role_id
            WHERE bu.user_id = p_actor_user_id
              AND bu.business_id = p_business_id
              AND bu.status = 'active'
              AND LOWER(BTRIM(r.role_name)) = 'owner'
        );

    IF NOT v_is_global_reader THEN
        SELECT COALESCE(array_agg(accessible.id), ARRAY[]::UUID[])
        INTO v_accessible_branch_ids
        FROM public.fn_accessible_branch_list(
            p_business_id, p_actor_user_id
        ) accessible;
    END IF;

    IF p_branch_id IS NOT NULL AND NOT EXISTS (
        SELECT 1
        FROM public.branches br
        WHERE br.id = p_branch_id
          AND br.business_id = p_business_id
          AND br.is_active
    ) THEN
        RAISE EXCEPTION 'Active branch not found'
            USING ERRCODE = 'P0001';
    END IF;

    IF p_branch_id IS NOT NULL AND NOT v_is_global_reader THEN
        PERFORM public.fn_validate_branch_context(
            p_business_id, p_actor_user_id, p_branch_id, NULL
        );
    END IF;

    WITH accessible_branches AS (
        SELECT br.id, br.branch_name
        FROM public.branches br
        WHERE br.business_id = p_business_id
          AND br.is_active
          AND (p_branch_id IS NULL OR br.id = p_branch_id)
          AND (
              v_is_global_reader
              OR br.id = ANY(v_accessible_branch_ids)
          )
    ),
    product_branches AS (
        SELECT
            p.id AS product_id,
            br.id AS branch_id,
            br.branch_name,
            p.product_name,
            p.sku,
            p.barcode,
            p.manufacturer_qr,
            p.min_stock_level
        FROM accessible_branches br
        JOIN public.products p
          ON p.business_id = p_business_id
         AND p.track_inventory
         AND p.deleted_at IS NULL
         AND (
             NULLIF(BTRIM(p.sku), '') IS NOT NULL
             OR NULLIF(BTRIM(p.barcode), '') IS NOT NULL
             OR NULLIF(BTRIM(p.manufacturer_qr), '') IS NOT NULL
         )
        WHERE EXISTS (
            SELECT 1
            FROM public.warehouses w
            WHERE w.business_id = p_business_id
              AND w.branch_id = br.id
              AND w.is_active
              AND w.deleted_at IS NULL
        )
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
    inbound_layers AS (
        SELECT
            sl.id,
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
        JOIN public.warehouses w
          ON w.business_id = sl.business_id
         AND w.id = sl.warehouse_id
        JOIN accessible_branches br ON br.id = w.branch_id
        WHERE sl.business_id = p_business_id
          AND sl.movement_direction = 'OUT'
          AND w.is_active
          AND w.deleted_at IS NULL
        GROUP BY sl.business_id, sl.product_id, sl.warehouse_id
    ),
    remaining_layers AS (
        SELECT
            layer.product_id,
            layer.branch_id,
            layer.purchase_item_id,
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
    tax_balances AS (
        SELECT
            layer.product_id,
            layer.branch_id,
            COALESCE(SUM(layer.available_quantity) FILTER (
                WHERE pur.input_tax_recoverable_snapshot IS TRUE
            ), 0)::NUMERIC(14,3) AS input_tax_recoverable_quantity,
            COALESCE(SUM(layer.available_quantity) FILTER (
                WHERE pur.input_tax_recoverable_snapshot IS FALSE
            ), 0)::NUMERIC(14,3) AS input_tax_non_recoverable_quantity
        FROM remaining_layers layer
        LEFT JOIN public.purchase_items pi
          ON pi.id = layer.purchase_item_id
         AND pi.business_id = p_business_id
        LEFT JOIN public.purchases pur
          ON pur.id = pi.purchase_id
         AND pur.business_id = p_business_id
        WHERE layer.available_quantity > 0
        GROUP BY layer.product_id, layer.branch_id
    ),
    inventory_rows AS (
        SELECT
            pb.product_id,
            pb.branch_id,
            pb.branch_name,
            pb.product_name,
            pb.sku,
            pb.barcode,
            pb.manufacturer_qr,
            CASE
                WHEN COALESCE(balance.available_quantity, 0) <= 0
                    THEN 'out_of_stock'
                WHEN COALESCE(balance.available_quantity, 0) <= pb.min_stock_level
                    THEN 'low_stock'
                ELSE 'in_stock'
            END AS stock_status,
            COALESCE(tax.input_tax_recoverable_quantity, 0)
                AS input_tax_recoverable_quantity,
            COALESCE(tax.input_tax_non_recoverable_quantity, 0)
                AS input_tax_non_recoverable_quantity,
            COALESCE((
                SELECT jsonb_agg(warehouse_names.warehouse_name
                    ORDER BY warehouse_names.warehouse_name)
                FROM (
                    SELECT DISTINCT w.warehouse_name
                    FROM public.warehouses w
                    WHERE w.business_id = p_business_id
                      AND w.branch_id = pb.branch_id
                      AND w.is_active
                      AND w.deleted_at IS NULL
                ) warehouse_names
            ), '[]'::JSONB) AS warehouse_names
        FROM product_branches pb
        LEFT JOIN branch_balances balance
          ON balance.branch_id = pb.branch_id
         AND balance.product_id = pb.product_id
        LEFT JOIN tax_balances tax
          ON tax.branch_id = pb.branch_id
         AND tax.product_id = pb.product_id
    )
    SELECT jsonb_build_object(
        'branches',
        COALESCE((
            SELECT jsonb_agg(
                jsonb_build_object('id', br.id, 'branch_name', br.branch_name)
                ORDER BY LOWER(br.branch_name)
            )
            FROM public.branches br
            WHERE br.business_id = p_business_id
              AND br.is_active
              AND (
                  v_is_global_reader
                  OR br.id = ANY(v_accessible_branch_ids)
              )
        ), '[]'::JSONB),
        'items',
        COALESCE((
            SELECT jsonb_agg(
                jsonb_build_object(
                    'product_id', row.product_id,
                    'branch_id', row.branch_id,
                    'branch_name', row.branch_name,
                    'product_name', row.product_name,
                    'sku', row.sku,
                    'barcode', row.barcode,
                    'manufacturer_qr', row.manufacturer_qr,
                    'stock_status', row.stock_status,
                    'input_tax_recoverable_quantity',
                        row.input_tax_recoverable_quantity,
                    'input_tax_non_recoverable_quantity',
                        row.input_tax_non_recoverable_quantity,
                    'warehouse_names', row.warehouse_names
                )
                ORDER BY LOWER(row.product_name), LOWER(row.branch_name)
            )
            FROM inventory_rows row
        ), '[]'::JSONB)
    )
    INTO v_result;

    RETURN v_result;
END;
$function$;

ALTER FUNCTION public.fn_business_product_qr_labels(UUID, UUID, UUID)
OWNER TO nokshighor_inventory_reader;
REVOKE ALL ON FUNCTION public.fn_business_product_qr_labels(UUID, UUID, UUID)
FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_business_product_qr_labels(UUID, UUID, UUID)
TO nokshighor_app;

COMMIT;
