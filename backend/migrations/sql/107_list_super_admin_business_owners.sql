BEGIN;

CREATE OR REPLACE FUNCTION public.fn_owner_list(
    p_business_id UUID,
    p_actor_user_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_result JSONB;
BEGIN
    IF NOT public.fn_business_owner_or_super_admin_access(
        p_business_id, p_actor_user_id
    ) THEN
        RAISE EXCEPTION 'Active Owner or Super Admin access is required';
    END IF;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'membership_id', bu.id,
                'user_id', u.id,
                'full_name', u.full_name,
                'email', u.email,
                'phone', u.phone,
                'profile_picture', u.profile_picture,
                'status', bu.status,
                'created_at', bu.created_at,
                'updated_at', bu.updated_at
            )
            ORDER BY u.full_name
        ),
        '[]'::JSONB
    )
    INTO v_result
    FROM public.business_users bu
    JOIN public.users u ON u.id = bu.user_id
    JOIN public.roles r
      ON r.id = bu.role_id
     AND r.business_id = bu.business_id
    WHERE bu.business_id = p_business_id
      AND LOWER(r.role_name) = 'owner';

    RETURN v_result;
END;
$$;

COMMIT;
