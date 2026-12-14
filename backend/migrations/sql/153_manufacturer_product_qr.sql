BEGIN;

ALTER TABLE public.products
    ADD COLUMN manufacturer_qr TEXT,
    ADD CONSTRAINT chk_products_manufacturer_qr_length
        CHECK (
            manufacturer_qr IS NULL
            OR (
                manufacturer_qr = BTRIM(manufacturer_qr)
                AND CHAR_LENGTH(manufacturer_qr) BETWEEN 1 AND 2048
            )
        );

CREATE UNIQUE INDEX uq_products_business_manufacturer_qr
    ON public.products (business_id, BTRIM(manufacturer_qr))
    WHERE manufacturer_qr IS NOT NULL AND deleted_at IS NULL;

GRANT SELECT (manufacturer_qr), INSERT (manufacturer_qr), UPDATE (manufacturer_qr)
    ON public.products TO nokshighor_super_admin_manager;
GRANT SELECT (manufacturer_qr)
    ON public.products TO nokshighor_sales_reference_reader;

DROP FUNCTION public.fn_business_product_list(UUID, UUID);

CREATE FUNCTION public.fn_business_product_list(
    p_actor_user_id UUID,
    p_business_id UUID
)
RETURNS TABLE (
    id UUID,
    business_id UUID,
    product_name VARCHAR(200),
    product_type VARCHAR(20),
    business_line VARCHAR(20),
    sku VARCHAR(80),
    barcode VARCHAR(100),
    manufacturer_qr TEXT,
    brand VARCHAR(100),
    model VARCHAR(100),
    description TEXT,
    hsn_sac_code VARCHAR(20),
    purchase_price NUMERIC(14, 2),
    selling_price NUMERIC(14, 2),
    tax_rate NUMERIC(7, 4),
    track_inventory BOOLEAN,
    min_stock_level NUMERIC(14, 3),
    unit_id UUID,
    unit_name VARCHAR(80),
    unit_symbol VARCHAR(20),
    decimal_places SMALLINT,
    is_active BOOLEAN,
    created_at TIMESTAMPTZ,
    catalog_category_id UUID,
    catalog_subcategory_id UUID
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
BEGIN
    IF NOT public.fn_product_catalog_access(
        p_actor_user_id, p_business_id, FALSE
    ) THEN
        RAISE EXCEPTION 'Product catalog access is not allowed'
            USING ERRCODE = '42501';
    END IF;

    RETURN QUERY
    SELECT
        p.id,
        p.business_id,
        p.product_name,
        p.product_type,
        p.business_line,
        p.sku,
        p.barcode,
        p.manufacturer_qr,
        p.brand,
        p.model,
        p.description,
        p.hsn_sac_code,
        p.purchase_price,
        p.selling_price,
        p.tax_rate,
        p.track_inventory,
        p.min_stock_level,
        u.id,
        u.unit_name,
        u.unit_symbol,
        u.decimal_places,
        p.is_active,
        p.created_at,
        p.catalog_category_id,
        p.catalog_subcategory_id
    FROM public.products AS p
    JOIN public.units AS u ON u.id = p.unit_id
    JOIN public.business_unit_access AS bua
      ON bua.business_id = p.business_id
     AND bua.unit_id = p.unit_id
    WHERE p.business_id = p_business_id
      AND p.deleted_at IS NULL
    ORDER BY LOWER(p.product_name), p.id;
END;
$function$;

ALTER FUNCTION public.fn_business_product_list(UUID, UUID)
    OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_business_product_list(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_business_product_list(UUID, UUID)
    TO nokshighor_app;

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
            'PRODUCT_MANUFACTURER_QR_UPDATED',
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

GRANT SELECT (barcode, manufacturer_qr)
    ON public.products TO nokshighor_sales_reference_reader;

CREATE OR REPLACE FUNCTION public.fn_get_sales_products(
    p_user_id UUID,
    p_business_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_result JSONB;
BEGIN
    IF p_user_id IS NULL OR p_business_id IS NULL THEN
        RAISE EXCEPTION 'Invalid user or business';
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
    ) THEN
        RAISE EXCEPTION 'Active business membership required';
    END IF;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'id', p.id,
                'product_name', p.product_name,
                'sku', p.sku,
                'barcode', p.barcode,
                'manufacturer_qr', p.manufacturer_qr,
                'unit_id', u.id,
                'unit_name', u.unit_name,
                'unit_symbol', u.unit_symbol,
                'decimal_places', u.decimal_places,
                'selling_price', p.selling_price,
                'tax_rate', p.tax_rate,
                'track_inventory', p.track_inventory
            )
            ORDER BY p.product_name
        ),
        '[]'::JSONB
    )
    INTO v_result
    FROM public.products p
    JOIN public.units u
      ON u.id = p.unit_id
    JOIN public.business_unit_access bua
      ON bua.business_id = p.business_id
     AND bua.unit_id = p.unit_id
    WHERE p.business_id = p_business_id
      AND p.is_active = TRUE
      AND p.deleted_at IS NULL
      AND u.is_active = TRUE;

    RETURN v_result;
END;
$function$;

ALTER FUNCTION public.fn_get_sales_products(UUID, UUID)
    OWNER TO nokshighor_sales_reference_reader;
REVOKE ALL ON FUNCTION public.fn_get_sales_products(UUID, UUID)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_get_sales_products(UUID, UUID)
    TO nokshighor_app;

COMMIT;
