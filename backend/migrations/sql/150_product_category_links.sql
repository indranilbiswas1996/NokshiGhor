BEGIN;

ALTER TABLE public.products
    ADD COLUMN catalog_category_id UUID,
    ADD COLUMN catalog_subcategory_id UUID,
    ADD CONSTRAINT fk_products_catalog_category
        FOREIGN KEY (catalog_category_id)
        REFERENCES public.product_category_master(id)
        ON DELETE RESTRICT,
    ADD CONSTRAINT fk_products_catalog_subcategory
        FOREIGN KEY (catalog_subcategory_id)
        REFERENCES public.product_subcategory_master(id)
        ON DELETE RESTRICT,
    ADD CONSTRAINT fk_products_catalog_subcategory_parent
        FOREIGN KEY (catalog_category_id, catalog_subcategory_id)
        REFERENCES public.product_subcategory_master(category_id, id)
        ON DELETE RESTRICT,
    ADD CONSTRAINT chk_products_catalog_subcategory_category
        CHECK (catalog_subcategory_id IS NULL OR catalog_category_id IS NOT NULL);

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

CREATE OR REPLACE FUNCTION public.fn_business_product_set_catalog_categories(
    p_actor_user_id UUID,
    p_business_id UUID,
    p_product_id UUID,
    p_catalog_category_id UUID,
    p_catalog_subcategory_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_product public.products%ROWTYPE;
BEGIN
    IF NOT public.fn_product_catalog_access(
        p_actor_user_id, p_business_id, TRUE
    ) THEN
        RAISE EXCEPTION 'Super Admin or business Owner access is required'
            USING ERRCODE = '42501';
    END IF;

    SELECT product.*
    INTO v_product
    FROM public.products AS product
    WHERE product.business_id = p_business_id
      AND product.id = p_product_id
      AND product.deleted_at IS NULL
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Product was not found' USING ERRCODE = 'P0002';
    END IF;

    IF p_catalog_category_id IS NOT NULL
       AND (
            v_product.catalog_category_id IS DISTINCT FROM p_catalog_category_id
            OR v_product.catalog_subcategory_id IS DISTINCT FROM p_catalog_subcategory_id
       )
       AND NOT EXISTS (
            SELECT 1
            FROM public.product_category_master AS category
            JOIN public.business_category_assignments AS assignment
              ON assignment.category_id = category.id
             AND assignment.business_id = p_business_id
            WHERE category.id = p_catalog_category_id
              AND category.is_active
       )
    THEN
        RAISE EXCEPTION 'Selected category is not active for this business'
            USING ERRCODE = 'P0001';
    END IF;

    IF p_catalog_subcategory_id IS NOT NULL
       AND v_product.catalog_subcategory_id IS DISTINCT FROM p_catalog_subcategory_id
       AND NOT EXISTS (
            SELECT 1
            FROM public.product_subcategory_master AS subcategory
            WHERE subcategory.id = p_catalog_subcategory_id
              AND subcategory.category_id = p_catalog_category_id
              AND subcategory.is_active
       )
    THEN
        RAISE EXCEPTION 'Selected sub-category is not active under this category'
            USING ERRCODE = 'P0001';
    END IF;

    UPDATE public.products
    SET catalog_category_id = p_catalog_category_id,
        catalog_subcategory_id = p_catalog_subcategory_id,
        updated_at = NOW(),
        updated_by = p_actor_user_id
    WHERE business_id = p_business_id
      AND id = p_product_id;

    IF v_product.catalog_category_id IS DISTINCT FROM p_catalog_category_id
       OR v_product.catalog_subcategory_id IS DISTINCT FROM p_catalog_subcategory_id
    THEN
        INSERT INTO public.audit_logs (
            business_id, user_id, action, table_name, record_id, old_values, new_values
        )
        VALUES (
            p_business_id,
            p_actor_user_id,
            'PRODUCT_CATEGORIES_UPDATED',
            'products',
            p_product_id,
            jsonb_build_object(
                'catalog_category_id', v_product.catalog_category_id,
                'catalog_subcategory_id', v_product.catalog_subcategory_id
            ),
            jsonb_build_object(
                'catalog_category_id', p_catalog_category_id,
                'catalog_subcategory_id', p_catalog_subcategory_id
            )
        );
    END IF;

    RETURN TRUE;
END;
$function$;

ALTER FUNCTION public.fn_business_product_set_catalog_categories(
    UUID, UUID, UUID, UUID, UUID
) OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_business_product_set_catalog_categories(
    UUID, UUID, UUID, UUID, UUID
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_business_product_set_catalog_categories(
    UUID, UUID, UUID, UUID, UUID
) TO nokshighor_app;

CREATE OR REPLACE FUNCTION public.fn_business_active_category_list(
    p_actor_user_id UUID,
    p_business_id UUID
)
RETURNS TABLE (
    category_id UUID,
    category_code VARCHAR(40),
    category_name VARCHAR(120),
    category_is_active BOOLEAN,
    subcategory_id UUID,
    subcategory_code VARCHAR(40),
    subcategory_name VARCHAR(120),
    subcategory_is_active BOOLEAN
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
BEGIN
    IF p_actor_user_id IS NULL
       OR p_business_id IS NULL
       OR NOT EXISTS (
            SELECT 1
            FROM public.businesses AS business
            WHERE business.id = p_business_id
              AND business.status = 'active'
              AND business.deleted_at IS NULL
       )
       OR (
            NOT public.fn_is_super_admin(p_actor_user_id)
            AND NOT EXISTS (
                SELECT 1
                FROM public.business_users AS business_user
                JOIN public.roles AS role ON role.id = business_user.role_id
                WHERE business_user.user_id = p_actor_user_id
                  AND business_user.business_id = p_business_id
                  AND business_user.status = 'active'
                  AND LOWER(BTRIM(role.role_name)) IN ('owner', 'branch admin')
            )
       )
    THEN
        RAISE EXCEPTION 'Active business Owner, Branch Admin, or Super Admin access is required'
            USING ERRCODE = '42501';
    END IF;

    RETURN QUERY
    SELECT category.id, category.category_code, category.category_name,
           category.is_active, subcategory.id, subcategory.subcategory_code,
           subcategory.subcategory_name, subcategory.is_active
    FROM public.business_category_assignments AS assignment
    JOIN public.product_category_master AS category
      ON category.id = assignment.category_id
    LEFT JOIN public.product_subcategory_master AS subcategory
      ON subcategory.category_id = category.id
     AND subcategory.is_active
    WHERE assignment.business_id = p_business_id
      AND category.is_active
    ORDER BY LOWER(category.category_name), LOWER(subcategory.subcategory_name);
END;
$function$;

ALTER FUNCTION public.fn_business_active_category_list(UUID, UUID)
    OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_business_active_category_list(UUID, UUID)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_business_active_category_list(UUID, UUID)
    TO nokshighor_app;

COMMIT;
