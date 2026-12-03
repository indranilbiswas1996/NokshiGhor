BEGIN;

GRANT SELECT (credit_limit, credit_days)
    ON public.customers TO nokshighor_sales_reference_reader;
GRANT SELECT (party_type, gstin)
    ON public.parties TO nokshighor_sales_reference_reader;

COMMIT;