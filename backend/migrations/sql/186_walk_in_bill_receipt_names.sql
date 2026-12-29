BEGIN;

GRANT SELECT (customer_name_snapshot)
    ON public.sales TO nokshighor_sales_reference_reader;

CREATE OR REPLACE FUNCTION public.fn_get_customer_sales(
    p_user_id UUID,
    p_business_id UUID,
    p_customer_id UUID,
    p_branch_id UUID DEFAULT NULL,
    p_limit INTEGER DEFAULT 50,
    p_offset INTEGER DEFAULT 0
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_items JSONB;
    v_total_count BIGINT;
    v_can_view_financials BOOLEAN;
    v_is_walk_in BOOLEAN;
BEGIN
    IF p_user_id IS NULL OR p_business_id IS NULL OR p_customer_id IS NULL THEN
        RAISE EXCEPTION 'User, business and customer are required';
    END IF;

    IF p_limit < 1 OR p_limit > 100 OR p_offset < 0 THEN
        RAISE EXCEPTION 'Invalid customer bill page';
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
        RAISE EXCEPTION 'Active business membership required'
            USING ERRCODE = '42501';
    END IF;

    IF p_branch_id IS NOT NULL THEN
        PERFORM public.fn_validate_branch_context(
            p_business_id, p_user_id, p_branch_id, NULL
        );
    END IF;

    v_is_walk_in := EXISTS (
        SELECT 1
        FROM public.pos_walk_in_parties wp
        WHERE wp.business_id = p_business_id
          AND wp.party_id = p_customer_id
    );

    IF NOT v_is_walk_in AND NOT EXISTS (
        SELECT 1
        FROM public.customers c
        JOIN public.parties p
          ON p.business_id = c.business_id
         AND p.id = c.party_id
        WHERE c.id = p_customer_id
          AND c.business_id = p_business_id
          AND c.deleted_at IS NULL
          AND p.deleted_at IS NULL
    ) THEN
        RETURN jsonb_build_object('items', '[]'::JSONB, 'total_count', 0);
    END IF;

    v_can_view_financials := public.fn_is_super_admin(p_user_id) OR EXISTS (
        SELECT 1
        FROM public.business_users bu
        JOIN public.roles r
          ON r.id = bu.role_id
         AND r.business_id = bu.business_id
        WHERE bu.business_id = p_business_id
          AND bu.user_id = p_user_id
          AND bu.status = 'active'
          AND LOWER(BTRIM(r.role_name)) = 'owner'
    );

    SELECT COUNT(*)
    INTO v_total_count
    FROM public.sales s
    LEFT JOIN public.warehouses w
      ON w.business_id = s.business_id
     AND w.id = s.warehouse_id
    WHERE s.business_id = p_business_id
      AND (
          (v_is_walk_in AND (
              s.customer_id IS NULL
              OR EXISTS (
                  SELECT 1
                  FROM public.customers no_mobile_customer
                  JOIN public.parties no_mobile_party
                    ON no_mobile_party.business_id = no_mobile_customer.business_id
                   AND no_mobile_party.id = no_mobile_customer.party_id
                  WHERE no_mobile_customer.business_id = s.business_id
                    AND no_mobile_customer.id = s.customer_id
                    AND no_mobile_customer.deleted_at IS NULL
                    AND no_mobile_party.deleted_at IS NULL
                    AND NULLIF(BTRIM(no_mobile_party.phone), '') IS NULL
              )
          ))
          OR (NOT v_is_walk_in AND s.customer_id = p_customer_id)
      )
      AND s.deleted_at IS NULL
      AND (p_branch_id IS NULL OR w.branch_id = p_branch_id);

    SELECT COALESCE(jsonb_agg(x.item ORDER BY x.sale_date DESC, x.sale_id DESC), '[]'::JSONB)
    INTO v_items
    FROM (
        SELECT
            s.sale_date,
            s.id AS sale_id,
            jsonb_build_object(
                'id', s.id,
                'sale_number', s.sale_number,
                'customer_name', s.customer_name_snapshot,
                'sale_date', s.sale_date,
                'sale_status', s.sale_status,
                'created_at', s.created_at,
                'payment_status', s.payment_status,
                'total_amount', s.total_amount,
                'paid_amount', s.paid_amount
            ) || CASE WHEN v_can_view_financials THEN
                jsonb_build_object(
                    'gross_profit',
                    CASE WHEN s.sale_status = 'posted'
                        THEN s.subtotal - s.discount_amount - COALESCE(cost.total_cost, 0)
                        ELSE NULL
                    END
                )
            ELSE '{}'::JSONB END AS item
        FROM public.sales s
        LEFT JOIN public.warehouses w
          ON w.business_id = s.business_id
         AND w.id = s.warehouse_id
        LEFT JOIN LATERAL (
            SELECT SUM(
                CASE WHEN si.track_inventory_snapshot
                    THEN si.quantity * si.cost_price_snapshot
                    ELSE 0
                END
            ) AS total_cost
            FROM public.sale_items si
            WHERE si.business_id = s.business_id
              AND si.sale_id = s.id
              AND si.deleted_at IS NULL
        ) cost ON TRUE
        WHERE s.business_id = p_business_id
          AND (
              (v_is_walk_in AND (
                  s.customer_id IS NULL
                  OR EXISTS (
                      SELECT 1
                      FROM public.customers no_mobile_customer
                      JOIN public.parties no_mobile_party
                        ON no_mobile_party.business_id = no_mobile_customer.business_id
                       AND no_mobile_party.id = no_mobile_customer.party_id
                      WHERE no_mobile_customer.business_id = s.business_id
                        AND no_mobile_customer.id = s.customer_id
                        AND no_mobile_customer.deleted_at IS NULL
                        AND no_mobile_party.deleted_at IS NULL
                        AND NULLIF(BTRIM(no_mobile_party.phone), '') IS NULL
                  )
              ))
              OR (NOT v_is_walk_in AND s.customer_id = p_customer_id)
          )
          AND s.deleted_at IS NULL
          AND (p_branch_id IS NULL OR w.branch_id = p_branch_id)
        ORDER BY s.sale_date DESC, s.created_at DESC, s.id DESC
        LIMIT p_limit OFFSET p_offset
    ) x;

    RETURN jsonb_build_object(
        'items', v_items,
        'total_count', v_total_count,
        'limit', p_limit,
        'offset', p_offset
    );
END;
$function$;

ALTER FUNCTION public.fn_get_customer_sales(UUID, UUID, UUID, UUID, INTEGER, INTEGER)
    OWNER TO nokshighor_sales_reference_reader;
REVOKE ALL ON FUNCTION public.fn_get_customer_sales(UUID, UUID, UUID, UUID, INTEGER, INTEGER)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_get_customer_sales(UUID, UUID, UUID, UUID, INTEGER, INTEGER)
    TO nokshighor_app;

COMMIT;
