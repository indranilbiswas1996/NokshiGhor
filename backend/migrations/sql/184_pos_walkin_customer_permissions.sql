BEGIN;

GRANT SELECT (id, business_id, party_id, created_at, deleted_at)
    ON public.customers TO nokshighor_sales_writer;
GRANT UPDATE (deleted_at, updated_at, updated_by)
    ON public.customers TO nokshighor_sales_writer;

COMMIT;
