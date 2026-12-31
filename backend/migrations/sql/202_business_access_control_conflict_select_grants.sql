BEGIN;

GRANT SELECT (updated_at, updated_by)
ON public.business_role_permission_overrides TO nokshighor_permission_reader;

COMMIT;
