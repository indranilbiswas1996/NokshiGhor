BEGIN;

GRANT SELECT (id, business_id, input_tax_recoverable_snapshot)
ON public.purchases TO nokshighor_inventory_reader;
GRANT SELECT (
    id, business_id, purchase_item_id, movement_at, created_at, movement_type
)
ON public.stock_ledger TO nokshighor_inventory_reader;
DROP FUNCTION IF EXISTS public.fn_business_product_stock_transaction_input_tax_amounts(
    UUID, UUID, UUID
);

CREATE FUNCTION public.fn_business_product_stock_transaction_input_tax_amounts(
    p_actor_user_id UUID,
    p_business_id UUID,
    p_product_id UUID
)
RETURNS TABLE (
    transaction_id UUID,
    input_tax_recoverable_amount NUMERIC(14,2),
    input_tax_non_recoverable_amount NUMERIC(14,2)
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
    WITH transactions AS (
        SELECT tx.transaction_id, tx.movement_type
        FROM public.fn_business_product_stock_transactions(
            p_actor_user_id, p_business_id, p_product_id
        ) tx
    ),
    purchase_tax AS (
        SELECT
            tx.transaction_id,
            CASE
                WHEN pur.input_tax_recoverable_snapshot IS NULL
                    OR item.id IS NULL
                    OR item.tax_amount IS NULL
                    THEN NULL
                WHEN pur.input_tax_recoverable_snapshot
                    THEN COALESCE(item.tax_amount, 0)
                ELSE 0
            END::NUMERIC(14,2) AS recoverable_amount,
            CASE
                WHEN pur.input_tax_recoverable_snapshot IS NULL
                    OR item.id IS NULL
                    OR item.tax_amount IS NULL
                    THEN NULL
                WHEN pur.input_tax_recoverable_snapshot IS FALSE
                    THEN COALESCE(item.tax_amount, 0)
                ELSE 0
            END::NUMERIC(14,2) AS non_recoverable_amount
        FROM transactions tx
        JOIN public.stock_ledger ledger
          ON ledger.business_id = p_business_id
         AND ledger.id = tx.transaction_id
        LEFT JOIN public.purchase_items item
          ON item.business_id = ledger.business_id
         AND item.id = ledger.purchase_item_id
        LEFT JOIN public.purchases pur
          ON pur.business_id = item.business_id
         AND pur.id = item.purchase_id
        WHERE tx.movement_type = 'purchase_in'
    ),
    sale_allocations AS (
        SELECT
            allocation.outbound_ledger_id,
            allocation.quantity,
            item.quantity AS purchase_quantity,
            item.tax_amount,
            pur.input_tax_recoverable_snapshot,
            COALESCE(
                SUM(allocation.quantity) OVER (
                    PARTITION BY allocation.inbound_ledger_id
                    ORDER BY outbound.movement_at,
                             outbound.created_at,
                             outbound.id
                    ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
                ),
                0
            ) AS quantity_before_allocation
        FROM public.stock_ledger_fifo_allocations allocation
        JOIN transactions tx
          ON tx.transaction_id = allocation.outbound_ledger_id
         AND tx.movement_type = 'sale_out'
        JOIN public.stock_ledger outbound
          ON outbound.business_id = allocation.business_id
         AND outbound.id = allocation.outbound_ledger_id
        JOIN public.stock_ledger inbound
          ON inbound.business_id = allocation.business_id
         AND inbound.id = allocation.inbound_ledger_id
        LEFT JOIN public.purchase_items item
          ON item.business_id = inbound.business_id
         AND item.id = inbound.purchase_item_id
        LEFT JOIN public.purchases pur
          ON pur.business_id = item.business_id
         AND pur.id = item.purchase_id
        WHERE allocation.business_id = p_business_id
    ),
    sale_tax AS (
        SELECT
            allocation.outbound_ledger_id,
            CASE
                WHEN BOOL_AND(
                    allocation.input_tax_recoverable_snapshot IS NOT NULL
                    AND allocation.purchase_quantity > 0
                    AND allocation.tax_amount IS NOT NULL
                )
                THEN COALESCE(
                    SUM(
                        CASE
                            WHEN allocation.input_tax_recoverable_snapshot IS TRUE
                            THEN ROUND(
                                (
                                    allocation.quantity_before_allocation
                                    + allocation.quantity
                                ) * allocation.tax_amount
                                / allocation.purchase_quantity,
                                2
                            ) - ROUND(
                                allocation.quantity_before_allocation
                                * allocation.tax_amount
                                / allocation.purchase_quantity,
                                2
                            )
                            ELSE 0
                        END
                    ),
                    0
                )::NUMERIC(14,2)
                ELSE NULL::NUMERIC(14,2)
            END AS recoverable_amount,
            CASE
                WHEN BOOL_AND(
                    allocation.input_tax_recoverable_snapshot IS NOT NULL
                    AND allocation.purchase_quantity > 0
                    AND allocation.tax_amount IS NOT NULL
                )
                THEN COALESCE(
                    SUM(
                        CASE
                            WHEN allocation.input_tax_recoverable_snapshot IS FALSE
                            THEN ROUND(
                                (
                                    allocation.quantity_before_allocation
                                    + allocation.quantity
                                ) * allocation.tax_amount
                                / allocation.purchase_quantity,
                                2
                            ) - ROUND(
                                allocation.quantity_before_allocation
                                * allocation.tax_amount
                                / allocation.purchase_quantity,
                                2
                            )
                            ELSE 0
                        END
                    ),
                    0
                )::NUMERIC(14,2)
                ELSE NULL::NUMERIC(14,2)
            END AS non_recoverable_amount
        FROM sale_allocations allocation
        GROUP BY allocation.outbound_ledger_id
    )
    SELECT
        tx.transaction_id,
        CASE
            WHEN tx.movement_type = 'purchase_in'
                THEN purchase.recoverable_amount
            ELSE sale.recoverable_amount
        END,
        CASE
            WHEN tx.movement_type = 'purchase_in'
                THEN purchase.non_recoverable_amount
            ELSE sale.non_recoverable_amount
        END
    FROM transactions tx
    LEFT JOIN purchase_tax purchase
      ON purchase.transaction_id = tx.transaction_id
    LEFT JOIN sale_tax sale
      ON sale.outbound_ledger_id = tx.transaction_id;
$function$;

ALTER FUNCTION public.fn_business_product_stock_transaction_input_tax_amounts(UUID, UUID, UUID)
OWNER TO nokshighor_inventory_reader;
REVOKE ALL ON FUNCTION public.fn_business_product_stock_transaction_input_tax_amounts(UUID, UUID, UUID)
FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_business_product_stock_transaction_input_tax_amounts(UUID, UUID, UUID)
TO nokshighor_app;

COMMIT;
