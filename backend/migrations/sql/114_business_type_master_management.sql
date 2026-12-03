BEGIN;

GRANT SELECT ON public.business_types TO nokshighor_super_admin_manager;
GRANT INSERT (code, name, display_order, is_active)
    ON public.business_types TO nokshighor_super_admin_manager;
GRANT UPDATE (name, is_active)
    ON public.business_types TO nokshighor_super_admin_manager;

CREATE OR REPLACE FUNCTION public.fn_super_admin_business_type_admin_list(
    p_actor_user_id UUID
)
RETURNS TABLE (
    code VARCHAR(40),
    name VARCHAR(100),
    display_order INTEGER,
    is_active BOOLEAN,
    business_count BIGINT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
BEGIN
    IF NOT public.fn_is_super_admin(p_actor_user_id) THEN
        RAISE EXCEPTION 'Super Admin access is required';
    END IF;

    RETURN QUERY
    SELECT
        bt.code,
        bt.name,
        bt.display_order,
        bt.is_active,
        (
            SELECT COUNT(*)::BIGINT
            FROM public.businesses b
            WHERE b.business_type = bt.code
        )
    FROM public.business_types bt
    ORDER BY bt.display_order, bt.name;
END;
$function$;

ALTER FUNCTION public.fn_super_admin_business_type_admin_list(UUID)
    OWNER TO nokshighor_super_admin_manager;

REVOKE ALL ON FUNCTION public.fn_super_admin_business_type_admin_list(UUID)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_super_admin_business_type_admin_list(UUID)
    TO nokshighor_app;

CREATE OR REPLACE FUNCTION public.fn_super_admin_business_type_create(
    p_actor_user_id UUID,
    p_code VARCHAR,
    p_name VARCHAR
)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_code VARCHAR(40) := LOWER(BTRIM(p_code));
    v_name VARCHAR(100) := BTRIM(p_name);
    v_display_order INTEGER;
BEGIN
    IF NOT public.fn_is_super_admin(p_actor_user_id) THEN
        RAISE EXCEPTION 'Super Admin access is required';
    END IF;

    IF v_name IS NULL OR v_name = '' THEN
        RAISE EXCEPTION 'Business type name is required';
    END IF;

    IF v_code IS NULL OR v_code !~ '^[a-z0-9][a-z0-9_-]{0,39}$' THEN
        RAISE EXCEPTION 'Business type code must use 1 to 40 lowercase letters, numbers, underscores, or hyphens';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.business_types bt
        WHERE bt.code = v_code
           OR LOWER(BTRIM(bt.name)) = LOWER(v_name)
    ) THEN
        RAISE EXCEPTION 'Business type code or name already exists';
    END IF;

    SELECT COALESCE(MAX(bt.display_order), 0) + 1
    INTO v_display_order
    FROM public.business_types bt;

    INSERT INTO public.business_types (code, name, display_order, is_active)
    VALUES (v_code, v_name, v_display_order, TRUE);

    INSERT INTO public.audit_logs (
        user_id, action, table_name, old_values, new_values
    )
    VALUES (
        p_actor_user_id, 'BUSINESS_TYPE_CREATED', 'business_types', NULL,
        jsonb_build_object(
            'code', v_code,
            'name', v_name,
            'is_active', TRUE
        )
    );

    RETURN jsonb_build_object(
        'code', v_code,
        'name', v_name,
        'display_order', v_display_order,
        'is_active', TRUE,
        'business_count', 0
    );
END;
$function$;

ALTER FUNCTION public.fn_super_admin_business_type_create(UUID, VARCHAR, VARCHAR)
    OWNER TO nokshighor_super_admin_manager;

REVOKE ALL ON FUNCTION public.fn_super_admin_business_type_create(UUID, VARCHAR, VARCHAR)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_super_admin_business_type_create(UUID, VARCHAR, VARCHAR)
    TO nokshighor_app;

CREATE OR REPLACE FUNCTION public.fn_super_admin_business_type_update(
    p_actor_user_id UUID,
    p_code VARCHAR,
    p_name VARCHAR
)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_old_name VARCHAR(100);
    v_name VARCHAR(100) := BTRIM(p_name);
    v_display_order INTEGER;
    v_is_active BOOLEAN;
    v_business_count BIGINT;
