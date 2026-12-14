BEGIN;

CREATE OR REPLACE FUNCTION public.fn_business_product_image_set_primary(
    p_actor_user_id UUID,
    p_business_id UUID,
    p_product_id UUID,
    p_image_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_current_primary_id UUID;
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

    PERFORM 1
    FROM public.product_images AS pi
    WHERE pi.id = p_image_id
      AND pi.business_id = p_business_id
      AND pi.product_id = p_product_id
      AND pi.deleted_at IS NULL
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Product image was not found' USING ERRCODE = 'P0002';
    END IF;

    SELECT pi.id
      INTO v_current_primary_id
    FROM public.product_images AS pi
    WHERE pi.business_id = p_business_id
      AND pi.product_id = p_product_id
      AND pi.deleted_at IS NULL
      AND pi.is_primary = TRUE;

    IF v_current_primary_id IS DISTINCT FROM p_image_id THEN
        UPDATE public.product_images AS pi
        SET is_primary = FALSE,
            updated_at = NOW(),
            updated_by = p_actor_user_id
        WHERE pi.business_id = p_business_id
          AND pi.product_id = p_product_id
          AND pi.deleted_at IS NULL
          AND pi.is_primary = TRUE;

        UPDATE public.product_images AS pi
        SET is_primary = TRUE,
            updated_at = NOW(),
            updated_by = p_actor_user_id
        WHERE pi.id = p_image_id;

        INSERT INTO public.audit_logs (
            business_id, user_id, action, table_name, record_id, old_values, new_values
        )
        VALUES (
            p_business_id,
            p_actor_user_id,
            'PRODUCT_IMAGE_PRIMARY_UPDATED',
            'product_images',
            p_image_id,
            JSONB_BUILD_OBJECT('primary_image_id', v_current_primary_id),
            JSONB_BUILD_OBJECT('primary_image_id', p_image_id)
        );
    END IF;

    RETURN TRUE;
END;
$function$;

ALTER FUNCTION public.fn_business_product_image_set_primary(UUID, UUID, UUID, UUID)
    OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_business_product_image_set_primary(UUID, UUID, UUID, UUID)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_business_product_image_set_primary(UUID, UUID, UUID, UUID)
    TO nokshighor_app;

COMMIT;
