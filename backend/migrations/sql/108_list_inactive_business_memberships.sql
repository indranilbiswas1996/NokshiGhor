BEGIN;

CREATE OR REPLACE FUNCTION public.fn_auth_user_businesses_for_selection(
    p_user_id UUID
)
RETURNS TABLE (
    business_id UUID,
    business_name VARCHAR,
    business_type VARCHAR,
    business_status VARCHAR,
    role_name VARCHAR
)
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT
        b.id,
        b.business_name,
        b.business_type,
        b.status,
        r.role_name
    FROM public.business_users AS bu
    JOIN public.businesses AS b
      ON b.id = bu.business_id
    JOIN public.roles AS r
      ON r.id = bu.role_id
     AND r.business_id = bu.business_id
    WHERE bu.user_id = p_user_id
      AND bu.status = 'active'
      AND b.deleted_at IS NULL
    ORDER BY b.business_name;
$$;

ALTER FUNCTION public.fn_auth_user_businesses_for_selection(UUID)
OWNER TO nokshighor_business_reader;

REVOKE ALL ON FUNCTION public.fn_auth_user_businesses_for_selection(UUID)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.fn_auth_user_businesses_for_selection(UUID)
TO nokshighor_app;

COMMIT;
