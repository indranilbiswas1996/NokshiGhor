BEGIN;

GRANT SELECT (catalog_category_id)
    ON public.products
    TO nokshighor_sales_reference_reader;

GRANT SELECT (id, category_name, is_active)
    ON public.product_category_master
    TO nokshighor_sales_reference_reader;

GRANT SELECT (business_id, category_id)
    ON public.business_category_assignments
    TO nokshighor_sales_reference_reader;

GRANT SELECT (business_id, product_id, image_url, is_primary, deleted_at)
    ON public.product_images
    TO nokshighor_sales_reference_reader;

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
                'catalog_category_id', p.catalog_category_id,
                'category_name', category.category_name,
                'primary_image_url', product_image.image_url,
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
    LEFT JOIN public.product_category_master category
      ON category.id = p.catalog_category_id
     AND category.is_active
     AND EXISTS (
        SELECT 1
        FROM public.business_category_assignments assignment
        WHERE assignment.business_id = p.business_id
          AND assignment.category_id = category.id
     )
    LEFT JOIN public.product_images product_image
      ON product_image.business_id = p.business_id
     AND product_image.product_id = p.id
     AND product_image.deleted_at IS NULL
     AND product_image.is_primary = TRUE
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
