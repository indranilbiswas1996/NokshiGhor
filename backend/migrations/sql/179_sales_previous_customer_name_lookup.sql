BEGIN;

GRANT SELECT (
    id,
    business_id,
    sale_status,
    customer_name_snapshot,
    customer_phone_snapshot,
    created_at,
    deleted_at
)
ON public.sales
TO nokshighor_sales_reference_reader;

CREATE OR REPLACE FUNCTION public.fn_get_previous_sale_customer_name(
    p_user_id UUID,
    p_business_id UUID,
    p_phone TEXT
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_phone TEXT;
    v_customer_name TEXT;
BEGIN
    IF p_user_id IS NULL OR p_business_id IS NULL THEN
        RAISE EXCEPTION 'Invalid user or business';
    END IF;

    v_phone := pg_catalog.regexp_replace(COALESCE(p_phone, ''), '[^0-9]', '', 'g');
    IF v_phone !~ '^[6-9][0-9]{9}$' THEN
        RAISE EXCEPTION 'Invalid Indian mobile number';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.business_users bu
        JOIN public.businesses b
          ON b.id = bu.business_id
        WHERE bu.user_id = p_user_id
          AND bu.business_id = p_business_id
          AND bu.status = 'active'
          AND b.status = 'active'
          AND b.deleted_at IS NULL
    ) AND NOT public.fn_is_super_admin(p_user_id) THEN
        RAISE EXCEPTION 'Active business membership required';
    END IF;

    SELECT NULLIF(BTRIM(s.customer_name_snapshot), '')
    INTO v_customer_name
    FROM public.sales s
    CROSS JOIN LATERAL (
        SELECT pg_catalog.regexp_replace(
            COALESCE(s.customer_phone_snapshot, ''),
            '[^0-9]',
            '',
            'g'
        ) AS digits
    ) phone
    WHERE s.business_id = p_business_id
      AND s.sale_status IN ('posted', 'partially_returned', 'returned')
      AND s.deleted_at IS NULL
      AND LOWER(BTRIM(s.customer_name_snapshot)) <> 'walk-in customer'
      AND CASE
            WHEN LENGTH(phone.digits) = 12 AND LEFT(phone.digits, 2) = '91'
                THEN RIGHT(phone.digits, 10)
            WHEN LENGTH(phone.digits) = 11 AND LEFT(phone.digits, 1) = '0'
                THEN RIGHT(phone.digits, 10)
            ELSE phone.digits
          END = v_phone
    ORDER BY s.created_at DESC, s.id DESC
    LIMIT 1;

    RETURN v_customer_name;
END;
$function$;

ALTER FUNCTION public.fn_get_previous_sale_customer_name(UUID, UUID, TEXT)
    OWNER TO nokshighor_sales_reference_reader;
REVOKE ALL ON FUNCTION public.fn_get_previous_sale_customer_name(UUID, UUID, TEXT)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_get_previous_sale_customer_name(UUID, UUID, TEXT)
    TO nokshighor_app;

COMMIT;
