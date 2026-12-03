BEGIN;

GRANT SELECT (
    id, unit_code, unit_name, unit_symbol, decimal_places, is_active, business_id
)
ON public.units
TO nokshighor_super_admin_manager;

GRANT INSERT (
    unit_code, unit_name, unit_symbol, decimal_places, is_active, created_by
)
ON public.units
TO nokshighor_super_admin_manager;

GRANT UPDATE (
    unit_name, unit_symbol, decimal_places, is_active, updated_at, updated_by
)
ON public.units
TO nokshighor_super_admin_manager;

CREATE OR REPLACE FUNCTION public.fn_super_admin_product_unit_list(
    p_actor_user_id UUID
)
RETURNS TABLE (
    id UUID,
    unit_code VARCHAR(30),
    unit_name VARCHAR(80),
    unit_symbol VARCHAR(20),
    decimal_places SMALLINT,
    is_active BOOLEAN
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
    SELECT u.id, u.unit_code, u.unit_name, u.unit_symbol, u.decimal_places, u.is_active
    FROM public.units AS u
    WHERE u.business_id IS NULL
    ORDER BY LOWER(u.unit_name), LOWER(u.unit_code);
END;
$function$;

ALTER FUNCTION public.fn_super_admin_product_unit_list(UUID)
    OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_super_admin_product_unit_list(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_super_admin_product_unit_list(UUID)
    TO nokshighor_app;

CREATE OR REPLACE FUNCTION public.fn_business_active_product_unit_list(
    p_actor_user_id UUID,
    p_business_id UUID
)
RETURNS TABLE (
    id UUID,
    unit_code VARCHAR(30),
    unit_name VARCHAR(80),
    unit_symbol VARCHAR(20),
    decimal_places SMALLINT,
    is_active BOOLEAN
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
BEGIN
    IF p_actor_user_id IS NULL OR p_business_id IS NULL OR NOT EXISTS (
        SELECT 1
        FROM public.business_users AS bu
        JOIN public.roles AS r ON r.id = bu.role_id
        JOIN public.businesses AS b ON b.id = bu.business_id
        WHERE bu.user_id = p_actor_user_id
          AND bu.business_id = p_business_id
          AND bu.status = 'active'
          AND LOWER(BTRIM(r.role_name)) IN ('owner', 'admin')
          AND b.status = 'active'
          AND b.deleted_at IS NULL
    ) THEN
        RAISE EXCEPTION 'Active Owner or Admin membership is required';
    END IF;

    RETURN QUERY
    SELECT u.id, u.unit_code, u.unit_name, u.unit_symbol, u.decimal_places, u.is_active
    FROM public.business_unit_access AS bua
    JOIN public.units AS u ON u.id = bua.unit_id
    WHERE bua.business_id = p_business_id
      AND u.is_active
      AND (u.business_id IS NULL OR u.business_id = p_business_id)
    ORDER BY LOWER(u.unit_name), LOWER(u.unit_code);
END;
$function$;

ALTER FUNCTION public.fn_business_active_product_unit_list(UUID, UUID)
    OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_business_active_product_unit_list(UUID, UUID)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_business_active_product_unit_list(UUID, UUID)
    TO nokshighor_app;

CREATE OR REPLACE FUNCTION public.fn_super_admin_product_unit_create(
    p_actor_user_id UUID,
    p_unit_code VARCHAR,
    p_unit_name VARCHAR,
    p_unit_symbol VARCHAR,
    p_decimal_places SMALLINT
)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_code VARCHAR(30) := UPPER(BTRIM(p_unit_code));
    v_name VARCHAR(80) := BTRIM(p_unit_name);
    v_symbol VARCHAR(20) := BTRIM(p_unit_symbol);
    v_id UUID;
BEGIN
    IF NOT public.fn_is_super_admin(p_actor_user_id) THEN
        RAISE EXCEPTION 'Super Admin access is required';
    END IF;

    IF v_code IS NULL OR v_code !~ '^[A-Z0-9][A-Z0-9_-]{0,29}$' THEN
        RAISE EXCEPTION 'Unit code must use 1 to 30 letters, numbers, underscores, or hyphens';
    END IF;
    IF v_name IS NULL OR v_name = '' OR LENGTH(v_name) > 80 THEN
        RAISE EXCEPTION 'Unit name must contain 1 to 80 characters';
    END IF;
    IF v_symbol IS NULL OR v_symbol = '' OR LENGTH(v_symbol) > 20 THEN
        RAISE EXCEPTION 'Unit symbol must contain 1 to 20 characters';
    END IF;
    IF p_decimal_places IS NULL OR p_decimal_places NOT BETWEEN 0 AND 6 THEN
        RAISE EXCEPTION 'Decimal places must be between 0 and 6';
    END IF;
    IF EXISTS (
        SELECT 1
        FROM public.units AS u
        WHERE u.business_id IS NULL
          AND LOWER(u.unit_code) = LOWER(v_code)
    ) THEN
        RAISE EXCEPTION 'Unit code already exists';
    END IF;

    INSERT INTO public.units (
        unit_code, unit_name, unit_symbol, decimal_places, is_active, created_by
    )
    VALUES (
        v_code, v_name, v_symbol, p_decimal_places, TRUE, p_actor_user_id
    )
    RETURNING id INTO v_id;

    INSERT INTO public.audit_logs (
        user_id, action, table_name, record_id, old_values, new_values
    )
    VALUES (
        p_actor_user_id, 'PRODUCT_UNIT_CREATED', 'units', v_id, NULL,
        jsonb_build_object(
            'unit_code', v_code,
            'unit_name', v_name,
            'unit_symbol', v_symbol,
            'decimal_places', p_decimal_places,
            'is_active', TRUE
        )
    );

    RETURN jsonb_build_object(
        'id', v_id,
        'unit_code', v_code,
        'unit_name', v_name,
        'unit_symbol', v_symbol,
        'decimal_places', p_decimal_places,
        'is_active', TRUE
    );
END;
$function$;

ALTER FUNCTION public.fn_super_admin_product_unit_create(UUID, VARCHAR, VARCHAR, VARCHAR, SMALLINT)
    OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_super_admin_product_unit_create(UUID, VARCHAR, VARCHAR, VARCHAR, SMALLINT)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_super_admin_product_unit_create(UUID, VARCHAR, VARCHAR, VARCHAR, SMALLINT)
    TO nokshighor_app;

CREATE OR REPLACE FUNCTION public.fn_super_admin_product_unit_update(
    p_actor_user_id UUID,
    p_unit_id UUID,
    p_unit_name VARCHAR,
    p_unit_symbol VARCHAR,
    p_decimal_places SMALLINT
)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_name VARCHAR(80) := BTRIM(p_unit_name);
    v_symbol VARCHAR(20) := BTRIM(p_unit_symbol);
    v_code VARCHAR(30);
    v_old_name VARCHAR(80);
    v_old_symbol VARCHAR(20);
    v_old_decimal_places SMALLINT;
    v_is_active BOOLEAN;
BEGIN
    IF NOT public.fn_is_super_admin(p_actor_user_id) THEN
        RAISE EXCEPTION 'Super Admin access is required';
    END IF;

    IF v_name IS NULL OR v_name = '' OR LENGTH(v_name) > 80 THEN
        RAISE EXCEPTION 'Unit name must contain 1 to 80 characters';
    END IF;
    IF v_symbol IS NULL OR v_symbol = '' OR LENGTH(v_symbol) > 20 THEN
        RAISE EXCEPTION 'Unit symbol must contain 1 to 20 characters';
    END IF;
    IF p_decimal_places IS NULL OR p_decimal_places NOT BETWEEN 0 AND 6 THEN
        RAISE EXCEPTION 'Decimal places must be between 0 and 6';
    END IF;

    SELECT u.unit_code, u.unit_name, u.unit_symbol, u.decimal_places, u.is_active
    INTO v_code, v_old_name, v_old_symbol, v_old_decimal_places, v_is_active
    FROM public.units AS u
    WHERE u.id = p_unit_id
      AND u.business_id IS NULL
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Product unit was not found';
    END IF;

    UPDATE public.units
    SET unit_name = v_name,
        unit_symbol = v_symbol,
        decimal_places = p_decimal_places,
        updated_at = CURRENT_TIMESTAMP,
        updated_by = p_actor_user_id
    WHERE id = p_unit_id;

    INSERT INTO public.audit_logs (
        user_id, action, table_name, record_id, old_values, new_values
    )
    VALUES (
        p_actor_user_id, 'PRODUCT_UNIT_UPDATED', 'units', p_unit_id,
        jsonb_build_object(
            'unit_code', v_code,
            'unit_name', v_old_name,
            'unit_symbol', v_old_symbol,
            'decimal_places', v_old_decimal_places
        ),
        jsonb_build_object(
            'unit_code', v_code,
            'unit_name', v_name,
            'unit_symbol', v_symbol,
            'decimal_places', p_decimal_places,
            'is_active', v_is_active
        )
    );

    RETURN jsonb_build_object(
        'id', p_unit_id,
        'unit_code', v_code,
        'unit_name', v_name,
        'unit_symbol', v_symbol,
        'decimal_places', p_decimal_places,
        'is_active', v_is_active
    );
END;
$function$;

ALTER FUNCTION public.fn_super_admin_product_unit_update(UUID, UUID, VARCHAR, VARCHAR, SMALLINT)
    OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_super_admin_product_unit_update(UUID, UUID, VARCHAR, VARCHAR, SMALLINT)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_super_admin_product_unit_update(UUID, UUID, VARCHAR, VARCHAR, SMALLINT)
    TO nokshighor_app;

CREATE OR REPLACE FUNCTION public.fn_super_admin_product_unit_set_active(
    p_actor_user_id UUID,
    p_unit_id UUID,
    p_is_active BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_code VARCHAR(30);
    v_name VARCHAR(80);
    v_symbol VARCHAR(20);
    v_decimal_places SMALLINT;
    v_old_is_active BOOLEAN;
BEGIN
    IF NOT public.fn_is_super_admin(p_actor_user_id) THEN
        RAISE EXCEPTION 'Super Admin access is required';
    END IF;
    IF p_is_active IS NULL THEN
        RAISE EXCEPTION 'Unit status is required';
    END IF;

    SELECT u.unit_code, u.unit_name, u.unit_symbol, u.decimal_places, u.is_active
    INTO v_code, v_name, v_symbol, v_decimal_places, v_old_is_active
    FROM public.units AS u
    WHERE u.id = p_unit_id
      AND u.business_id IS NULL
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Product unit was not found';
    END IF;

    IF v_old_is_active IS DISTINCT FROM p_is_active THEN
        UPDATE public.units
        SET is_active = p_is_active,
            updated_at = CURRENT_TIMESTAMP,
            updated_by = p_actor_user_id
        WHERE id = p_unit_id;

        INSERT INTO public.audit_logs (
            user_id, action, table_name, record_id, old_values, new_values
        )
        VALUES (
            p_actor_user_id, 'PRODUCT_UNIT_STATUS', 'units', p_unit_id,
            jsonb_build_object(
                'unit_code', v_code,
                'unit_name', v_name,
                'is_active', v_old_is_active
            ),
            jsonb_build_object(
                'unit_code', v_code,
                'unit_name', v_name,
                'unit_symbol', v_symbol,
                'decimal_places', v_decimal_places,
                'is_active', p_is_active
            )
        );
    END IF;

    RETURN jsonb_build_object(
        'id', p_unit_id,
        'unit_code', v_code,
        'unit_name', v_name,
        'unit_symbol', v_symbol,
        'decimal_places', v_decimal_places,
        'is_active', p_is_active
    );
END;
$function$;

ALTER FUNCTION public.fn_super_admin_product_unit_set_active(UUID, UUID, BOOLEAN)
    OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_super_admin_product_unit_set_active(UUID, UUID, BOOLEAN)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_super_admin_product_unit_set_active(UUID, UUID, BOOLEAN)
    TO nokshighor_app;

COMMIT;
