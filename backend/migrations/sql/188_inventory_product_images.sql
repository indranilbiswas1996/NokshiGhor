BEGIN;

GRANT SELECT (
    business_id, product_id, image_url, is_primary, sort_order, created_at, deleted_at
)
    ON public.product_images TO nokshighor_inventory_reader;

CREATE OR REPLACE FUNCTION public.fn_business_inventory_product_images(
    p_actor_user_id UUID,
    p_business_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_images JSONB;
BEGIN
    IF NOT public.fn_product_catalog_access(
        p_actor_user_id, p_business_id, FALSE
    ) THEN
        RAISE EXCEPTION 'Inventory access is not allowed'
            USING ERRCODE = '42501';
    END IF;

    SELECT COALESCE(
        jsonb_object_agg(image.product_id::TEXT, image.image_url),
        '{}'::JSONB
    )
    INTO v_images
    FROM (
        SELECT DISTINCT ON (pi.product_id)
            pi.product_id,
            pi.image_url
        FROM public.product_images pi
        JOIN public.products p
          ON p.business_id = pi.business_id
         AND p.id = pi.product_id
        WHERE pi.business_id = p_business_id
          AND pi.deleted_at IS NULL
          AND p.deleted_at IS NULL
          AND p.track_inventory
        ORDER BY pi.product_id, pi.is_primary DESC, pi.sort_order, pi.created_at
    ) image;

    RETURN v_images;
END;
$function$;

ALTER FUNCTION public.fn_business_inventory_product_images(UUID, UUID)
    OWNER TO nokshighor_inventory_reader;
REVOKE ALL ON FUNCTION public.fn_business_inventory_product_images(UUID, UUID)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_business_inventory_product_images(UUID, UUID)
    TO nokshighor_app;

COMMIT;
