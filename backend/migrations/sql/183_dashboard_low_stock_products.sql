BEGIN;

GRANT SELECT (product_name)
    ON public.products TO nokshighor_dashboard_reader;
GRANT SELECT (
    business_id, product_id, image_url, is_primary, sort_order, created_at, deleted_at
)
    ON public.product_images TO nokshighor_dashboard_reader;

CREATE OR REPLACE FUNCTION public.fn_get_dashboard_low_stock_products(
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
    v_low_stock_products JSONB;
BEGIN
    IF p_user_id IS NULL OR p_business_id IS NULL THEN
        RAISE EXCEPTION 'A user and business are required'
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

    WITH product_stock AS (
        SELECT
            p.id AS product_id,
            p.product_name,
            COALESCE(p.min_stock_level, 0) AS min_stock_level,
            COALESCE(SUM(
                CASE sl.movement_direction
                    WHEN 'IN' THEN sl.quantity
                    ELSE -sl.quantity
                END
            ), 0) AS available_quantity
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
        GROUP BY p.id, p.product_name, p.min_stock_level
        HAVING COALESCE(SUM(
            CASE sl.movement_direction
                WHEN 'IN' THEN sl.quantity
                ELSE -sl.quantity
            END
        ), 0) > 0
        AND COALESCE(SUM(
            CASE sl.movement_direction
                WHEN 'IN' THEN sl.quantity
                ELSE -sl.quantity
            END
        ), 0) <= COALESCE(p.min_stock_level, 0)
    ),
    ranked AS (
        SELECT *
        FROM product_stock
        ORDER BY available_quantity ASC, product_name ASC, product_id
        LIMIT 5
    )
    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'product_id', ranked.product_id,
                'product_name', ranked.product_name,
                'available_quantity', ranked.available_quantity,
                'min_stock_level', ranked.min_stock_level,
                'primary_image_url', product_image.image_url
            )
            ORDER BY ranked.available_quantity ASC, ranked.product_name ASC
        ),
        '[]'::JSONB
    )
    INTO v_low_stock_products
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

    RETURN v_low_stock_products;
END;
$function$;

ALTER FUNCTION public.fn_get_dashboard_low_stock_products(UUID, UUID, UUID)
    OWNER TO nokshighor_dashboard_reader;
REVOKE ALL ON FUNCTION public.fn_get_dashboard_low_stock_products(UUID, UUID, UUID)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_get_dashboard_low_stock_products(UUID, UUID, UUID)
    TO nokshighor_app;

COMMIT;
