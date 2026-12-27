BEGIN;

GRANT INSERT (business_id, party_id, created_by, payment_terms_days)
ON public.suppliers TO nokshighor_purchase_manager;

DROP FUNCTION public.fn_create_purchase_supplier(
    UUID, UUID, TEXT, TEXT, TEXT
);

CREATE OR REPLACE FUNCTION public.fn_create_purchase_supplier(
    p_actor_user_id UUID,
    p_business_id UUID,
    p_supplier_name TEXT,
    p_phone TEXT DEFAULT NULL,
    p_gstin TEXT DEFAULT NULL,
    p_payment_terms_days INTEGER DEFAULT 0
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_party_id UUID;
    v_supplier_id UUID;
BEGIN
    IF NOT public.fn_product_catalog_access(
        p_actor_user_id, p_business_id, TRUE
    ) THEN
        RAISE EXCEPTION 'Purchase management access is not allowed'
            USING ERRCODE = '42501';
    END IF;

    IF NULLIF(BTRIM(p_supplier_name), '') IS NULL THEN
        RAISE EXCEPTION 'Supplier name is required'
            USING ERRCODE = 'P0001';
    END IF;

    IF p_payment_terms_days IS NULL OR p_payment_terms_days < 0 THEN
        RAISE EXCEPTION 'Payment terms must be zero or more days'
            USING ERRCODE = 'P0001';
    END IF;

    INSERT INTO public.parties (
        business_id, party_name, party_type, phone, gstin, created_by
    )
    VALUES (
        p_business_id,
        BTRIM(p_supplier_name),
        'business',
        NULLIF(BTRIM(p_phone), ''),
        NULLIF(UPPER(BTRIM(p_gstin)), ''),
        p_actor_user_id
    )
    RETURNING id INTO v_party_id;

    INSERT INTO public.suppliers (
        business_id, party_id, created_by, payment_terms_days
    )
    VALUES (
        p_business_id, v_party_id, p_actor_user_id, p_payment_terms_days
    )
    RETURNING id INTO v_supplier_id;

    RETURN jsonb_build_object(
        'id', v_supplier_id,
        'supplier_name', BTRIM(p_supplier_name),
        'phone', NULLIF(BTRIM(p_phone), ''),
        'gstin', NULLIF(UPPER(BTRIM(p_gstin)), ''),
        'payment_terms_days', p_payment_terms_days
    );
END;
$function$;

ALTER FUNCTION public.fn_create_purchase_supplier(
    UUID, UUID, TEXT, TEXT, TEXT, INTEGER
)
OWNER TO nokshighor_purchase_manager;

REVOKE ALL ON FUNCTION public.fn_create_purchase_supplier(
    UUID, UUID, TEXT, TEXT, TEXT, INTEGER
)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.fn_create_purchase_supplier(
    UUID, UUID, TEXT, TEXT, TEXT, INTEGER
)
TO nokshighor_app;

COMMIT;
