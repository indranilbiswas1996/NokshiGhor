BEGIN;

CREATE TABLE public.product_variant_master (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    variant_name VARCHAR(120) NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
    updated_at TIMESTAMPTZ,
    updated_by UUID REFERENCES public.users(id) ON DELETE SET NULL
);

CREATE UNIQUE INDEX uq_product_variant_master_name
    ON public.product_variant_master (LOWER(BTRIM(variant_name)));

CREATE TABLE public.product_variant_options (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    variant_id UUID NOT NULL
        REFERENCES public.product_variant_master(id) ON DELETE RESTRICT,
    option_name VARCHAR(120) NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
    updated_at TIMESTAMPTZ,
    updated_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
    CONSTRAINT uq_product_variant_options_id_variant
        UNIQUE (variant_id, id)
);

CREATE UNIQUE INDEX uq_product_variant_option_name
    ON public.product_variant_options (variant_id, LOWER(BTRIM(option_name)));

CREATE INDEX idx_product_variant_options_variant
    ON public.product_variant_options (variant_id);

CREATE TABLE public.business_variant_assignments (
    business_id UUID NOT NULL
        REFERENCES public.businesses(id) ON DELETE RESTRICT,
    variant_id UUID NOT NULL
        REFERENCES public.product_variant_master(id) ON DELETE RESTRICT,
    assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    assigned_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
    PRIMARY KEY (business_id, variant_id)
);

GRANT SELECT, INSERT, UPDATE, DELETE
    ON public.product_variant_master,
       public.product_variant_options,
       public.business_variant_assignments
    TO nokshighor_super_admin_manager;

