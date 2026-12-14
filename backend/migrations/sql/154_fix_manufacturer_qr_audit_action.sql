BEGIN;

CREATE OR REPLACE FUNCTION public.fn_business_product_set_manufacturer_qr(
    p_actor_user_id UUID,
    p_business_id UUID,
    p_product_id UUID,
    p_manufacturer_qr TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_old_manufacturer_qr TEXT;
    v_new_manufacturer_qr TEXT := NULLIF(BTRIM(p_manufacturer_qr), '');
BEGIN
    IF NOT public.fn_product_catalog_access(
        p_actor_user_id, p_business_id, TRUE
    ) THEN
        RAISE EXCEPTION 'Super Admin or business Owner access is required'
            USING ERRCODE = '42501';
    END IF;

    IF v_new_manufacturer_qr IS NOT NULL
       AND CHAR_LENGTH(v_new_manufacturer_qr) > 2048
    THEN
        RAISE EXCEPTION 'Manufacturer QR content cannot exceed 2048 characters'
            USING ERRCODE = '22023';
    END IF;

    SELECT product.manufacturer_qr
      INTO v_old_manufacturer_qr
    FROM public.products AS product
    WHERE product.id = p_product_id
      AND product.business_id = p_business_id
      AND product.deleted_at IS NULL
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Product was not found' USING ERRCODE = 'P0002';
    END IF;

    UPDATE public.products
    SET manufacturer_qr = v_new_manufacturer_qr,
        updated_at = NOW(),
        updated_by = p_actor_user_id
    WHERE id = p_product_id
      AND business_id = p_business_id;

    IF v_old_manufacturer_qr IS DISTINCT FROM v_new_manufacturer_qr THEN
        INSERT INTO public.audit_logs (
            business_id, user_id, action, table_name, record_id, old_values, new_values
        )
        VALUES (
            p_business_id,
            p_actor_user_id,
            'PRODUCT_QR_UPDATED',
            'products',
            p_product_id,
            jsonb_build_object('manufacturer_qr', v_old_manufacturer_qr),
            jsonb_build_object('manufacturer_qr', v_new_manufacturer_qr)
        );
    END IF;

    RETURN TRUE;
END;
$function$;

ALTER FUNCTION public.fn_business_product_set_manufacturer_qr(UUID, UUID, UUID, TEXT)
    OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_business_product_set_manufacturer_qr(UUID, UUID, UUID, TEXT)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_business_product_set_manufacturer_qr(UUID, UUID, UUID, TEXT)
    TO nokshighor_app;

COMMIT;
