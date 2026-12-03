BEGIN;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_roles WHERE rolname = 'nokshighor_dashboard_reader'
    ) THEN
        CREATE ROLE nokshighor_dashboard_reader
            NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
            NOREPLICATION NOBYPASSRLS NOINHERIT;
    END IF;
END
$$;

GRANT USAGE, CREATE ON SCHEMA public TO nokshighor_dashboard_reader;

GRANT SELECT (id, status, deleted_at)
    ON public.businesses TO nokshighor_dashboard_reader;
GRANT SELECT (business_id, user_id, status)
    ON public.business_users TO nokshighor_dashboard_reader;
GRANT SELECT (id, business_id, branch_id, is_active, deleted_at)
    ON public.warehouses TO nokshighor_dashboard_reader;
GRANT SELECT (id, business_id, is_active)
    ON public.branches TO nokshighor_dashboard_reader;
GRANT SELECT (
    id, business_id, warehouse_id, sale_date, sale_status, total_amount,
    payment_status, customer_name_snapshot, sale_number, posted_at,
    created_at, deleted_at
)
    ON public.sales TO nokshighor_dashboard_reader;
GRANT SELECT (
    business_id, sale_id, quantity, line_total, tax_amount,
    cost_price_snapshot, deleted_at
)
    ON public.sale_items TO nokshighor_dashboard_reader;
GRANT SELECT (
    business_id, id, sale_id, return_date, return_status, total_amount,
    posted_at, created_at, deleted_at
)
    ON public.sales_returns TO nokshighor_dashboard_reader;
GRANT SELECT (
    business_id, sales_return_id, quantity, line_total, tax_amount,
    cost_price_snapshot, deleted_at
)
    ON public.sales_return_items TO nokshighor_dashboard_reader;
GRANT SELECT (
    id, business_id, warehouse_id, purchase_date, purchase_status,
    total_amount, payment_status, supplier_name_snapshot, purchase_number,
    posted_at, created_at, deleted_at
)
    ON public.purchases TO nokshighor_dashboard_reader;
GRANT SELECT (
    business_id, purchase_id, quantity, unit_cost, line_total, tax_amount,
    deleted_at
)
    ON public.purchase_items TO nokshighor_dashboard_reader;
GRANT SELECT (
    business_id, id, purchase_id, return_date, return_status, total_amount,
    posted_at, created_at, deleted_at
)
    ON public.purchase_returns TO nokshighor_dashboard_reader;
GRANT SELECT (
    business_id, purchase_return_id, quantity, unit_cost, line_total,
    tax_amount, deleted_at
)
    ON public.purchase_return_items TO nokshighor_dashboard_reader;
GRANT SELECT (
    id, business_id, is_active, deleted_at, track_inventory,
    purchase_price, min_stock_level
)
    ON public.products TO nokshighor_dashboard_reader;
GRANT SELECT (
    business_id, product_id, warehouse_id, quantity, movement_direction
)
    ON public.stock_ledger TO nokshighor_dashboard_reader;

GRANT EXECUTE ON FUNCTION public.fn_is_super_admin(UUID)
    TO nokshighor_dashboard_reader;
GRANT EXECUTE ON FUNCTION public.fn_validate_branch_context(UUID, UUID, UUID, UUID)
    TO nokshighor_dashboard_reader;

