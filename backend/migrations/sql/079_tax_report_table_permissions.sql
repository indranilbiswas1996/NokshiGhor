BEGIN;

GRANT SELECT ON public.sale_item_tax_details TO nokshighor_tax_writer;
GRANT SELECT ON public.sales TO nokshighor_tax_writer;
GRANT SELECT ON public.warehouses TO nokshighor_tax_writer;

ALTER FUNCTION public.fn_tax_sales_report(UUID,UUID,UUID) OWNER TO nokshighor_tax_writer;
REVOKE ALL ON FUNCTION public.fn_tax_sales_report(UUID,UUID,UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_tax_sales_report(UUID,UUID,UUID) TO nokshighor_app;

COMMIT;