CREATE OR REPLACE FUNCTION public.fn_super_admin_product_variant_list(
    p_actor_user_id UUID
)
RETURNS TABLE (
    variant_id UUID,
    variant_name VARCHAR(120),
    variant_is_active BOOLEAN,
    option_id UUID,
    option_name VARCHAR(120),
    option_is_active BOOLEAN
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
BEGIN
    IF NOT public.fn_is_super_admin(p_actor_user_id) THEN
        RAISE EXCEPTION 'Super Admin access is required' USING ERRCODE = '42501';
    END IF;

    RETURN QUERY
    SELECT v.id, v.variant_name, v.is_active, o.id, o.option_name, o.is_active
    FROM public.product_variant_master AS v
    LEFT JOIN public.product_variant_options AS o ON o.variant_id = v.id
    ORDER BY LOWER(v.variant_name), LOWER(o.option_name);
END;
$function$;

ALTER FUNCTION public.fn_super_admin_product_variant_list(UUID)
    OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_super_admin_product_variant_list(UUID)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_super_admin_product_variant_list(UUID)
    TO nokshighor_app;

CREATE OR REPLACE FUNCTION public.fn_business_active_product_variant_list(
    p_actor_user_id UUID,
    p_business_id UUID
)
RETURNS TABLE (
    variant_id UUID,
    variant_name VARCHAR(120),
    variant_is_active BOOLEAN,
    option_id UUID,
    option_name VARCHAR(120),
    option_is_active BOOLEAN
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
BEGIN
    IF p_actor_user_id IS NULL
       OR p_business_id IS NULL
       OR NOT EXISTS (
            SELECT 1
            FROM public.business_users AS bu
            JOIN public.roles AS r ON r.id = bu.role_id
            JOIN public.businesses AS b ON b.id = bu.business_id
            WHERE bu.user_id = p_actor_user_id
              AND bu.business_id = p_business_id
              AND bu.status = 'active'
              AND LOWER(BTRIM(r.role_name)) IN ('owner', 'branch admin')
              AND b.status = 'active'
              AND b.deleted_at IS NULL
       )
    THEN
        RAISE EXCEPTION 'Active Owner or Branch Admin membership is required'
            USING ERRCODE = '42501';
    END IF;

    RETURN QUERY
    SELECT v.id, v.variant_name, v.is_active, o.id, o.option_name, o.is_active
    FROM public.business_variant_assignments AS a
    JOIN public.product_variant_master AS v ON v.id = a.variant_id
    JOIN public.product_variant_options AS o
      ON o.variant_id = v.id
     AND o.is_active
    WHERE a.business_id = p_business_id
      AND v.is_active
    ORDER BY LOWER(v.variant_name), LOWER(o.option_name);
END;
$function$;

ALTER FUNCTION public.fn_business_active_product_variant_list(UUID, UUID)
    OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_business_active_product_variant_list(UUID, UUID)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_business_active_product_variant_list(UUID, UUID)
    TO nokshighor_app;

CREATE OR REPLACE FUNCTION public.fn_super_admin_product_variant_create(
    p_actor_user_id UUID,
    p_variant_name VARCHAR
)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_name VARCHAR(120) := BTRIM(p_variant_name);
    v_id UUID;
BEGIN
    IF NOT public.fn_is_super_admin(p_actor_user_id) THEN
        RAISE EXCEPTION 'Super Admin access is required' USING ERRCODE = '42501';
    END IF;
    IF v_name IS NULL OR v_name = '' THEN
        RAISE EXCEPTION 'Variant name is required';
    END IF;

    INSERT INTO public.product_variant_master (variant_name, created_by)
    VALUES (v_name, p_actor_user_id)
    RETURNING id INTO v_id;

    INSERT INTO public.audit_logs (user_id, action, table_name, record_id, new_values)
    VALUES (
        p_actor_user_id,
        'PRODUCT_VARIANT_CREATED',
        'product_variant_master',
        v_id,
        jsonb_build_object('variant_name', v_name, 'is_active', TRUE)
    );

    RETURN jsonb_build_object('id', v_id, 'variant_name', v_name, 'is_active', TRUE);
END;
$function$;

ALTER FUNCTION public.fn_super_admin_product_variant_create(UUID, VARCHAR)
    OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_super_admin_product_variant_create(UUID, VARCHAR)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_super_admin_product_variant_create(UUID, VARCHAR)
    TO nokshighor_app;

CREATE OR REPLACE FUNCTION public.fn_super_admin_product_variant_update(
    p_actor_user_id UUID,
    p_variant_id UUID,
    p_variant_name VARCHAR
)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_name VARCHAR(120) := BTRIM(p_variant_name);
    v_old_name VARCHAR(120);
    v_is_active BOOLEAN;
BEGIN
    IF NOT public.fn_is_super_admin(p_actor_user_id) THEN
        RAISE EXCEPTION 'Super Admin access is required' USING ERRCODE = '42501';
    END IF;
    IF v_name IS NULL OR v_name = '' THEN
        RAISE EXCEPTION 'Variant name is required';
    END IF;

    SELECT v.variant_name, v.is_active
    INTO v_old_name, v_is_active
    FROM public.product_variant_master AS v
    WHERE v.id = p_variant_id
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Variant was not found' USING ERRCODE = 'P0002';
    END IF;

    UPDATE public.product_variant_master
    SET variant_name = v_name,
        updated_at = CURRENT_TIMESTAMP,
        updated_by = p_actor_user_id
    WHERE id = p_variant_id;

    INSERT INTO public.audit_logs (
        user_id, action, table_name, record_id, old_values, new_values
    )
    VALUES (
        p_actor_user_id,
        'PRODUCT_VARIANT_UPDATED',
        'product_variant_master',
        p_variant_id,
        jsonb_build_object('variant_name', v_old_name),
        jsonb_build_object('variant_name', v_name, 'is_active', v_is_active)
    );

    RETURN jsonb_build_object('id', p_variant_id, 'variant_name', v_name, 'is_active', v_is_active);
END;
$function$;

ALTER FUNCTION public.fn_super_admin_product_variant_update(UUID, UUID, VARCHAR)
    OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_super_admin_product_variant_update(UUID, UUID, VARCHAR)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_super_admin_product_variant_update(UUID, UUID, VARCHAR)
    TO nokshighor_app;

CREATE OR REPLACE FUNCTION public.fn_super_admin_product_variant_set_active(
    p_actor_user_id UUID,
    p_variant_id UUID,
    p_is_active BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_name VARCHAR(120);
    v_old_is_active BOOLEAN;
BEGIN
    IF NOT public.fn_is_super_admin(p_actor_user_id) THEN
        RAISE EXCEPTION 'Super Admin access is required' USING ERRCODE = '42501';
    END IF;
    IF p_is_active IS NULL THEN
        RAISE EXCEPTION 'Variant status is required';
    END IF;

    SELECT v.variant_name, v.is_active
    INTO v_name, v_old_is_active
    FROM public.product_variant_master AS v
    WHERE v.id = p_variant_id
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Variant was not found' USING ERRCODE = 'P0002';
    END IF;

    IF v_old_is_active IS DISTINCT FROM p_is_active THEN
        UPDATE public.product_variant_master
        SET is_active = p_is_active,
            updated_at = CURRENT_TIMESTAMP,
            updated_by = p_actor_user_id
        WHERE id = p_variant_id;

        INSERT INTO public.audit_logs (
            user_id, action, table_name, record_id, old_values, new_values
        )
        VALUES (
            p_actor_user_id,
            'PRODUCT_VARIANT_STATUS',
            'product_variant_master',
            p_variant_id,
            jsonb_build_object('variant_name', v_name, 'is_active', v_old_is_active),
            jsonb_build_object('variant_name', v_name, 'is_active', p_is_active)
        );
    END IF;

    RETURN jsonb_build_object('id', p_variant_id, 'variant_name', v_name, 'is_active', p_is_active);
END;
$function$;

ALTER FUNCTION public.fn_super_admin_product_variant_set_active(UUID, UUID, BOOLEAN)
    OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_super_admin_product_variant_set_active(UUID, UUID, BOOLEAN)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_super_admin_product_variant_set_active(UUID, UUID, BOOLEAN)
    TO nokshighor_app;

CREATE OR REPLACE FUNCTION public.fn_super_admin_product_variant_option_create(
    p_actor_user_id UUID,
    p_variant_id UUID,
    p_option_name VARCHAR
)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_name VARCHAR(120) := BTRIM(p_option_name);
    v_variant_name VARCHAR(120);
    v_id UUID;
BEGIN
    IF NOT public.fn_is_super_admin(p_actor_user_id) THEN
        RAISE EXCEPTION 'Super Admin access is required' USING ERRCODE = '42501';
    END IF;
    IF v_name IS NULL OR v_name = '' THEN
        RAISE EXCEPTION 'Variant option is required';
    END IF;

    SELECT v.variant_name
    INTO v_variant_name
    FROM public.product_variant_master AS v
    WHERE v.id = p_variant_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Variant was not found' USING ERRCODE = 'P0002';
    END IF;

    INSERT INTO public.product_variant_options (variant_id, option_name, created_by)
    VALUES (p_variant_id, v_name, p_actor_user_id)
    RETURNING id INTO v_id;

    INSERT INTO public.audit_logs (user_id, action, table_name, record_id, new_values)
    VALUES (
        p_actor_user_id,
        'PRODUCT_VARIANT_OPTION_CREATED',
        'product_variant_options',
        v_id,
        jsonb_build_object(
            'variant_id', p_variant_id,
            'variant_name', v_variant_name,
            'option_name', v_name,
            'is_active', TRUE
        )
    );

    RETURN jsonb_build_object(
        'id', v_id,
        'variant_id', p_variant_id,
        'option_name', v_name,
        'is_active', TRUE
    );
END;
$function$;

ALTER FUNCTION public.fn_super_admin_product_variant_option_create(UUID, UUID, VARCHAR)
    OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_super_admin_product_variant_option_create(UUID, UUID, VARCHAR)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_super_admin_product_variant_option_create(UUID, UUID, VARCHAR)
    TO nokshighor_app;

CREATE OR REPLACE FUNCTION public.fn_super_admin_product_variant_option_update(
    p_actor_user_id UUID,
    p_option_id UUID,
    p_option_name VARCHAR
)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_name VARCHAR(120) := BTRIM(p_option_name);
    v_variant_id UUID;
    v_variant_name VARCHAR(120);
    v_old_name VARCHAR(120);
    v_is_active BOOLEAN;
BEGIN
    IF NOT public.fn_is_super_admin(p_actor_user_id) THEN
        RAISE EXCEPTION 'Super Admin access is required' USING ERRCODE = '42501';
    END IF;
    IF v_name IS NULL OR v_name = '' THEN
        RAISE EXCEPTION 'Variant option is required';
    END IF;

    SELECT o.variant_id, v.variant_name, o.option_name, o.is_active
    INTO v_variant_id, v_variant_name, v_old_name, v_is_active
    FROM public.product_variant_options AS o
    JOIN public.product_variant_master AS v ON v.id = o.variant_id
    WHERE o.id = p_option_id
    FOR UPDATE OF o;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Variant option was not found' USING ERRCODE = 'P0002';
    END IF;

    UPDATE public.product_variant_options
    SET option_name = v_name,
        updated_at = CURRENT_TIMESTAMP,
        updated_by = p_actor_user_id
    WHERE id = p_option_id;

    INSERT INTO public.audit_logs (
        user_id, action, table_name, record_id, old_values, new_values
    )
    VALUES (
        p_actor_user_id,
        'PRODUCT_VARIANT_OPTION_UPDATED',
        'product_variant_options',
        p_option_id,
        jsonb_build_object('variant_id', v_variant_id, 'option_name', v_old_name),
        jsonb_build_object(
            'variant_id', v_variant_id,
            'variant_name', v_variant_name,
            'option_name', v_name,
            'is_active', v_is_active
        )
    );

    RETURN jsonb_build_object(
        'id', p_option_id,
        'variant_id', v_variant_id,
        'option_name', v_name,
        'is_active', v_is_active
    );
END;
$function$;

ALTER FUNCTION public.fn_super_admin_product_variant_option_update(UUID, UUID, VARCHAR)
    OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_super_admin_product_variant_option_update(UUID, UUID, VARCHAR)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_super_admin_product_variant_option_update(UUID, UUID, VARCHAR)
    TO nokshighor_app;

CREATE OR REPLACE FUNCTION public.fn_super_admin_product_variant_option_set_active(
    p_actor_user_id UUID,
    p_option_id UUID,
    p_is_active BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_variant_id UUID;
    v_variant_name VARCHAR(120);
    v_option_name VARCHAR(120);
    v_old_is_active BOOLEAN;
BEGIN
    IF NOT public.fn_is_super_admin(p_actor_user_id) THEN
        RAISE EXCEPTION 'Super Admin access is required' USING ERRCODE = '42501';
    END IF;
    IF p_is_active IS NULL THEN
        RAISE EXCEPTION 'Variant option status is required';
    END IF;

    SELECT o.variant_id, v.variant_name, o.option_name, o.is_active
    INTO v_variant_id, v_variant_name, v_option_name, v_old_is_active
    FROM public.product_variant_options AS o
    JOIN public.product_variant_master AS v ON v.id = o.variant_id
    WHERE o.id = p_option_id
    FOR UPDATE OF o;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Variant option was not found' USING ERRCODE = 'P0002';
    END IF;

    IF v_old_is_active IS DISTINCT FROM p_is_active THEN
        UPDATE public.product_variant_options
        SET is_active = p_is_active,
            updated_at = CURRENT_TIMESTAMP,
            updated_by = p_actor_user_id
        WHERE id = p_option_id;

        INSERT INTO public.audit_logs (
            user_id, action, table_name, record_id, old_values, new_values
        )
        VALUES (
            p_actor_user_id,
            'PRODUCT_VARIANT_OPTION_STATUS',
            'product_variant_options',
            p_option_id,
            jsonb_build_object(
                'variant_id', v_variant_id,
                'option_name', v_option_name,
                'is_active', v_old_is_active
            ),
            jsonb_build_object(
                'variant_id', v_variant_id,
                'variant_name', v_variant_name,
                'option_name', v_option_name,
                'is_active', p_is_active
            )
        );
    END IF;

    RETURN jsonb_build_object(
        'id', p_option_id,
        'variant_id', v_variant_id,
        'option_name', v_option_name,
        'is_active', p_is_active
    );
END;
$function$;

ALTER FUNCTION public.fn_super_admin_product_variant_option_set_active(UUID, UUID, BOOLEAN)
    OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_super_admin_product_variant_option_set_active(UUID, UUID, BOOLEAN)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_super_admin_product_variant_option_set_active(UUID, UUID, BOOLEAN)
    TO nokshighor_app;

CREATE OR REPLACE FUNCTION public.fn_super_admin_business_variant_list(
    p_actor_user_id UUID,
    p_business_id UUID
)
RETURNS TABLE (
    variant_id UUID,
    variant_name VARCHAR(120),
    variant_is_active BOOLEAN,
    is_assigned BOOLEAN
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
BEGIN
    IF NOT public.fn_is_super_admin(p_actor_user_id) THEN
        RAISE EXCEPTION 'Super Admin access is required' USING ERRCODE = '42501';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM public.businesses AS b
        WHERE b.id = p_business_id
          AND b.status = 'active'
          AND b.deleted_at IS NULL
    ) THEN
        RAISE EXCEPTION 'Active business was not found' USING ERRCODE = 'P0002';
    END IF;

    RETURN QUERY
    SELECT v.id, v.variant_name, v.is_active, a.variant_id IS NOT NULL
    FROM public.product_variant_master AS v
    LEFT JOIN public.business_variant_assignments AS a
      ON a.variant_id = v.id
     AND a.business_id = p_business_id
    ORDER BY LOWER(v.variant_name);
END;
$function$;

ALTER FUNCTION public.fn_super_admin_business_variant_list(UUID, UUID)
    OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_super_admin_business_variant_list(UUID, UUID)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_super_admin_business_variant_list(UUID, UUID)
    TO nokshighor_app;

CREATE OR REPLACE FUNCTION public.fn_super_admin_business_variant_set(
    p_actor_user_id UUID,
    p_business_id UUID,
    p_variant_id UUID,
    p_is_assigned BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_business_name VARCHAR(200);
    v_variant_name VARCHAR(120);
    v_variant_is_active BOOLEAN;
    v_changed BOOLEAN := FALSE;
BEGIN
    IF NOT public.fn_is_super_admin(p_actor_user_id) THEN
        RAISE EXCEPTION 'Super Admin access is required' USING ERRCODE = '42501';
    END IF;
    IF p_is_assigned IS NULL THEN
        RAISE EXCEPTION 'Assignment status is required';
    END IF;

    SELECT b.business_name
    INTO v_business_name
    FROM public.businesses AS b
    WHERE b.id = p_business_id
      AND b.status = 'active'
      AND b.deleted_at IS NULL;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Active business was not found' USING ERRCODE = 'P0002';
    END IF;

    SELECT v.variant_name, v.is_active
    INTO v_variant_name, v_variant_is_active
    FROM public.product_variant_master AS v
    WHERE v.id = p_variant_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Variant was not found' USING ERRCODE = 'P0002';
    END IF;

    IF p_is_assigned THEN
        INSERT INTO public.business_variant_assignments (
            business_id, variant_id, assigned_by
        )
        VALUES (p_business_id, p_variant_id, p_actor_user_id)
        ON CONFLICT (business_id, variant_id) DO NOTHING;
        v_changed := FOUND;
    ELSE
        DELETE FROM public.business_variant_assignments AS a
        WHERE a.business_id = p_business_id
          AND a.variant_id = p_variant_id;
        v_changed := FOUND;
    END IF;

    IF v_changed THEN
        INSERT INTO public.audit_logs (
            business_id, user_id, action, table_name, record_id, new_values
        )
        VALUES (
            p_business_id,
            p_actor_user_id,
            CASE WHEN p_is_assigned THEN 'PRODUCT_VARIANT_ASSIGNED' ELSE 'PRODUCT_VARIANT_UNASSIGNED' END,
            'business_variant_assignments',
            p_variant_id,
            jsonb_build_object(
                'business_name', v_business_name,
                'variant_name', v_variant_name,
                'is_assigned', p_is_assigned
            )
        );
    END IF;

    RETURN jsonb_build_object(
        'business_id', p_business_id,
        'variant_id', p_variant_id,
        'variant_name', v_variant_name,
        'variant_is_active', v_variant_is_active,
        'is_assigned', p_is_assigned
    );
END;
$function$;

ALTER FUNCTION public.fn_super_admin_business_variant_set(UUID, UUID, UUID, BOOLEAN)
    OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_super_admin_business_variant_set(UUID, UUID, UUID, BOOLEAN)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_super_admin_business_variant_set(UUID, UUID, UUID, BOOLEAN)
    TO nokshighor_app;

COMMIT;
