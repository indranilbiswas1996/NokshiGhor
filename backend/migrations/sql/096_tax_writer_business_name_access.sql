BEGIN;

GRANT SELECT (business_name)
ON public.businesses
TO nokshighor_tax_writer;

COMMIT;
