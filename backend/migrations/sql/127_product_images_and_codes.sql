BEGIN;

GRANT SELECT, INSERT, UPDATE
    ON public.product_images TO nokshighor_super_admin_manager;
REVOKE INSERT, UPDATE, DELETE
    ON public.product_images FROM PUBLIC, nokshighor_app;

CREATE OR REPLACE FUNCTION public.fn_product_image_limit_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_product_id UUID;
    v_active_count INTEGER;
    v_image_type TEXT;
    v_image_bytes BYTEA;
BEGIN
    IF NEW.image_url !~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$' THEN
        RAISE EXCEPTION 'Product image must be JPEG, PNG, or WebP data'
            USING ERRCODE = '23514';
    END IF;

    v_image_type := SPLIT_PART(SPLIT_PART(NEW.image_url, ';', 1), '/', 2);
    v_image_bytes := DECODE(SPLIT_PART(NEW.image_url, ',', 2), 'base64');
    IF OCTET_LENGTH(v_image_bytes) > 1048576 THEN
        RAISE EXCEPTION 'Product images cannot exceed 1 MiB'
            USING ERRCODE = '23514';
    END IF;
    IF (v_image_type = 'jpeg'
        AND SUBSTRING(v_image_bytes FROM 1 FOR 3) <> DECODE('FFD8FF', 'hex'))
       OR (v_image_type = 'png'
        AND SUBSTRING(v_image_bytes FROM 1 FOR 8) <> DECODE('89504E470D0A1A0A', 'hex'))
       OR (v_image_type = 'webp'
        AND (
            SUBSTRING(v_image_bytes FROM 1 FOR 4) <> CONVERT_TO('RIFF', 'UTF8')
            OR SUBSTRING(v_image_bytes FROM 9 FOR 4) <> CONVERT_TO('WEBP', 'UTF8')
        ))
    THEN
        RAISE EXCEPTION 'Product image content does not match its format'
            USING ERRCODE = '23514';
    END IF;

    SELECT p.id
      INTO v_product_id
    FROM public.products AS p
    WHERE p.id = NEW.product_id
      AND p.business_id = NEW.business_id
      AND p.deleted_at IS NULL
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Product was not found' USING ERRCODE = '23503';
    END IF;

    SELECT COUNT(*)::INTEGER
      INTO v_active_count
    FROM public.product_images AS pi
    WHERE pi.business_id = NEW.business_id
      AND pi.product_id = NEW.product_id
      AND pi.deleted_at IS NULL
      AND (TG_OP = 'INSERT' OR pi.id <> NEW.id);

    IF v_active_count >= 4 THEN
        RAISE EXCEPTION 'A product can have at most 4 images'
            USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
END;
$function$;

ALTER FUNCTION public.fn_product_image_limit_guard()
    OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_product_image_limit_guard() FROM PUBLIC;

DROP TRIGGER IF EXISTS trg_product_image_limit_guard ON public.product_images;
CREATE TRIGGER trg_product_image_limit_guard
BEFORE INSERT OR UPDATE OF business_id, product_id, image_url, deleted_at
ON public.product_images
FOR EACH ROW
EXECUTE FUNCTION public.fn_product_image_limit_guard();

