BEGIN;

GRANT UPDATE (party_name, phone, gstin, updated_at, updated_by)
ON public.parties TO nokshighor_purchase_manager;
GRANT UPDATE (payment_terms_days, updated_at, updated_by)
ON public.suppliers TO nokshighor_purchase_manager;

CREATE OR REPLACE FUNCTION public.fn_update_purchase_supplier(
    p_actor_user_id UUID,
    p_business_id UUID,
    p_supplier_id UUID,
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
    v_supplier JSONB;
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

    UPDATE public.parties p
    SET party_name = BTRIM(p_supplier_name),
        phone = NULLIF(BTRIM(p_phone), ''),
        gstin = NULLIF(UPPER(BTRIM(p_gstin)), ''),
        updated_at = NOW(),
        updated_by = p_actor_user_id
    FROM public.suppliers s
    WHERE s.id = p_supplier_id
      AND s.business_id = p_business_id
      AND s.party_id = p.id
      AND s.deleted_at IS NULL
      AND p.business_id = p_business_id
      AND p.is_active
      AND p.deleted_at IS NULL
    RETURNING p.id INTO v_party_id;

    IF v_party_id IS NULL THEN
        RAISE EXCEPTION 'Supplier not found'
            USING ERRCODE = 'P0001';
    END IF;

    UPDATE public.suppliers
    SET payment_terms_days = p_payment_terms_days,
        updated_at = NOW(),
        updated_by = p_actor_user_id
    WHERE id = p_supplier_id
      AND business_id = p_business_id
      AND deleted_at IS NULL;

    SELECT jsonb_build_object(
        'id', s.id,
        'supplier_name', p.party_name,
        'phone', p.phone,
        'gstin', p.gstin,
        'payment_terms_days', s.payment_terms_days
    )
    INTO v_supplier
    FROM public.suppliers s
    JOIN public.parties p
      ON p.business_id = s.business_id
     AND p.id = s.party_id
    WHERE s.id = p_supplier_id
      AND s.business_id = p_business_id
      AND s.deleted_at IS NULL
      AND p.id = v_party_id;

    RETURN v_supplier;
END;
$function$;

ALTER FUNCTION public.fn_update_purchase_supplier(
    UUID, UUID, UUID, TEXT, TEXT, TEXT, INTEGER
)
OWNER TO nokshighor_purchase_manager;

REVOKE ALL ON FUNCTION public.fn_update_purchase_supplier(
    UUID, UUID, UUID, TEXT, TEXT, TEXT, INTEGER
)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.fn_update_purchase_supplier(
    UUID, UUID, UUID, TEXT, TEXT, TEXT, INTEGER
)
TO nokshighor_app;

COMMIT;
