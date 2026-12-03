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

    PERFORM pg_advisory_xact_lock(
        hashtextextended(NEW.business_id::TEXT, 0::BIGINT)
    );

    SELECT COALESCE(
        MAX(SUBSTRING(UPPER(p.sku) FROM '^SKU-([0-9]+)$')::NUMERIC),
        0
    ) + 1
      INTO v_next_sku_number
    FROM public.products AS p
    WHERE p.business_id = NEW.business_id
      AND p.deleted_at IS NULL
      AND UPPER(p.sku) ~ '^SKU-[0-9]+$';

    NEW.sku := 'SKU-' || LPAD(v_next_sku_number::TEXT, 6, '0');
    RETURN NEW;
END;
$function$;

ALTER FUNCTION public.fn_products_generate_sku()
    OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_products_generate_sku() FROM PUBLIC;

DROP TRIGGER IF EXISTS trg_products_generate_sku ON public.products;
CREATE TRIGGER trg_products_generate_sku
BEFORE INSERT OR UPDATE OF sku
ON public.products
FOR EACH ROW
EXECUTE FUNCTION public.fn_products_generate_sku();

COMMIT;
