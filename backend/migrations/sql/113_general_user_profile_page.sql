BEGIN;

GRANT SELECT (phone)
    ON public.users TO nokshighor_auth_reader;

GRANT EXECUTE ON FUNCTION public.fn_is_super_admin(UUID)
    TO nokshighor_owner_manager;

CREATE OR REPLACE FUNCTION public.fn_auth_user_profile_by_id(
    p_user_id UUID
)
RETURNS TABLE (
    id UUID,
    full_name VARCHAR,
    email VARCHAR,
    phone VARCHAR,
    status VARCHAR,
    profile_picture TEXT
)
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
    SELECT
        u.id,
        u.full_name,
        u.email,
        u.phone,
        u.status,
        u.profile_picture
    FROM public.users u
    WHERE u.id = p_user_id
      AND u.deleted_at IS NULL
    LIMIT 1;
$function$;

ALTER FUNCTION public.fn_auth_user_profile_by_id(UUID)
    OWNER TO nokshighor_auth_reader;

REVOKE ALL ON FUNCTION public.fn_auth_user_profile_by_id(UUID)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_auth_user_profile_by_id(UUID)
    TO nokshighor_app;

CREATE OR REPLACE FUNCTION public.fn_owner_profile_update(
    p_business_id UUID,
    p_actor_user_id UUID,
    p_full_name VARCHAR,
    p_phone VARCHAR
)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_old_values JSONB;
    v_new_values JSONB;
BEGIN
    IF NULLIF(BTRIM(p_full_name), '') IS NULL THEN
        RAISE EXCEPTION 'Full name is required';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.businesses b
        WHERE b.id = p_business_id
          AND b.status = 'active'
          AND b.deleted_at IS NULL
    ) THEN
        RAISE EXCEPTION 'Business not found or inactive';
    END IF;

    IF NOT public.fn_is_super_admin(p_actor_user_id)
       AND NOT EXISTS (
            SELECT 1
            FROM public.business_users bu
            JOIN public.roles r
              ON r.id = bu.role_id
             AND r.business_id = bu.business_id
            WHERE bu.business_id = p_business_id
              AND bu.user_id = p_actor_user_id
              AND bu.status = 'active'
       ) THEN
        RAISE EXCEPTION 'Access denied: active Business membership required';
    END IF;

    SELECT jsonb_build_object(
        'full_name', u.full_name,
        'phone', u.phone
    )
    INTO v_old_values
    FROM public.users u
    WHERE u.id = p_actor_user_id
      AND u.status = 'active'
      AND u.deleted_at IS NULL
    FOR UPDATE;

    IF v_old_values IS NULL THEN
        RAISE EXCEPTION 'Active User profile not found';
    END IF;

    UPDATE public.users
    SET full_name = BTRIM(p_full_name),
        phone = NULLIF(BTRIM(p_phone), ''),
        updated_at = CURRENT_TIMESTAMP,
        updated_by = p_actor_user_id
    WHERE id = p_actor_user_id
      AND status = 'active'
      AND deleted_at IS NULL;

    SELECT jsonb_build_object(
        'full_name', u.full_name,
        'phone', u.phone
    )
    INTO v_new_values
    FROM public.users u
    WHERE u.id = p_actor_user_id;

    INSERT INTO public.audit_logs (
        business_id, user_id, action, table_name,
        record_id, old_values, new_values
    )
    VALUES (
        p_business_id, p_actor_user_id, 'UPDATE', 'users',
        p_actor_user_id, v_old_values, v_new_values
    );

    RETURN jsonb_build_object(
        'user_id', p_actor_user_id,
        'profile', v_new_values
    );
END;
$function$;

ALTER FUNCTION public.fn_owner_profile_update(UUID, UUID, VARCHAR, VARCHAR)
    OWNER TO nokshighor_owner_manager;

CREATE OR REPLACE FUNCTION public.fn_owner_profile_picture_update(
    p_business_id UUID,
    p_actor_user_id UUID,
    p_target_user_id UUID,
    p_profile_picture TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_old_picture TEXT;
    v_new_picture TEXT;
BEGIN
    IF p_profile_picture IS NOT NULL THEN
        IF p_profile_picture !~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$'
           OR octet_length(
                decode(split_part(p_profile_picture, ',', 2), 'base64')
           ) > 51200 THEN
            RAISE EXCEPTION 'Profile picture must be a valid image no larger than 50 KB';
        END IF;
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.businesses b
        WHERE b.id = p_business_id
          AND b.status = 'active'
          AND b.deleted_at IS NULL
    ) THEN
        RAISE EXCEPTION 'Business not found or inactive';
    END IF;

    IF p_target_user_id IS DISTINCT FROM p_actor_user_id THEN
        RAISE EXCEPTION 'Users can only update their own profile picture';
    END IF;

    IF NOT public.fn_is_super_admin(p_actor_user_id)
       AND NOT EXISTS (
            SELECT 1
            FROM public.business_users bu
            JOIN public.roles r
              ON r.id = bu.role_id
             AND r.business_id = bu.business_id
            WHERE bu.business_id = p_business_id
              AND bu.user_id = p_actor_user_id
              AND bu.status = 'active'
       ) THEN
        RAISE EXCEPTION 'Access denied: active Business membership required';
    END IF;

    SELECT u.profile_picture
    INTO v_old_picture
    FROM public.users u
    WHERE u.id = p_actor_user_id
      AND u.status = 'active'
      AND u.deleted_at IS NULL
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Active User profile not found';
    END IF;

    UPDATE public.users
    SET profile_picture = p_profile_picture,
        updated_at = CURRENT_TIMESTAMP,
        updated_by = p_actor_user_id
    WHERE id = p_actor_user_id
      AND status = 'active'
      AND deleted_at IS NULL
    RETURNING profile_picture INTO v_new_picture;

    INSERT INTO public.audit_logs (
        business_id, user_id, action, table_name,
        record_id, old_values, new_values
    )
    VALUES (
        p_business_id, p_actor_user_id, 'UPDATE', 'users',
        p_actor_user_id,
        jsonb_build_object('has_profile_picture', v_old_picture IS NOT NULL),
        jsonb_build_object('has_profile_picture', v_new_picture IS NOT NULL)
    );

    RETURN jsonb_build_object(
        'user_id', p_actor_user_id,
        'profile_picture', v_new_picture
    );
END;
$function$;

ALTER FUNCTION public.fn_owner_profile_picture_update(UUID, UUID, UUID, TEXT)
    OWNER TO nokshighor_owner_manager;

COMMIT;
