BEGIN;

GRANT SELECT (id, business_id, role_name)
    ON public.roles TO nokshighor_sales_reader;

CREATE OR REPLACE FUNCTION public.fn_get_sales_list(
    p_user_id UUID,
    p_business_id UUID,
    p_limit INTEGER,
    p_offset INTEGER,
    p_sale_status VARCHAR,
    p_branch_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_items JSONB;
    v_total_count BIGINT;
    v_limit INTEGER := LEAST(GREATEST(COALESCE(p_limit, 20), 1), 100);
    v_offset INTEGER := GREATEST(COALESCE(p_offset, 0), 0);
    v_can_view_profit BOOLEAN;
BEGIN
    IF p_user_id IS NULL OR p_business_id IS NULL THEN
        RAISE EXCEPTION 'Invalid user or business';
    END IF;

    IF NOT public.fn_is_super_admin(p_user_id) AND NOT EXISTS (
        SELECT 1
        FROM public.business_users bu
        JOIN public.businesses b ON b.id = bu.business_id
        WHERE bu.user_id = p_user_id
          AND bu.business_id = p_business_id
          AND bu.status = 'active'
          AND b.status = 'active'
          AND b.deleted_at IS NULL
    ) THEN
        RAISE EXCEPTION 'Active business membership required';
    END IF;

    v_can_view_profit := public.fn_is_super_admin(p_user_id) OR EXISTS (
        SELECT 1
        FROM public.business_users bu
        JOIN public.roles r ON r.id = bu.role_id
        WHERE bu.user_id = p_user_id
          AND bu.business_id = p_business_id
          AND bu.status = 'active'
          AND LOWER(BTRIM(r.role_name)) = 'owner'
    );

    IF p_branch_id IS NOT NULL THEN
        PERFORM public.fn_validate_branch_context(
            p_business_id, p_user_id, p_branch_id, NULL
        );
    END IF;

    SELECT COUNT(*)
    INTO v_total_count
    FROM public.sales s
    LEFT JOIN public.warehouses w
      ON w.business_id = s.business_id
     AND w.id = s.warehouse_id
    WHERE s.business_id = p_business_id
      AND s.deleted_at IS NULL
      AND (p_sale_status IS NULL OR s.sale_status = p_sale_status)
      AND (p_branch_id IS NULL OR w.branch_id = p_branch_id);

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'id', x.id,
                'sale_number', x.sale_number,
                'sale_date', x.sale_date,
                'due_date', x.due_date,
                'sale_status', x.sale_status,
                'payment_status', x.payment_status,
                'subtotal', x.subtotal,
                'discount_amount', x.discount_amount,
                'tax_amount', x.tax_amount,
                'shipping_charge', x.shipping_charge,
                'other_charges', x.other_charges,
                'round_off', x.round_off,
                'total_amount', x.total_amount,
                'paid_amount', x.paid_amount,
                'customer_name_snapshot', x.customer_name_snapshot,
                'customer_phone_snapshot', x.customer_phone_snapshot,
                'shop_name_snapshot', x.shop_name_snapshot,
                'created_at', x.created_at
            ) || CASE
                WHEN v_can_view_profit THEN jsonb_build_object(
                    'gross_profit', CASE
                        WHEN x.sale_status = 'posted' THEN x.subtotal - x.discount_amount - x.cost_of_goods
                        ELSE NULL
                    END
                )
                ELSE '{}'::JSONB
            END
            ORDER BY x.created_at DESC, x.id DESC
        ),
        '[]'::JSONB
    )
    INTO v_items
    FROM (
        SELECT
            s.id, s.sale_number, s.sale_date, s.due_date, s.sale_status,
            s.payment_status, s.subtotal, s.discount_amount, s.tax_amount,
            s.shipping_charge, s.other_charges, s.round_off, s.total_amount,
            s.paid_amount, s.customer_name_snapshot,
            s.customer_phone_snapshot, s.shop_name_snapshot, s.created_at,
            COALESCE((
                SELECT SUM(
                    CASE WHEN si.track_inventory_snapshot
                        THEN si.quantity * si.cost_price_snapshot
                        ELSE 0
                    END
                )
                FROM public.sale_items si
                WHERE si.business_id = s.business_id
                  AND si.sale_id = s.id
                  AND si.deleted_at IS NULL
            ), 0) AS cost_of_goods
        FROM public.sales s
        LEFT JOIN public.warehouses w
          ON w.business_id = s.business_id
         AND w.id = s.warehouse_id
        WHERE s.business_id = p_business_id
          AND s.deleted_at IS NULL
          AND (p_sale_status IS NULL OR s.sale_status = p_sale_status)
          AND (p_branch_id IS NULL OR w.branch_id = p_branch_id)
        ORDER BY s.created_at DESC, s.id DESC
        LIMIT v_limit OFFSET v_offset
    ) x;

    RETURN jsonb_build_object(
        'items', v_items,
        'total_count', v_total_count,
        'limit', v_limit,
        'offset', v_offset
    );
END;
$function$;

ALTER FUNCTION public.fn_get_sales_list(UUID, UUID, INTEGER, INTEGER, VARCHAR, UUID)
    OWNER TO nokshighor_sales_reader;
REVOKE ALL ON FUNCTION public.fn_get_sales_list(UUID, UUID, INTEGER, INTEGER, VARCHAR, UUID)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_get_sales_list(UUID, UUID, INTEGER, INTEGER, VARCHAR, UUID)
    TO nokshighor_app;

COMMIT;