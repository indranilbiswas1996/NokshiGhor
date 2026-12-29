BEGIN;

GRANT SELECT (
    business_id, sale_id, product_id, product_name_snapshot, quantity, deleted_at
)
    ON public.sale_items TO nokshighor_dashboard_reader;
GRANT SELECT (
    business_id, sales_return_id, sale_id, product_id, quantity, deleted_at
)
    ON public.sales_return_items TO nokshighor_dashboard_reader;
GRANT SELECT (
    business_id, product_id, image_url, is_primary, sort_order, created_at, deleted_at
)
    ON public.product_images TO nokshighor_dashboard_reader;

CREATE OR REPLACE FUNCTION public.fn_get_dashboard_top_products(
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
    v_top_products JSONB;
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

    WITH eligible_sales AS (
        SELECT s.id, s.business_id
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
    ),
    sold AS (
        SELECT
            si.product_id,
            MAX(si.product_name_snapshot) AS product_name,
            SUM(si.quantity) AS quantity_sold
        FROM eligible_sales es
        JOIN public.sale_items si
          ON si.business_id = es.business_id
         AND si.sale_id = es.id
        WHERE si.deleted_at IS NULL
        GROUP BY si.product_id
    ),
    returned AS (
        SELECT sri.product_id, SUM(sri.quantity) AS quantity_returned
        FROM eligible_sales es
        JOIN public.sales_returns sr
          ON sr.business_id = es.business_id
         AND sr.sale_id = es.id
         AND sr.return_date <= p_to_date
         AND sr.return_status = 'posted'
         AND sr.posted_at IS NOT NULL
         AND sr.deleted_at IS NULL
        JOIN public.sales_return_items sri
          ON sri.business_id = sr.business_id
         AND sri.sales_return_id = sr.id
         AND sri.sale_id = es.id
        WHERE sri.deleted_at IS NULL
        GROUP BY sri.product_id
    ),
    ranked AS (
        SELECT
            sold.product_id,
            sold.product_name,
            sold.quantity_sold - COALESCE(returned.quantity_returned, 0) AS quantity_sold
        FROM sold
        LEFT JOIN returned USING (product_id)
        WHERE sold.quantity_sold - COALESCE(returned.quantity_returned, 0) > 0
        ORDER BY quantity_sold DESC, sold.product_name ASC, sold.product_id
        LIMIT 5
    )
    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'product_id', ranked.product_id,
                'product_name', ranked.product_name,
                'quantity_sold', ranked.quantity_sold,
                'primary_image_url', product_image.image_url
            )
            ORDER BY ranked.quantity_sold DESC, ranked.product_name ASC
        ),
        '[]'::JSONB
    )
    INTO v_top_products
        FROM ranked
        LEFT JOIN LATERAL (
                SELECT pi.image_url
                FROM public.product_images pi
                WHERE pi.business_id = p_business_id
                    AND pi.product_id = ranked.product_id
                    AND pi.deleted_at IS NULL
                ORDER BY pi.is_primary DESC, pi.sort_order, pi.created_at
                LIMIT 1
        ) product_image ON TRUE;

    RETURN v_top_products;
END;
$function$;

ALTER FUNCTION public.fn_get_dashboard_top_products(UUID, UUID, DATE, DATE, UUID)
    OWNER TO nokshighor_dashboard_reader;
REVOKE ALL ON FUNCTION public.fn_get_dashboard_top_products(UUID, UUID, DATE, DATE, UUID)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_get_dashboard_top_products(UUID, UUID, DATE, DATE, UUID)
    TO nokshighor_app;

COMMIT;
