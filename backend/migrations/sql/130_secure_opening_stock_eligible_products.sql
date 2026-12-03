BEGIN;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_roles
        WHERE rolname = 'nokshighor_opening_stock_reference_reader'
    ) THEN
        CREATE ROLE nokshighor_opening_stock_reference_reader
            NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
            NOREPLICATION NOBYPASSRLS NOINHERIT;
    END IF;
END;
$$;

GRANT USAGE ON SCHEMA public
TO nokshighor_opening_stock_reference_reader;
GRANT CREATE ON SCHEMA public
TO nokshighor_opening_stock_reference_reader;

GRANT SELECT (id, business_id, branch_id, is_active, deleted_at)
ON public.warehouses
TO nokshighor_opening_stock_reference_reader;
GRANT SELECT (id, business_id, is_active)
ON public.branches
TO nokshighor_opening_stock_reference_reader;
GRANT SELECT (
    id, business_id, unit_id, product_name, product_type, sku,
    purchase_price, track_inventory, is_active, deleted_at
)
ON public.products
TO nokshighor_opening_stock_reference_reader;
GRANT SELECT (id, unit_name, unit_symbol, decimal_places, is_active)
ON public.units
TO nokshighor_opening_stock_reference_reader;
GRANT SELECT (business_id, unit_id)
ON public.business_unit_access
TO nokshighor_opening_stock_reference_reader;
GRANT SELECT (business_id, warehouse_id, product_id)
ON public.stock_ledger
TO nokshighor_opening_stock_reference_reader;

GRANT EXECUTE ON FUNCTION public.fn_product_catalog_access(UUID, UUID, BOOLEAN)
TO nokshighor_opening_stock_reference_reader;
GRANT EXECUTE ON FUNCTION public.fn_is_super_admin(UUID)
TO nokshighor_opening_stock_reference_reader;
GRANT EXECUTE ON FUNCTION public.fn_validate_branch_context(UUID, UUID, UUID, UUID)
TO nokshighor_opening_stock_reference_reader;

CREATE OR REPLACE FUNCTION public.fn_opening_stock_eligible_products(
    p_actor_user_id UUID,
    p_business_id UUID,
    p_warehouse_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_is_super_admin BOOLEAN;
    v_branch_id UUID;
    v_result JSONB;
BEGIN
    IF NOT public.fn_product_catalog_access(
        p_actor_user_id, p_business_id, TRUE
    ) THEN
        RAISE EXCEPTION 'Opening stock access is not allowed'
            USING ERRCODE = '42501';
    END IF;

    SELECT w.branch_id
    INTO v_branch_id
    FROM public.warehouses w
    WHERE w.id = p_warehouse_id
      AND w.business_id = p_business_id
      AND w.is_active
      AND w.deleted_at IS NULL;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Active warehouse not found'
            USING ERRCODE = 'P0001';
    END IF;

    v_is_super_admin := public.fn_is_super_admin(p_actor_user_id);

    IF v_is_super_admin THEN
        IF NOT EXISTS (
            SELECT 1
            FROM public.branches br
            WHERE br.id = v_branch_id
              AND br.business_id = p_business_id
              AND br.is_active
        ) THEN
            RAISE EXCEPTION 'Active branch not found'
                USING ERRCODE = 'P0001';
        END IF;
    ELSE
        PERFORM public.fn_validate_branch_context(
            p_business_id,
            p_actor_user_id,
            v_branch_id,
            p_warehouse_id
        );
    END IF;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'id', p.id,
                'product_name', p.product_name,
                'sku', p.sku,
                'unit_id', u.id,
                'unit_name', u.unit_name,
                'unit_symbol', u.unit_symbol,
                'decimal_places', u.decimal_places,
                'purchase_price', p.purchase_price
            )
            ORDER BY LOWER(p.product_name), p.id
        ),
        '[]'::JSONB
    )
    INTO v_result
    FROM public.products p
    JOIN public.units u ON u.id = p.unit_id
    JOIN public.business_unit_access bua
      ON bua.business_id = p.business_id
     AND bua.unit_id = p.unit_id
    WHERE p.business_id = p_business_id
      AND p.product_type = 'goods'
      AND p.track_inventory
      AND p.is_active
      AND p.deleted_at IS NULL
      AND u.is_active
      AND NOT EXISTS (
          SELECT 1
          FROM public.stock_ledger sl
          WHERE sl.business_id = p_business_id
            AND sl.warehouse_id = p_warehouse_id
            AND sl.product_id = p.id
      );

    RETURN jsonb_build_object('products', v_result);
END;
$function$;

ALTER FUNCTION public.fn_opening_stock_eligible_products(UUID, UUID, UUID)
OWNER TO nokshighor_opening_stock_reference_reader;
REVOKE ALL ON FUNCTION public.fn_opening_stock_eligible_products(UUID, UUID, UUID)
FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_opening_stock_eligible_products(UUID, UUID, UUID)
TO nokshighor_app;

REVOKE CREATE ON SCHEMA public
FROM nokshighor_opening_stock_reference_reader;

COMMENT ON FUNCTION public.fn_opening_stock_eligible_products(UUID, UUID, UUID)
IS 'Returns active inventory products that have no stock movement in an authorized warehouse, for opening stock entry.';

COMMIT;
