SELECT
    b.business_name,
    br.branch_name,
    warehouse.warehouse_code,
    product.product_name,
    product.sku,
    product.selling_price,
    product.available_quantity
FROM public.businesses b
JOIN public.branches br
  ON br.business_id = b.id
 AND br.is_active = TRUE
LEFT JOIN LATERAL (
    SELECT w.id, w.warehouse_code
    FROM public.warehouses w
    WHERE w.business_id = b.id
      AND w.branch_id = br.id
      AND w.is_active = TRUE
      AND w.deleted_at IS NULL
    ORDER BY w.is_default DESC, w.warehouse_name
    LIMIT 1
) AS warehouse ON TRUE
LEFT JOIN LATERAL (
    SELECT
        p.product_name,
        p.sku,
        p.selling_price,
        SUM(CASE
            WHEN sl.movement_direction = 'IN' THEN sl.quantity
            WHEN sl.movement_direction = 'OUT' THEN -sl.quantity
            ELSE 0
        END) AS available_quantity
    FROM public.products p
    JOIN public.stock_ledger sl
      ON sl.business_id = p.business_id
     AND sl.product_id = p.id
     AND sl.warehouse_id = warehouse.id
    WHERE p.business_id = b.id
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
    LIMIT 1
) AS product ON TRUE
WHERE b.status = 'active'
  AND b.deleted_at IS NULL
ORDER BY b.business_name, br.branch_name;