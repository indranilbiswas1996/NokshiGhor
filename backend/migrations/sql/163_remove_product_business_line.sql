BEGIN;

DROP FUNCTION IF EXISTS public.fn_business_product_list(UUID, UUID);
ALTER TABLE public.products
    DROP COLUMN IF EXISTS business_line;

CREATE FUNCTION public.fn_business_product_list(
    p_actor_user_id UUID,
    p_business_id UUID
)
RETURNS TABLE (
    id UUID,
    business_id UUID,
    product_name VARCHAR(200),
    product_type VARCHAR(20),
    sku VARCHAR(80),
    barcode VARCHAR(100),
    manufacturer_qr TEXT,
    brand VARCHAR(100),
    model VARCHAR(100),
    description TEXT,
    hsn_sac_code VARCHAR(20),
    purchase_price NUMERIC(14,2),
    selling_price NUMERIC(14,2),
    tax_rate NUMERIC(7,4),
    track_inventory BOOLEAN,
    min_stock_level NUMERIC(14,3),
    unit_id UUID,
    unit_name VARCHAR(80),
    unit_symbol VARCHAR(20),
    decimal_places SMALLINT,
    is_active BOOLEAN,
    created_at TIMESTAMPTZ,
    catalog_category_id UUID,
    catalog_subcategory_id UUID,
    primary_image_url TEXT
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
        p.catalog_subcategory_id,
        pi.image_url
    FROM public.products AS p
    JOIN public.units AS u ON u.id = p.unit_id
    JOIN public.business_unit_access AS bua
      ON bua.business_id = p.business_id
     AND bua.unit_id = p.unit_id
    LEFT JOIN public.product_images AS pi
      ON pi.business_id = p.business_id
     AND pi.product_id = p.id
     AND pi.deleted_at IS NULL
     AND pi.is_primary = TRUE
    WHERE p.business_id = p_business_id
      AND p.deleted_at IS NULL
    ORDER BY LOWER(p.product_name), p.id;
END;
$function$;

ALTER FUNCTION public.fn_business_product_list(UUID, UUID)
    OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_business_product_list(UUID, UUID)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_business_product_list(UUID, UUID)
    TO nokshighor_app;

CREATE OR REPLACE FUNCTION public.fn_business_product_create(
    p_actor_user_id UUID,
    p_business_id UUID,
    p_product JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_product_id UUID;
    v_product_type VARCHAR(20) := COALESCE(NULLIF(BTRIM(p_product ->> 'product_type'), ''), 'goods');
    v_track_inventory BOOLEAN := COALESCE((p_product ->> 'track_inventory')::BOOLEAN, TRUE);
BEGIN
    IF NOT public.fn_product_catalog_access(
        p_actor_user_id, p_business_id, TRUE
    ) THEN
        RAISE EXCEPTION 'Super Admin or business Owner access is required'
            USING ERRCODE = '42501';
    END IF;

    IF NULLIF(BTRIM(p_product ->> 'product_name'), '') IS NULL
       OR NULLIF(BTRIM(p_product ->> 'sku'), '') IS NULL
       OR NULLIF(p_product ->> 'unit_id', '') IS NULL
    THEN
        RAISE EXCEPTION 'Product name, SKU, and unit are required'
            USING ERRCODE = 'P0001';
    END IF;
    IF v_product_type NOT IN ('goods', 'service') THEN
        RAISE EXCEPTION 'Invalid product type' USING ERRCODE = 'P0001';
    END IF;
    IF v_product_type = 'service' THEN
        v_track_inventory := FALSE;
    END IF;

    INSERT INTO public.products (
        business_id,
        unit_id,
        product_name,
        product_type,
        sku,
        barcode,
        brand,
        model,
        description,
        hsn_sac_code,
        purchase_price,
        selling_price,
        tax_rate,
        track_inventory,
        min_stock_level,
        created_by
    )
    VALUES (
        p_business_id,
        (p_product ->> 'unit_id')::UUID,
        BTRIM(p_product ->> 'product_name'),
        v_product_type,
        BTRIM(p_product ->> 'sku'),
        NULLIF(BTRIM(p_product ->> 'barcode'), ''),
        NULLIF(BTRIM(p_product ->> 'brand'), ''),
        NULLIF(BTRIM(p_product ->> 'model'), ''),
        NULLIF(BTRIM(p_product ->> 'description'), ''),
        NULLIF(BTRIM(p_product ->> 'hsn_sac_code'), ''),
        COALESCE((p_product ->> 'purchase_price')::NUMERIC, 0),
        COALESCE((p_product ->> 'selling_price')::NUMERIC, 0),
        COALESCE((p_product ->> 'tax_rate')::NUMERIC, 0),
        v_track_inventory,
        COALESCE((p_product ->> 'min_stock_level')::NUMERIC, 0),
        p_actor_user_id
    )
    RETURNING id INTO v_product_id;

    INSERT INTO public.audit_logs (
        business_id, user_id, action, table_name, record_id, new_values
    )
    VALUES (
        p_business_id,
        p_actor_user_id,
        'PRODUCT_CREATED',
        'products',
        v_product_id,
        public.fn_product_catalog_item(v_product_id)
    );

    RETURN public.fn_product_catalog_item(v_product_id);
END;
$function$;

CREATE OR REPLACE FUNCTION public.fn_business_product_update(
    p_actor_user_id UUID,
    p_business_id UUID,
    p_product_id UUID,
    p_product JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_old public.products%ROWTYPE;
    v_product_type VARCHAR(20) := COALESCE(NULLIF(BTRIM(p_product ->> 'product_type'), ''), 'goods');
    v_track_inventory BOOLEAN := COALESCE((p_product ->> 'track_inventory')::BOOLEAN, TRUE);
BEGIN
    IF NOT public.fn_product_catalog_access(
        p_actor_user_id, p_business_id, TRUE
    ) THEN
        RAISE EXCEPTION 'Super Admin or business Owner access is required'
            USING ERRCODE = '42501';
    END IF;

    SELECT p.* INTO v_old
    FROM public.products AS p
    WHERE p.id = p_product_id
      AND p.business_id = p_business_id
      AND p.deleted_at IS NULL
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Product was not found' USING ERRCODE = 'P0002';
    END IF;

    IF NULLIF(BTRIM(p_product ->> 'product_name'), '') IS NULL
       OR NULLIF(BTRIM(p_product ->> 'sku'), '') IS NULL
       OR NULLIF(p_product ->> 'unit_id', '') IS NULL
    THEN
        RAISE EXCEPTION 'Product name, SKU, and unit are required'
            USING ERRCODE = 'P0001';
    END IF;
    IF v_product_type NOT IN ('goods', 'service') THEN
        RAISE EXCEPTION 'Invalid product type' USING ERRCODE = 'P0001';
    END IF;
    IF v_product_type = 'service' THEN
        v_track_inventory := FALSE;
    END IF;

    UPDATE public.products AS p
    SET unit_id = (p_product ->> 'unit_id')::UUID,
        product_name = BTRIM(p_product ->> 'product_name'),
        product_type = v_product_type,
        sku = BTRIM(p_product ->> 'sku'),
        barcode = NULLIF(BTRIM(p_product ->> 'barcode'), ''),
        brand = NULLIF(BTRIM(p_product ->> 'brand'), ''),
        model = NULLIF(BTRIM(p_product ->> 'model'), ''),
        description = NULLIF(BTRIM(p_product ->> 'description'), ''),
        hsn_sac_code = NULLIF(BTRIM(p_product ->> 'hsn_sac_code'), ''),
        purchase_price = COALESCE((p_product ->> 'purchase_price')::NUMERIC, 0),
        selling_price = COALESCE((p_product ->> 'selling_price')::NUMERIC, 0),
        tax_rate = COALESCE((p_product ->> 'tax_rate')::NUMERIC, 0),
        track_inventory = v_track_inventory,
        min_stock_level = COALESCE((p_product ->> 'min_stock_level')::NUMERIC, 0),
        updated_at = NOW(),
        updated_by = p_actor_user_id
    WHERE p.id = p_product_id
      AND p.business_id = p_business_id;

    INSERT INTO public.audit_logs (
        business_id, user_id, action, table_name, record_id, old_values, new_values
    )
    VALUES (
        p_business_id,
        p_actor_user_id,
        'PRODUCT_UPDATED',
        'products',
        p_product_id,
        TO_JSONB(v_old),
        public.fn_product_catalog_item(p_product_id)
    );

    RETURN public.fn_product_catalog_item(p_product_id);
END;
$function$;

COMMIT;
