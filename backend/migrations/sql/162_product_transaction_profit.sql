BEGIN;

GRANT SELECT (sale_item_id)
ON public.stock_ledger TO nokshighor_inventory_reader;
GRANT SELECT (
    id, business_id, sale_id, discount_amount, tax_amount, line_total, deleted_at
)
ON public.sale_items TO nokshighor_inventory_reader;
GRANT SELECT (id, business_id, discount_amount)
ON public.sales TO nokshighor_inventory_reader;
GRANT SELECT (business_id, user_id, status, role_id)
ON public.business_users TO nokshighor_inventory_reader;
GRANT SELECT (id, role_name)
ON public.roles TO nokshighor_inventory_reader;

CREATE FUNCTION public.fn_business_product_stock_transactions_with_profit(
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
    sources JSONB,
    profit NUMERIC(14,2)
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_can_view_profit BOOLEAN;
BEGIN
    v_can_view_profit := public.fn_is_super_admin(p_actor_user_id) OR EXISTS (
        SELECT 1
        FROM public.business_users AS bu
        JOIN public.roles AS r ON r.id = bu.role_id
        WHERE bu.user_id = p_actor_user_id
          AND bu.business_id = p_business_id
          AND bu.status = 'active'
          AND LOWER(BTRIM(r.role_name)) = 'owner'
    );

    RETURN QUERY
    WITH transactions AS (
        SELECT *
        FROM public.fn_business_product_stock_transactions(
            p_actor_user_id, p_business_id, p_product_id
        )
    ),
    transaction_sale_items AS (
        SELECT
            tx.transaction_id,
            ledger.sale_item_id
        FROM transactions AS tx
        JOIN public.stock_ledger AS ledger
          ON ledger.id = tx.transaction_id
         AND ledger.business_id = p_business_id
        WHERE tx.movement_type = 'sale_out'
          AND ledger.sale_item_id IS NOT NULL
    ),
    sale_ids AS (
        SELECT DISTINCT item.sale_id
        FROM transaction_sale_items AS transaction_item
        JOIN public.sale_items AS item
          ON item.business_id = p_business_id
         AND item.id = transaction_item.sale_item_id
         AND item.deleted_at IS NULL
    ),
    sale_totals AS (
        SELECT
            sale.id AS sale_id,
            sale.discount_amount,
            SUM(item.discount_amount) AS item_discount_total,
            SUM(item.line_total - item.tax_amount) AS net_revenue_total
        FROM public.sales AS sale
        JOIN public.sale_items AS item
          ON item.business_id = sale.business_id
         AND item.sale_id = sale.id
         AND item.deleted_at IS NULL
        WHERE sale.business_id = p_business_id
          AND sale.id IN (SELECT sale_id FROM sale_ids)
        GROUP BY sale.id, sale.discount_amount
    ),
    sale_profits AS (
        SELECT
            transaction_item.transaction_id,
            ROUND(
                item.line_total - item.tax_amount
                - CASE
                    WHEN totals.net_revenue_total > 0 THEN
                        GREATEST(
                            totals.discount_amount - totals.item_discount_total,
                            0
                        ) * (item.line_total - item.tax_amount)
                            / totals.net_revenue_total
                    ELSE 0
                  END
                - tx.total_cost,
                2
            )::NUMERIC(14,2) AS profit
        FROM transaction_sale_items AS transaction_item
        JOIN transactions AS tx
          ON tx.transaction_id = transaction_item.transaction_id
        JOIN public.sale_items AS item
          ON item.business_id = p_business_id
         AND item.id = transaction_item.sale_item_id
         AND item.deleted_at IS NULL
        JOIN sale_totals AS totals ON totals.sale_id = item.sale_id
    )
    SELECT
        tx.transaction_id,
        tx.movement_type,
        tx.movement_at,
        tx.branch_id,
        tx.branch_name,
        tx.quantity,
        tx.unit_decimal_places,
        tx.unit_symbol,
        tx.unit_cost,
        tx.total_cost,
        tx.available_quantity,
        tx.sources,
        CASE
            WHEN v_can_view_profit THEN sale_profit.profit
            ELSE NULL
        END
    FROM transactions AS tx
    LEFT JOIN sale_profits AS sale_profit
      ON sale_profit.transaction_id = tx.transaction_id
    ORDER BY tx.movement_at DESC, tx.transaction_id DESC;
END;
$function$;

ALTER FUNCTION public.fn_business_product_stock_transactions_with_profit(UUID, UUID, UUID)
    OWNER TO nokshighor_inventory_reader;
REVOKE ALL ON FUNCTION public.fn_business_product_stock_transactions_with_profit(UUID, UUID, UUID)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_business_product_stock_transactions_with_profit(UUID, UUID, UUID)
    TO nokshighor_app;

COMMIT;