BEGIN
    IF NOT public.fn_is_super_admin(p_actor_user_id) THEN
        RAISE EXCEPTION 'Super Admin access is required';
    END IF;

    IF v_name IS NULL OR v_name = '' THEN
        RAISE EXCEPTION 'Business type name is required';
    END IF;

    SELECT bt.name, bt.display_order, bt.is_active
    INTO v_old_name, v_display_order, v_is_active
    FROM public.business_types bt
    WHERE bt.code = p_code
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Business type was not found';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.business_types bt
        WHERE bt.code <> p_code
          AND LOWER(BTRIM(bt.name)) = LOWER(v_name)
    ) THEN
        RAISE EXCEPTION 'Business type name already exists';
    END IF;

    UPDATE public.business_types
    SET name = v_name
    WHERE code = p_code;

    SELECT COUNT(*)::BIGINT
    INTO v_business_count
    FROM public.businesses b
    WHERE b.business_type = p_code;

    INSERT INTO public.audit_logs (
        user_id, action, table_name, old_values, new_values
    )
    VALUES (
        p_actor_user_id, 'BUSINESS_TYPE_UPDATED', 'business_types',
        jsonb_build_object('code', p_code, 'name', v_old_name),
        jsonb_build_object('code', p_code, 'name', v_name)
    );

    RETURN jsonb_build_object(
        'code', p_code,
        'name', v_name,
        'display_order', v_display_order,
        'is_active', v_is_active,
        'business_count', v_business_count
    );
END;
$function$;

ALTER FUNCTION public.fn_super_admin_business_type_update(UUID, VARCHAR, VARCHAR)
    OWNER TO nokshighor_super_admin_manager;

REVOKE ALL ON FUNCTION public.fn_super_admin_business_type_update(UUID, VARCHAR, VARCHAR)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_super_admin_business_type_update(UUID, VARCHAR, VARCHAR)
    TO nokshighor_app;

CREATE OR REPLACE FUNCTION public.fn_super_admin_business_type_set_active(
    p_actor_user_id UUID,
    p_code VARCHAR,
    p_is_active BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_name VARCHAR(100);
    v_display_order INTEGER;
    v_old_is_active BOOLEAN;
    v_business_count BIGINT;
BEGIN
    IF NOT public.fn_is_super_admin(p_actor_user_id) THEN
        RAISE EXCEPTION 'Super Admin access is required';
    END IF;

    SELECT bt.name, bt.display_order, bt.is_active
    INTO v_name, v_display_order, v_old_is_active
    FROM public.business_types bt
    WHERE bt.code = p_code
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Business type was not found';
    END IF;

    SELECT COUNT(*)::BIGINT
    INTO v_business_count
    FROM public.businesses b
    WHERE b.business_type = p_code;

    UPDATE public.business_types
    SET is_active = p_is_active
    WHERE code = p_code;

    INSERT INTO public.audit_logs (
        user_id, action, table_name, old_values, new_values
    )
    VALUES (
        p_actor_user_id, 'BUSINESS_TYPE_STATUS', 'business_types',
        jsonb_build_object(
            'code', p_code,
            'name', v_name,
            'is_active', v_old_is_active
        ),
        jsonb_build_object(
            'code', p_code,
            'name', v_name,
            'display_order', v_display_order,
            'is_active', p_is_active,
            'business_count', v_business_count
        )
    );

    RETURN jsonb_build_object(
        'code', p_code,
        'name', v_name,
        'display_order', v_display_order,
        'is_active', p_is_active,
        'business_count', v_business_count
    );
END;
$function$;

ALTER FUNCTION public.fn_super_admin_business_type_set_active(UUID, VARCHAR, BOOLEAN)
    OWNER TO nokshighor_super_admin_manager;

REVOKE ALL ON FUNCTION public.fn_super_admin_business_type_set_active(UUID, VARCHAR, BOOLEAN)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_super_admin_business_type_set_active(UUID, VARCHAR, BOOLEAN)
    TO nokshighor_app;

COMMIT;
