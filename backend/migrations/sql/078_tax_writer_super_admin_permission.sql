BEGIN;

GRANT EXECUTE ON FUNCTION public.fn_is_super_admin(UUID) TO nokshighor_tax_writer;

ALTER FUNCTION public.fn_tax_assert_manage(UUID,UUID) OWNER TO nokshighor_tax_writer;
ALTER FUNCTION public.fn_tax_assert_view(UUID,UUID) OWNER TO nokshighor_tax_writer;

REVOKE ALL ON FUNCTION public.fn_tax_assert_manage(UUID,UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_tax_assert_view(UUID,UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_tax_assert_manage(UUID,UUID) TO nokshighor_app;
GRANT EXECUTE ON FUNCTION public.fn_tax_assert_view(UUID,UUID) TO nokshighor_app;

COMMIT;
