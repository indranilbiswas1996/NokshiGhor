BEGIN;

CREATE OR REPLACE FUNCTION public.fn_products_generate_sku()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_next_sku_number NUMERIC;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        NEW.sku := OLD.sku;
        RETURN NEW;
    END IF;

    IF NULLIF(BTRIM(NEW.sku), '') IS NOT NULL
       AND UPPER(BTRIM(NEW.sku)) <> 'SKU-AUTO'
    THEN
        NEW.sku := BTRIM(NEW.sku);
        RETURN NEW;
    END IF;

    PERFORM pg_advisory_xact_lock(
        hashtextextended(NEW.business_id::TEXT, 0::BIGINT)
    );

    SELECT COALESCE(
        MAX(SUBSTRING(UPPER(product.sku) FROM '^SKU-([0-9]+)$')::NUMERIC),
        0
    ) + 1
      INTO v_next_sku_number
    FROM public.products AS product
    WHERE product.business_id = NEW.business_id
      AND product.deleted_at IS NULL
      AND UPPER(product.sku) ~ '^SKU-[0-9]+$';

    NEW.sku := 'SKU-' || LPAD(v_next_sku_number::TEXT, 6, '0');
    RETURN NEW;
END;
$function$;

ALTER FUNCTION public.fn_products_generate_sku()
    OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_products_generate_sku() FROM PUBLIC;

COMMIT;
