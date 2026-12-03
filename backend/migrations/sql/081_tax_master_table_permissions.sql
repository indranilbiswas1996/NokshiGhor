BEGIN;

GRANT SELECT ON public.tax_types TO nokshighor_tax_writer;
GRANT SELECT ON public.tax_components TO nokshighor_tax_writer;
GRANT SELECT ON public.tax_profiles TO nokshighor_tax_writer;
GRANT SELECT ON public.tax_profile_versions TO nokshighor_tax_writer;
GRANT SELECT ON public.tax_profile_version_components TO nokshighor_tax_writer;
GRANT SELECT ON public.business_tax_settings TO nokshighor_tax_writer;

ALTER FUNCTION public.fn_list_tax_types(UUID,UUID) OWNER TO nokshighor_tax_writer;
ALTER FUNCTION public.fn_list_tax_components(UUID,UUID) OWNER TO nokshighor_tax_writer;
ALTER FUNCTION public.fn_list_tax_profiles(UUID,UUID) OWNER TO nokshighor_tax_writer;
ALTER FUNCTION public.fn_get_business_tax_settings(UUID,UUID) OWNER TO nokshighor_tax_writer;

REVOKE ALL ON FUNCTION public.fn_list_tax_types(UUID,UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_list_tax_components(UUID,UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_list_tax_profiles(UUID,UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_get_business_tax_settings(UUID,UUID) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.fn_list_tax_types(UUID,UUID) TO nokshighor_app;
GRANT EXECUTE ON FUNCTION public.fn_list_tax_components(UUID,UUID) TO nokshighor_app;
GRANT EXECUTE ON FUNCTION public.fn_list_tax_profiles(UUID,UUID) TO nokshighor_app;
GRANT EXECUTE ON FUNCTION public.fn_get_business_tax_settings(UUID,UUID) TO nokshighor_app;

COMMIT;