CREATE OR REPLACE FUNCTION public.fn_business_product_image_list(
    p_actor_user_id UUID,
    p_business_id UUID,
    p_product_id UUID
)
RETURNS TABLE (
    id UUID,
    business_id UUID,
    product_id UUID,
    image_url TEXT,
    alt_text VARCHAR(200),
    sort_order INTEGER,
    is_primary BOOLEAN,
    created_at TIMESTAMPTZ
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
    IF NOT EXISTS (
        SELECT 1
        FROM public.products AS p
        WHERE p.id = p_product_id
          AND p.business_id = p_business_id
          AND p.deleted_at IS NULL
    ) THEN
        RAISE EXCEPTION 'Product was not found' USING ERRCODE = 'P0002';
    END IF;

    RETURN QUERY
    SELECT
        pi.id,
        pi.business_id,
        pi.product_id,
        pi.image_url,
        pi.alt_text,
        pi.sort_order,
        pi.is_primary,
        pi.created_at
    FROM public.product_images AS pi
    WHERE pi.business_id = p_business_id
      AND pi.product_id = p_product_id
      AND pi.deleted_at IS NULL
    ORDER BY pi.sort_order, pi.created_at, pi.id;
END;
$function$;

ALTER FUNCTION public.fn_business_product_image_list(UUID, UUID, UUID)
    OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_business_product_image_list(UUID, UUID, UUID)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_business_product_image_list(UUID, UUID, UUID)
    TO nokshighor_app;

CREATE OR REPLACE FUNCTION public.fn_business_product_image_add(
    p_actor_user_id UUID,
    p_business_id UUID,
    p_product_id UUID,
    p_image_url TEXT,
    p_alt_text VARCHAR
)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_product_name VARCHAR(200);
    v_image_id UUID;
    v_active_count INTEGER;
    v_image_bytes BYTEA;
BEGIN
    IF NOT public.fn_product_catalog_access(
        p_actor_user_id, p_business_id, TRUE
    ) THEN
        RAISE EXCEPTION 'Super Admin or business Owner access is required'
            USING ERRCODE = '42501';
    END IF;
    IF p_image_url IS NULL
       OR p_image_url !~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$'
    THEN
        RAISE EXCEPTION 'Product image must be JPEG, PNG, or WebP data'
            USING ERRCODE = 'P0001';
    END IF;
    v_image_bytes := DECODE(SPLIT_PART(p_image_url, ',', 2), 'base64');
    IF OCTET_LENGTH(v_image_bytes) > 1048576 THEN
        RAISE EXCEPTION 'Product images cannot exceed 1 MiB'
            USING ERRCODE = 'P0001';
    END IF;

    SELECT p.product_name
      INTO v_product_name
    FROM public.products AS p
    WHERE p.id = p_product_id
      AND p.business_id = p_business_id
      AND p.deleted_at IS NULL
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Product was not found' USING ERRCODE = 'P0002';
    END IF;

    SELECT COUNT(*)::INTEGER
      INTO v_active_count
    FROM public.product_images AS pi
    WHERE pi.business_id = p_business_id
      AND pi.product_id = p_product_id
      AND pi.deleted_at IS NULL;
    IF v_active_count >= 4 THEN
        RAISE EXCEPTION 'A product can have at most 4 images'
            USING ERRCODE = 'P0001';
    END IF;

    INSERT INTO public.product_images (
        business_id,
        product_id,
        image_url,
        alt_text,
        sort_order,
        is_primary,
        created_by
    )
    VALUES (
        p_business_id,
        p_product_id,
        p_image_url,
        COALESCE(NULLIF(BTRIM(p_alt_text), ''), v_product_name),
        v_active_count,
        v_active_count = 0,
        p_actor_user_id
    )
    RETURNING id INTO v_image_id;

    INSERT INTO public.audit_logs (
        business_id, user_id, action, table_name, record_id, new_values
    )
    VALUES (
        p_business_id,
        p_actor_user_id,
        'PRODUCT_IMAGE_ADDED',
        'product_images',
        v_image_id,
        JSONB_BUILD_OBJECT(
            'product_id', p_product_id,
            'alt_text', COALESCE(NULLIF(BTRIM(p_alt_text), ''), v_product_name),
            'image_size_bytes', OCTET_LENGTH(v_image_bytes),
            'is_primary', v_active_count = 0
        )
    );

    RETURN JSONB_BUILD_OBJECT(
        'id', v_image_id,
        'business_id', p_business_id,
        'product_id', p_product_id,
        'image_url', p_image_url,
        'alt_text', COALESCE(NULLIF(BTRIM(p_alt_text), ''), v_product_name),
        'sort_order', v_active_count,
        'is_primary', v_active_count = 0,
        'created_at', NOW()
    );
END;
$function$;

ALTER FUNCTION public.fn_business_product_image_add(UUID, UUID, UUID, TEXT, VARCHAR)
    OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_business_product_image_add(UUID, UUID, UUID, TEXT, VARCHAR)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_business_product_image_add(UUID, UUID, UUID, TEXT, VARCHAR)
    TO nokshighor_app;

CREATE OR REPLACE FUNCTION public.fn_business_product_image_delete(
    p_actor_user_id UUID,
    p_business_id UUID,
    p_product_id UUID,
    p_image_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_image public.product_images%ROWTYPE;
    v_next_primary_id UUID;
BEGIN
    IF NOT public.fn_product_catalog_access(
        p_actor_user_id, p_business_id, TRUE
    ) THEN
        RAISE EXCEPTION 'Super Admin or business Owner access is required'
            USING ERRCODE = '42501';
    END IF;
    PERFORM 1
    FROM public.products AS p
    WHERE p.id = p_product_id
      AND p.business_id = p_business_id
      AND p.deleted_at IS NULL
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Product was not found' USING ERRCODE = 'P0002';
    END IF;

    SELECT pi.*
      INTO v_image
    FROM public.product_images AS pi
    WHERE pi.id = p_image_id
      AND pi.product_id = p_product_id
      AND pi.business_id = p_business_id
      AND pi.deleted_at IS NULL
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Product image was not found' USING ERRCODE = 'P0002';
    END IF;

    UPDATE public.product_images AS pi
    SET deleted_at = NOW(),
        updated_at = NOW(),
        updated_by = p_actor_user_id,
        is_primary = FALSE
    WHERE pi.id = p_image_id;

    IF v_image.is_primary THEN
        SELECT pi.id
          INTO v_next_primary_id
        FROM public.product_images AS pi
        WHERE pi.business_id = p_business_id
          AND pi.product_id = p_product_id
          AND pi.deleted_at IS NULL
        ORDER BY pi.sort_order, pi.created_at, pi.id
        LIMIT 1;

        IF v_next_primary_id IS NOT NULL THEN
            UPDATE public.product_images AS pi
            SET is_primary = (pi.id = v_next_primary_id)
            WHERE pi.business_id = p_business_id
              AND pi.product_id = p_product_id
              AND pi.deleted_at IS NULL;
        END IF;
    END IF;

    INSERT INTO public.audit_logs (
        business_id, user_id, action, table_name, record_id, old_values, new_values
    )
    VALUES (
        p_business_id,
        p_actor_user_id,
        'PRODUCT_IMAGE_DELETED',
        'product_images',
        p_image_id,
        JSONB_BUILD_OBJECT(
            'product_id', p_product_id,
            'alt_text', v_image.alt_text,
            'is_primary', v_image.is_primary
        ),
        JSONB_BUILD_OBJECT('deleted', TRUE)
    );

    RETURN JSONB_BUILD_OBJECT('id', p_image_id, 'deleted', TRUE);
END;
$function$;

ALTER FUNCTION public.fn_business_product_image_delete(UUID, UUID, UUID, UUID)
    OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_business_product_image_delete(UUID, UUID, UUID, UUID)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_business_product_image_delete(UUID, UUID, UUID, UUID)
    TO nokshighor_app;

COMMIT;
