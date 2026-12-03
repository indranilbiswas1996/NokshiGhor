BEGIN;

GRANT SELECT, UPDATE ON public.sale_items TO nokshighor_tax_writer;
GRANT SELECT, UPDATE ON public.sales TO nokshighor_tax_writer;
GRANT SELECT ON public.products TO nokshighor_tax_writer;
GRANT INSERT, SELECT ON public.sale_item_tax_details TO nokshighor_tax_writer;
GRANT SELECT ON public.categories TO nokshighor_tax_writer;

ALTER FUNCTION public.fn_apply_sale_tax_snapshots(UUID,UUID,UUID) OWNER TO nokshighor_tax_writer;
REVOKE ALL ON FUNCTION public.fn_apply_sale_tax_snapshots(UUID,UUID,UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_apply_sale_tax_snapshots(UUID,UUID,UUID) TO nokshighor_app;

COMMIT;
