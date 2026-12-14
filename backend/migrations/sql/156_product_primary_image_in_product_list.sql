BEGIN;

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
REVOKE ALL ON FUNCTION public.fn_business_product_list(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_business_product_list(UUID, UUID)
    TO nokshighor_app;

COMMIT;