CREATE OR REPLACE FUNCTION public.fn_get_dashboard_summary(
    p_user_id UUID,
    p_business_id UUID,
    p_from_date DATE,
    p_to_date DATE,
    p_branch_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_previous_from DATE;
    v_previous_to DATE;
    v_sales_total NUMERIC(14, 2);
    v_previous_sales_total NUMERIC(14, 2);
    v_purchases_total NUMERIC(14, 2);
    v_previous_purchases_total NUMERIC(14, 2);
    v_gross_profit NUMERIC(14, 2);
    v_previous_gross_profit NUMERIC(14, 2);
    v_stock_value NUMERIC(14, 2);
    v_product_count BIGINT;
    v_in_stock_count BIGINT;
    v_low_stock_count BIGINT;
    v_out_of_stock_count BIGINT;
    v_sales_series JSONB;
    v_recent_transactions JSONB;
    v_bucket_unit TEXT;
    v_bucket_step INTERVAL;
    v_first_bucket DATE;
    v_last_bucket DATE;
BEGIN
    IF p_user_id IS NULL
       OR p_business_id IS NULL
       OR p_from_date IS NULL
       OR p_to_date IS NULL
       OR p_from_date > p_to_date THEN
        RAISE EXCEPTION 'Valid dashboard date range and business are required'
            USING ERRCODE = '22023';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.businesses b
        WHERE b.id = p_business_id
          AND b.status = 'active'
          AND b.deleted_at IS NULL
    ) THEN
        RAISE EXCEPTION 'Active business is required'
            USING ERRCODE = '42501';
    END IF;

    IF NOT public.fn_is_super_admin(p_user_id)
       AND NOT EXISTS (
            SELECT 1
            FROM public.business_users bu
            WHERE bu.user_id = p_user_id
              AND bu.business_id = p_business_id
              AND bu.status = 'active'
       ) THEN
        RAISE EXCEPTION 'Active business membership required'
            USING ERRCODE = '42501';
    END IF;

    IF p_branch_id IS NOT NULL AND NOT public.fn_is_super_admin(p_user_id) THEN
        PERFORM public.fn_validate_branch_context(
            p_business_id, p_user_id, p_branch_id, NULL
        );
    ELSIF p_branch_id IS NOT NULL AND NOT EXISTS (
        SELECT 1
        FROM public.branches br
        WHERE br.id = p_branch_id
          AND br.business_id = p_business_id
          AND br.is_active
    ) THEN
        RAISE EXCEPTION 'Active branch not found'
            USING ERRCODE = '42501';
    END IF;

    v_previous_to := p_from_date - 1;
    v_previous_from := v_previous_to - (p_to_date - p_from_date);

    WITH periods AS (
        SELECT 'current'::TEXT AS period_key, p_from_date AS starts_on, p_to_date AS ends_on
        UNION ALL
        SELECT 'previous'::TEXT, v_previous_from, v_previous_to
    ),
    sales_amounts AS (
        SELECT pr.period_key, COALESCE(SUM(s.total_amount), 0) AS amount
        FROM periods pr
        LEFT JOIN public.sales s
          ON s.business_id = p_business_id
         AND s.sale_date BETWEEN pr.starts_on AND pr.ends_on
         AND s.sale_status IN ('posted', 'partially_returned', 'returned')
         AND s.posted_at IS NOT NULL
         AND s.deleted_at IS NULL
         AND (
             p_branch_id IS NULL
             OR EXISTS (
                 SELECT 1
                 FROM public.warehouses w
                 WHERE w.id = s.warehouse_id
                   AND w.business_id = s.business_id
                   AND w.branch_id = p_branch_id
             )
         )
        GROUP BY pr.period_key
    ),
    sales_return_amounts AS (
        SELECT pr.period_key, COALESCE(SUM(sr.total_amount), 0) AS amount
        FROM periods pr
        LEFT JOIN public.sales_returns sr
          ON sr.business_id = p_business_id
         AND sr.return_date BETWEEN pr.starts_on AND pr.ends_on
         AND sr.return_status = 'posted'
         AND sr.posted_at IS NOT NULL
         AND sr.deleted_at IS NULL
         AND EXISTS (
             SELECT 1
             FROM public.sales s
             WHERE s.business_id = sr.business_id
               AND s.id = sr.sale_id
               AND (
                   p_branch_id IS NULL
                   OR EXISTS (
                       SELECT 1
                       FROM public.warehouses w
                       WHERE w.id = s.warehouse_id
                         AND w.business_id = s.business_id
                         AND w.branch_id = p_branch_id
                   )
               )
         )
        GROUP BY pr.period_key
    ),
    purchase_amounts AS (
        SELECT pr.period_key, COALESCE(SUM(p.total_amount), 0) AS amount
        FROM periods pr
        LEFT JOIN public.purchases p
          ON p.business_id = p_business_id
         AND p.purchase_date BETWEEN pr.starts_on AND pr.ends_on
         AND p.purchase_status IN ('posted', 'partially_returned', 'returned')
         AND p.posted_at IS NOT NULL
         AND p.deleted_at IS NULL
         AND (
             p_branch_id IS NULL
             OR EXISTS (
                 SELECT 1
                 FROM public.warehouses w
                 WHERE w.id = p.warehouse_id
                   AND w.business_id = p.business_id
                   AND w.branch_id = p_branch_id
             )
         )
        GROUP BY pr.period_key
    ),
    purchase_return_amounts AS (
        SELECT pr.period_key, COALESCE(SUM(r.total_amount), 0) AS amount
        FROM periods pr
        LEFT JOIN public.purchase_returns r
          ON r.business_id = p_business_id
         AND r.return_date BETWEEN pr.starts_on AND pr.ends_on
         AND r.return_status = 'posted'
         AND r.posted_at IS NOT NULL
         AND r.deleted_at IS NULL
         AND EXISTS (
             SELECT 1
             FROM public.purchases p
             WHERE p.business_id = r.business_id
               AND p.id = r.purchase_id
               AND (
                   p_branch_id IS NULL
                   OR EXISTS (
                       SELECT 1
                       FROM public.warehouses w
                       WHERE w.id = p.warehouse_id
                         AND w.business_id = p.business_id
                         AND w.branch_id = p_branch_id
                   )
               )
         )
        GROUP BY pr.period_key
    ),
    profit_amounts AS (
        SELECT pr.period_key,
               COALESCE(SUM(si.line_total - si.tax_amount - (si.quantity * si.cost_price_snapshot)), 0) AS amount
        FROM periods pr
        LEFT JOIN public.sales s
          ON s.business_id = p_business_id
         AND s.sale_date BETWEEN pr.starts_on AND pr.ends_on
         AND s.sale_status IN ('posted', 'partially_returned', 'returned')
         AND s.posted_at IS NOT NULL
         AND s.deleted_at IS NULL
         AND (
             p_branch_id IS NULL
             OR EXISTS (
                 SELECT 1
                 FROM public.warehouses w
                 WHERE w.id = s.warehouse_id
                   AND w.business_id = s.business_id
                   AND w.branch_id = p_branch_id
             )
         )
        LEFT JOIN public.sale_items si
          ON si.business_id = s.business_id
         AND si.sale_id = s.id
         AND si.deleted_at IS NULL
        GROUP BY pr.period_key
    ),
    profit_return_amounts AS (
        SELECT pr.period_key,
               COALESCE(SUM(ri.line_total - ri.tax_amount - (ri.quantity * ri.cost_price_snapshot)), 0) AS amount
        FROM periods pr
        LEFT JOIN public.sales_returns r
          ON r.business_id = p_business_id
         AND r.return_date BETWEEN pr.starts_on AND pr.ends_on
         AND r.return_status = 'posted'
         AND r.posted_at IS NOT NULL
         AND r.deleted_at IS NULL
         AND EXISTS (
             SELECT 1
             FROM public.sales s
             WHERE s.business_id = r.business_id
               AND s.id = r.sale_id
               AND (
                   p_branch_id IS NULL
                   OR EXISTS (
                       SELECT 1
                       FROM public.warehouses w
                       WHERE w.id = s.warehouse_id
                         AND w.business_id = s.business_id
                         AND w.branch_id = p_branch_id
                   )
               )
         )
        LEFT JOIN public.sales_return_items ri
          ON ri.business_id = r.business_id
         AND ri.sales_return_id = r.id
         AND ri.deleted_at IS NULL
        GROUP BY pr.period_key
    ),
    period_values AS (
        SELECT pr.period_key,
               COALESCE(sa.amount, 0) - COALESCE(sra.amount, 0) AS sales_total,
               COALESCE(pa.amount, 0) - COALESCE(pra.amount, 0) AS purchases_total,
               COALESCE(profit.amount, 0) - COALESCE(profit_returns.amount, 0) AS gross_profit
        FROM periods pr
        LEFT JOIN sales_amounts sa USING (period_key)
        LEFT JOIN sales_return_amounts sra USING (period_key)
        LEFT JOIN purchase_amounts pa USING (period_key)
        LEFT JOIN purchase_return_amounts pra USING (period_key)
        LEFT JOIN profit_amounts profit USING (period_key)
        LEFT JOIN profit_return_amounts profit_returns USING (period_key)
    )
    SELECT
        COALESCE(MAX(sales_total) FILTER (WHERE period_key = 'current'), 0),
        COALESCE(MAX(sales_total) FILTER (WHERE period_key = 'previous'), 0),
        COALESCE(MAX(purchases_total) FILTER (WHERE period_key = 'current'), 0),
        COALESCE(MAX(purchases_total) FILTER (WHERE period_key = 'previous'), 0),
        COALESCE(MAX(gross_profit) FILTER (WHERE period_key = 'current'), 0),
        COALESCE(MAX(gross_profit) FILTER (WHERE period_key = 'previous'), 0)
    INTO
        v_sales_total,
        v_previous_sales_total,
        v_purchases_total,
        v_previous_purchases_total,
        v_gross_profit,
        v_previous_gross_profit
    FROM period_values;

    WITH product_stock AS (
        SELECT
            p.id,
            p.purchase_price,
            p.min_stock_level,
            COALESCE(SUM(
                CASE sl.movement_direction
                    WHEN 'IN' THEN sl.quantity
                    ELSE -sl.quantity
                END
            ), 0) AS on_hand
        FROM public.products p
        LEFT JOIN public.stock_ledger sl
          ON sl.business_id = p.business_id
         AND sl.product_id = p.id
         AND EXISTS (
             SELECT 1
             FROM public.warehouses w
             WHERE w.id = sl.warehouse_id
               AND w.business_id = sl.business_id
               AND w.is_active
               AND w.deleted_at IS NULL
               AND (p_branch_id IS NULL OR w.branch_id = p_branch_id)
         )
        WHERE p.business_id = p_business_id
          AND p.is_active
          AND p.deleted_at IS NULL
          AND p.track_inventory
        GROUP BY p.id, p.purchase_price, p.min_stock_level
    )
    SELECT
        COALESCE(SUM(GREATEST(on_hand, 0) * purchase_price), 0),
        COUNT(*),
        COUNT(*) FILTER (WHERE on_hand > COALESCE(min_stock_level, 0)),
        COUNT(*) FILTER (WHERE on_hand > 0 AND on_hand <= COALESCE(min_stock_level, 0)),
        COUNT(*) FILTER (WHERE on_hand <= 0)
    INTO
        v_stock_value,
        v_product_count,
        v_in_stock_count,
        v_low_stock_count,
        v_out_of_stock_count
    FROM product_stock;

    IF p_to_date - p_from_date <= 31 THEN
        v_bucket_unit := 'day';
        v_bucket_step := INTERVAL '1 day';
    ELSE
        v_bucket_unit := 'month';
        v_bucket_step := INTERVAL '1 month';
    END IF;

    v_first_bucket := date_trunc(v_bucket_unit, p_from_date::TIMESTAMP)::DATE;
    v_last_bucket := date_trunc(v_bucket_unit, p_to_date::TIMESTAMP)::DATE;

    WITH buckets AS (
        SELECT generate_series(
            v_first_bucket::TIMESTAMP,
            v_last_bucket::TIMESTAMP,
            v_bucket_step
        )::DATE AS bucket_start
    ),
    sales_by_bucket AS (
        SELECT date_trunc(v_bucket_unit, s.sale_date::TIMESTAMP)::DATE AS bucket_start,
               SUM(s.total_amount) AS amount
        FROM public.sales s
        WHERE s.business_id = p_business_id
          AND s.sale_date BETWEEN p_from_date AND p_to_date
          AND s.sale_status IN ('posted', 'partially_returned', 'returned')
          AND s.posted_at IS NOT NULL
          AND s.deleted_at IS NULL
          AND (
              p_branch_id IS NULL
              OR EXISTS (
                  SELECT 1
                  FROM public.warehouses w
                  WHERE w.id = s.warehouse_id
                    AND w.business_id = s.business_id
                    AND w.branch_id = p_branch_id
              )
          )
        GROUP BY 1
    ),
    returns_by_bucket AS (
        SELECT date_trunc(v_bucket_unit, r.return_date::TIMESTAMP)::DATE AS bucket_start,
               SUM(r.total_amount) AS amount
        FROM public.sales_returns r
        WHERE r.business_id = p_business_id
          AND r.return_date BETWEEN p_from_date AND p_to_date
          AND r.return_status = 'posted'
          AND r.posted_at IS NOT NULL
          AND r.deleted_at IS NULL
          AND EXISTS (
              SELECT 1
              FROM public.sales s
              WHERE s.business_id = r.business_id
                AND s.id = r.sale_id
                AND (
                    p_branch_id IS NULL
                    OR EXISTS (
                        SELECT 1
                        FROM public.warehouses w
                        WHERE w.id = s.warehouse_id
                          AND w.business_id = s.business_id
                          AND w.branch_id = p_branch_id
                    )
                )
          )
        GROUP BY 1
    )
    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'label',
                CASE
                    WHEN v_bucket_unit = 'day' THEN to_char(b.bucket_start, 'DD Mon')
                    ELSE to_char(b.bucket_start, 'Mon YYYY')
                END,
                'amount', COALESCE(s.amount, 0) - COALESCE(r.amount, 0)
            )
            ORDER BY b.bucket_start
        ),
        '[]'::JSONB
    )
    INTO v_sales_series
    FROM buckets b
    LEFT JOIN sales_by_bucket s USING (bucket_start)
    LEFT JOIN returns_by_bucket r USING (bucket_start);

    WITH transactions AS (
        SELECT
            s.id,
            s.sale_number AS transaction_number,
            s.customer_name_snapshot AS counterparty_name,
            s.sale_date AS transaction_date,
            s.total_amount AS amount,
            CASE s.payment_status
                WHEN 'paid' THEN 'Paid'
                WHEN 'partially_paid' THEN 'Partial'
                ELSE 'Pending'
            END AS payment_label,
            'sale'::TEXT AS transaction_type,
            s.created_at
        FROM public.sales s
        WHERE s.business_id = p_business_id
          AND s.sale_date BETWEEN p_from_date AND p_to_date
          AND s.sale_status IN ('posted', 'partially_returned', 'returned')
          AND s.posted_at IS NOT NULL
          AND s.deleted_at IS NULL
          AND (
              p_branch_id IS NULL
              OR EXISTS (
                  SELECT 1
                  FROM public.warehouses w
                  WHERE w.id = s.warehouse_id
                    AND w.business_id = s.business_id
                    AND w.branch_id = p_branch_id
              )
          )
        UNION ALL
        SELECT
            p.id,
            p.purchase_number,
            p.supplier_name_snapshot,
            p.purchase_date,
            p.total_amount,
            CASE p.payment_status
                WHEN 'paid' THEN 'Paid'
                WHEN 'partially_paid' THEN 'Partial'
                ELSE 'Pending'
            END,
            'purchase'::TEXT,
            p.created_at
        FROM public.purchases p
        WHERE p.business_id = p_business_id
          AND p.purchase_date BETWEEN p_from_date AND p_to_date
          AND p.purchase_status IN ('posted', 'partially_returned', 'returned')
          AND p.posted_at IS NOT NULL
          AND p.deleted_at IS NULL
          AND (
              p_branch_id IS NULL
              OR EXISTS (
                  SELECT 1
                  FROM public.warehouses w
                  WHERE w.id = p.warehouse_id
                    AND w.business_id = p.business_id
                    AND w.branch_id = p_branch_id
              )
          )
    )
    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'id', recent.id,
                'transaction_number', recent.transaction_number,
                'counterparty_name', recent.counterparty_name,
                'transaction_date', recent.transaction_date,
                'amount', recent.amount,
                'status', recent.payment_label,
                'type', recent.transaction_type
            )
            ORDER BY recent.transaction_date DESC, recent.created_at DESC, recent.id DESC
        ),
        '[]'::JSONB
    )
    INTO v_recent_transactions
    FROM (
        SELECT *
        FROM transactions
        ORDER BY transaction_date DESC, created_at DESC, id DESC
        LIMIT 10
    ) recent;

    RETURN jsonb_build_object(
        'from_date', p_from_date,
        'to_date', p_to_date,
        'summary', jsonb_build_object(
            'sales_total', v_sales_total,
            'purchases_total', v_purchases_total,
            'stock_value', v_stock_value,
            'gross_profit', v_gross_profit,
            'sales_change_percent', CASE
                WHEN v_previous_sales_total = 0 THEN NULL
                ELSE ROUND(((v_sales_total - v_previous_sales_total) / ABS(v_previous_sales_total)) * 100, 2)
            END,
            'purchases_change_percent', CASE
                WHEN v_previous_purchases_total = 0 THEN NULL
                ELSE ROUND(((v_purchases_total - v_previous_purchases_total) / ABS(v_previous_purchases_total)) * 100, 2)
            END,
            'gross_profit_change_percent', CASE
                WHEN v_previous_gross_profit = 0 THEN NULL
                ELSE ROUND(((v_gross_profit - v_previous_gross_profit) / ABS(v_previous_gross_profit)) * 100, 2)
            END,
            'product_count', v_product_count,
            'in_stock_count', v_in_stock_count,
            'low_stock_count', v_low_stock_count,
            'out_of_stock_count', v_out_of_stock_count
        ),
        'sales_series', v_sales_series,
        'recent_transactions', v_recent_transactions
    );
END;
$function$;

ALTER FUNCTION public.fn_get_dashboard_summary(UUID, UUID, DATE, DATE, UUID)
    OWNER TO nokshighor_dashboard_reader;

REVOKE ALL ON FUNCTION public.fn_get_dashboard_summary(UUID, UUID, DATE, DATE, UUID)
    FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.fn_get_dashboard_summary(UUID, UUID, DATE, DATE, UUID)
    TO nokshighor_app;

COMMIT;
