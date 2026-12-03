BEGIN;

ALTER TABLE public.product_category_master
    ADD COLUMN category_code VARCHAR(40);
ALTER TABLE public.product_subcategory_master
    ADD COLUMN subcategory_code VARCHAR(40);

UPDATE public.product_category_master
SET category_code = 'CAT-' || UPPER(REPLACE(id::TEXT, '-', ''))
WHERE category_code IS NULL;

UPDATE public.product_subcategory_master
SET subcategory_code = 'SUB-' || UPPER(REPLACE(id::TEXT, '-', ''))
WHERE subcategory_code IS NULL;

ALTER TABLE public.product_category_master
    ALTER COLUMN category_code SET NOT NULL,
    ALTER COLUMN category_code SET DEFAULT (
        'CAT-' || UPPER(REPLACE(gen_random_uuid()::TEXT, '-', ''))
    );
ALTER TABLE public.product_subcategory_master
    ALTER COLUMN subcategory_code SET NOT NULL,
    ALTER COLUMN subcategory_code SET DEFAULT (
        'SUB-' || UPPER(REPLACE(gen_random_uuid()::TEXT, '-', ''))
    );

CREATE UNIQUE INDEX uq_product_category_master_code
    ON public.product_category_master (LOWER(BTRIM(category_code)));
CREATE UNIQUE INDEX uq_product_subcategory_master_code
    ON public.product_subcategory_master (LOWER(BTRIM(subcategory_code)));

REVOKE ALL ON FUNCTION public.fn_super_admin_category_create(UUID, VARCHAR)
    FROM PUBLIC, nokshighor_app;
REVOKE ALL ON FUNCTION public.fn_super_admin_category_update(UUID, UUID, VARCHAR)
    FROM PUBLIC, nokshighor_app;
REVOKE ALL ON FUNCTION public.fn_super_admin_subcategory_create(UUID, UUID, VARCHAR)
    FROM PUBLIC, nokshighor_app;
REVOKE ALL ON FUNCTION public.fn_super_admin_subcategory_update(UUID, UUID, VARCHAR)
    FROM PUBLIC, nokshighor_app;

DROP FUNCTION public.fn_super_admin_category_list(UUID);
DROP FUNCTION public.fn_business_active_category_list(UUID, UUID);
DROP FUNCTION public.fn_super_admin_business_category_list(UUID, UUID);

CREATE OR REPLACE FUNCTION public.fn_super_admin_category_list(
    p_actor_user_id UUID
)
RETURNS TABLE (
    category_id UUID,
    category_code VARCHAR(40),
    category_name VARCHAR(120),
    category_is_active BOOLEAN,
    subcategory_id UUID,
    subcategory_code VARCHAR(40),
    subcategory_name VARCHAR(120),
    subcategory_is_active BOOLEAN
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
    SELECT c.id, c.category_code, c.category_name, c.is_active,
           s.id, s.subcategory_code, s.subcategory_name, s.is_active
    FROM public.product_category_master AS c
    LEFT JOIN public.product_subcategory_master AS s ON s.category_id = c.id
    ORDER BY LOWER(c.category_name), LOWER(s.subcategory_name);
END;
$function$;

ALTER FUNCTION public.fn_super_admin_category_list(UUID)
    OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_super_admin_category_list(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_super_admin_category_list(UUID)
    TO nokshighor_app;

CREATE OR REPLACE FUNCTION public.fn_business_active_category_list(
    p_actor_user_id UUID,
    p_business_id UUID
)
RETURNS TABLE (
    category_id UUID,
    category_code VARCHAR(40),
    category_name VARCHAR(120),
    category_is_active BOOLEAN,
    subcategory_id UUID,
    subcategory_code VARCHAR(40),
    subcategory_name VARCHAR(120),
    subcategory_is_active BOOLEAN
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
    SELECT c.id, c.category_code, c.category_name, c.is_active,
           s.id, s.subcategory_code, s.subcategory_name, s.is_active
    FROM public.business_category_assignments AS a
    JOIN public.product_category_master AS c ON c.id = a.category_id
    LEFT JOIN public.product_subcategory_master AS s
      ON s.category_id = c.id
     AND s.is_active
    WHERE a.business_id = p_business_id
      AND c.is_active
    ORDER BY LOWER(c.category_name), LOWER(s.subcategory_name);
END;
$function$;

ALTER FUNCTION public.fn_business_active_category_list(UUID, UUID)
    OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_business_active_category_list(UUID, UUID)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_business_active_category_list(UUID, UUID)
    TO nokshighor_app;

CREATE OR REPLACE FUNCTION public.fn_super_admin_business_category_list(
    p_actor_user_id UUID,
    p_business_id UUID
)
RETURNS TABLE (
    category_id UUID,
    category_code VARCHAR(40),
    category_name VARCHAR(120),
    category_is_active BOOLEAN,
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
    SELECT c.id, c.category_code, c.category_name, c.is_active,
           a.category_id IS NOT NULL
    FROM public.product_category_master AS c
    LEFT JOIN public.business_category_assignments AS a
      ON a.category_id = c.id
     AND a.business_id = p_business_id
    ORDER BY LOWER(c.category_name);
END;
$function$;

ALTER FUNCTION public.fn_super_admin_business_category_list(UUID, UUID)
    OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_super_admin_business_category_list(UUID, UUID)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_super_admin_business_category_list(UUID, UUID)
    TO nokshighor_app;

CREATE OR REPLACE FUNCTION public.fn_super_admin_category_create_with_code(
    p_actor_user_id UUID,
    p_category_code VARCHAR,
    p_category_name VARCHAR
)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_code VARCHAR(40) := UPPER(BTRIM(p_category_code));
    v_name VARCHAR(120) := BTRIM(p_category_name);
    v_id UUID;
BEGIN
    IF NOT public.fn_is_super_admin(p_actor_user_id) THEN
        RAISE EXCEPTION 'Super Admin access is required' USING ERRCODE = '42501';
    END IF;
    IF v_code IS NULL OR v_code !~ '^[A-Z0-9][A-Z0-9_-]{0,39}$' THEN
        RAISE EXCEPTION 'Category code must contain 1 to 40 letters, numbers, underscores, or hyphens';
    END IF;
    IF v_name IS NULL OR v_name = '' THEN
        RAISE EXCEPTION 'Category name is required';
    END IF;

    INSERT INTO public.product_category_master (
        category_code, category_name, created_by
    )
    VALUES (v_code, v_name, p_actor_user_id)
    RETURNING id INTO v_id;

    INSERT INTO public.audit_logs (user_id, action, table_name, record_id, new_values)
    VALUES (
        p_actor_user_id,
        'CATEGORY_CREATED',
        'product_category_master',
        v_id,
        jsonb_build_object(
            'category_code', v_code,
            'category_name', v_name,
            'is_active', TRUE
        )
    );

    RETURN jsonb_build_object(
        'id', v_id,
        'category_code', v_code,
        'category_name', v_name,
        'is_active', TRUE
    );
END;
$function$;

ALTER FUNCTION public.fn_super_admin_category_create_with_code(UUID, VARCHAR, VARCHAR)
    OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_super_admin_category_create_with_code(UUID, VARCHAR, VARCHAR)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_super_admin_category_create_with_code(UUID, VARCHAR, VARCHAR)
    TO nokshighor_app;

CREATE OR REPLACE FUNCTION public.fn_super_admin_category_update_with_code(
    p_actor_user_id UUID,
    p_category_id UUID,
    p_category_code VARCHAR,
    p_category_name VARCHAR
)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_code VARCHAR(40) := UPPER(BTRIM(p_category_code));
    v_name VARCHAR(120) := BTRIM(p_category_name);
    v_old_code VARCHAR(40);
    v_old_name VARCHAR(120);
    v_is_active BOOLEAN;
BEGIN
    IF NOT public.fn_is_super_admin(p_actor_user_id) THEN
        RAISE EXCEPTION 'Super Admin access is required' USING ERRCODE = '42501';
    END IF;
    IF v_code IS NULL OR v_code !~ '^[A-Z0-9][A-Z0-9_-]{0,39}$' THEN
        RAISE EXCEPTION 'Category code must contain 1 to 40 letters, numbers, underscores, or hyphens';
    END IF;
    IF v_name IS NULL OR v_name = '' THEN
        RAISE EXCEPTION 'Category name is required';
    END IF;

    SELECT c.category_code, c.category_name, c.is_active
    INTO v_old_code, v_old_name, v_is_active
    FROM public.product_category_master AS c
    WHERE c.id = p_category_id
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Category was not found' USING ERRCODE = 'P0002';
    END IF;

    UPDATE public.product_category_master
    SET category_code = v_code,
        category_name = v_name,
        updated_at = CURRENT_TIMESTAMP,
        updated_by = p_actor_user_id
    WHERE id = p_category_id;

    INSERT INTO public.audit_logs (
        user_id, action, table_name, record_id, old_values, new_values
    )
    VALUES (
        p_actor_user_id,
        'CATEGORY_UPDATED',
        'product_category_master',
        p_category_id,
        jsonb_build_object('category_code', v_old_code, 'category_name', v_old_name),
        jsonb_build_object(
            'category_code', v_code,
            'category_name', v_name,
            'is_active', v_is_active
        )
    );

    RETURN jsonb_build_object(
        'id', p_category_id,
        'category_code', v_code,
        'category_name', v_name,
        'is_active', v_is_active
    );
END;
$function$;

ALTER FUNCTION public.fn_super_admin_category_update_with_code(UUID, UUID, VARCHAR, VARCHAR)
    OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_super_admin_category_update_with_code(UUID, UUID, VARCHAR, VARCHAR)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_super_admin_category_update_with_code(UUID, UUID, VARCHAR, VARCHAR)
    TO nokshighor_app;

CREATE OR REPLACE FUNCTION public.fn_super_admin_subcategory_create_with_code(
    p_actor_user_id UUID,
    p_category_id UUID,
    p_subcategory_code VARCHAR,
    p_subcategory_name VARCHAR
)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_code VARCHAR(40) := UPPER(BTRIM(p_subcategory_code));
    v_name VARCHAR(120) := BTRIM(p_subcategory_name);
    v_category_name VARCHAR(120);
    v_id UUID;
BEGIN
    IF NOT public.fn_is_super_admin(p_actor_user_id) THEN
        RAISE EXCEPTION 'Super Admin access is required' USING ERRCODE = '42501';
    END IF;
    IF v_code IS NULL OR v_code !~ '^[A-Z0-9][A-Z0-9_-]{0,39}$' THEN
        RAISE EXCEPTION 'Subcategory code must contain 1 to 40 letters, numbers, underscores, or hyphens';
    END IF;
    IF v_name IS NULL OR v_name = '' THEN
        RAISE EXCEPTION 'Subcategory name is required';
    END IF;

    SELECT c.category_name
    INTO v_category_name
    FROM public.product_category_master AS c
    WHERE c.id = p_category_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Category was not found' USING ERRCODE = 'P0002';
    END IF;

    INSERT INTO public.product_subcategory_master (
        category_id, subcategory_code, subcategory_name, created_by
    )
    VALUES (p_category_id, v_code, v_name, p_actor_user_id)
    RETURNING id INTO v_id;

    INSERT INTO public.audit_logs (user_id, action, table_name, record_id, new_values)
    VALUES (
        p_actor_user_id,
        'SUBCATEGORY_CREATED',
        'product_subcategory_master',
        v_id,
        jsonb_build_object(
            'category_id', p_category_id,
            'category_name', v_category_name,
            'subcategory_code', v_code,
            'subcategory_name', v_name,
            'is_active', TRUE
        )
    );

    RETURN jsonb_build_object(
        'id', v_id,
        'category_id', p_category_id,
        'subcategory_code', v_code,
        'subcategory_name', v_name,
        'is_active', TRUE
    );
END;
$function$;

ALTER FUNCTION public.fn_super_admin_subcategory_create_with_code(UUID, UUID, VARCHAR, VARCHAR)
    OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_super_admin_subcategory_create_with_code(UUID, UUID, VARCHAR, VARCHAR)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_super_admin_subcategory_create_with_code(UUID, UUID, VARCHAR, VARCHAR)
    TO nokshighor_app;

CREATE OR REPLACE FUNCTION public.fn_super_admin_subcategory_update_with_code(
    p_actor_user_id UUID,
    p_subcategory_id UUID,
    p_subcategory_code VARCHAR,
    p_subcategory_name VARCHAR
)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_code VARCHAR(40) := UPPER(BTRIM(p_subcategory_code));
    v_name VARCHAR(120) := BTRIM(p_subcategory_name);
    v_category_id UUID;
    v_category_name VARCHAR(120);
    v_old_code VARCHAR(40);
    v_old_name VARCHAR(120);
    v_is_active BOOLEAN;
BEGIN
    IF NOT public.fn_is_super_admin(p_actor_user_id) THEN
        RAISE EXCEPTION 'Super Admin access is required' USING ERRCODE = '42501';
    END IF;
    IF v_code IS NULL OR v_code !~ '^[A-Z0-9][A-Z0-9_-]{0,39}$' THEN
        RAISE EXCEPTION 'Subcategory code must contain 1 to 40 letters, numbers, underscores, or hyphens';
    END IF;
    IF v_name IS NULL OR v_name = '' THEN
        RAISE EXCEPTION 'Subcategory name is required';
    END IF;

    SELECT s.category_id, c.category_name, s.subcategory_code,
           s.subcategory_name, s.is_active
    INTO v_category_id, v_category_name, v_old_code, v_old_name, v_is_active
    FROM public.product_subcategory_master AS s
    JOIN public.product_category_master AS c ON c.id = s.category_id
    WHERE s.id = p_subcategory_id
    FOR UPDATE OF s;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Subcategory was not found' USING ERRCODE = 'P0002';
    END IF;

    UPDATE public.product_subcategory_master
    SET subcategory_code = v_code,
        subcategory_name = v_name,
        updated_at = CURRENT_TIMESTAMP,
        updated_by = p_actor_user_id
    WHERE id = p_subcategory_id;

    INSERT INTO public.audit_logs (
        user_id, action, table_name, record_id, old_values, new_values
    )
    VALUES (
        p_actor_user_id,
        'SUBCATEGORY_UPDATED',
        'product_subcategory_master',
        p_subcategory_id,
        jsonb_build_object(
            'subcategory_code', v_old_code,
            'subcategory_name', v_old_name
        ),
        jsonb_build_object(
            'category_id', v_category_id,
            'category_name', v_category_name,
            'subcategory_code', v_code,
            'subcategory_name', v_name,
            'is_active', v_is_active
        )
    );

    RETURN jsonb_build_object(
        'id', p_subcategory_id,
        'category_id', v_category_id,
        'subcategory_code', v_code,
        'subcategory_name', v_name,
        'is_active', v_is_active
    );
END;
$function$;

ALTER FUNCTION public.fn_super_admin_subcategory_update_with_code(UUID, UUID, VARCHAR, VARCHAR)
    OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_super_admin_subcategory_update_with_code(UUID, UUID, VARCHAR, VARCHAR)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_super_admin_subcategory_update_with_code(UUID, UUID, VARCHAR, VARCHAR)
    TO nokshighor_app;

CREATE OR REPLACE FUNCTION public.fn_super_admin_category_set_active(
    p_actor_user_id UUID,
    p_category_id UUID,
    p_is_active BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_code VARCHAR(40);
    v_name VARCHAR(120);
    v_old_is_active BOOLEAN;
BEGIN
    IF NOT public.fn_is_super_admin(p_actor_user_id) THEN
        RAISE EXCEPTION 'Super Admin access is required' USING ERRCODE = '42501';
    END IF;
    IF p_is_active IS NULL THEN
        RAISE EXCEPTION 'Category status is required';
    END IF;

    SELECT c.category_code, c.category_name, c.is_active
    INTO v_code, v_name, v_old_is_active
    FROM public.product_category_master AS c
    WHERE c.id = p_category_id
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Category was not found' USING ERRCODE = 'P0002';
    END IF;

    IF v_old_is_active IS DISTINCT FROM p_is_active THEN
        UPDATE public.product_category_master
        SET is_active = p_is_active,
            updated_at = CURRENT_TIMESTAMP,
            updated_by = p_actor_user_id
        WHERE id = p_category_id;
        INSERT INTO public.audit_logs (
            user_id, action, table_name, record_id, old_values, new_values
        )
        VALUES (
            p_actor_user_id,
            'CATEGORY_STATUS',
            'product_category_master',
            p_category_id,
            jsonb_build_object('category_code', v_code, 'category_name', v_name, 'is_active', v_old_is_active),
            jsonb_build_object('category_code', v_code, 'category_name', v_name, 'is_active', p_is_active)
        );
    END IF;

    RETURN jsonb_build_object(
        'id', p_category_id,
        'category_code', v_code,
        'category_name', v_name,
        'is_active', p_is_active
    );
END;
$function$;

ALTER FUNCTION public.fn_super_admin_category_set_active(UUID, UUID, BOOLEAN)
    OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_super_admin_category_set_active(UUID, UUID, BOOLEAN)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_super_admin_category_set_active(UUID, UUID, BOOLEAN)
    TO nokshighor_app;

CREATE OR REPLACE FUNCTION public.fn_super_admin_subcategory_set_active(
    p_actor_user_id UUID,
    p_subcategory_id UUID,
    p_is_active BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_category_id UUID;
    v_category_name VARCHAR(120);
    v_code VARCHAR(40);
    v_name VARCHAR(120);
    v_old_is_active BOOLEAN;
BEGIN
    IF NOT public.fn_is_super_admin(p_actor_user_id) THEN
        RAISE EXCEPTION 'Super Admin access is required' USING ERRCODE = '42501';
    END IF;
    IF p_is_active IS NULL THEN
        RAISE EXCEPTION 'Subcategory status is required';
    END IF;

    SELECT s.category_id, c.category_name, s.subcategory_code,
           s.subcategory_name, s.is_active
    INTO v_category_id, v_category_name, v_code, v_name, v_old_is_active
    FROM public.product_subcategory_master AS s
    JOIN public.product_category_master AS c ON c.id = s.category_id
    WHERE s.id = p_subcategory_id
    FOR UPDATE OF s;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Subcategory was not found' USING ERRCODE = 'P0002';
    END IF;

    IF v_old_is_active IS DISTINCT FROM p_is_active THEN
        UPDATE public.product_subcategory_master
        SET is_active = p_is_active,
            updated_at = CURRENT_TIMESTAMP,
            updated_by = p_actor_user_id
        WHERE id = p_subcategory_id;
        INSERT INTO public.audit_logs (
            user_id, action, table_name, record_id, old_values, new_values
        )
        VALUES (
            p_actor_user_id,
            'SUBCATEGORY_STATUS',
            'product_subcategory_master',
            p_subcategory_id,
            jsonb_build_object(
                'category_id', v_category_id,
                'subcategory_code', v_code,
                'subcategory_name', v_name,
                'is_active', v_old_is_active
            ),
            jsonb_build_object(
                'category_id', v_category_id,
                'category_name', v_category_name,
                'subcategory_code', v_code,
                'subcategory_name', v_name,
                'is_active', p_is_active
            )
        );
    END IF;

    RETURN jsonb_build_object(
        'id', p_subcategory_id,
        'category_id', v_category_id,
        'subcategory_code', v_code,
        'subcategory_name', v_name,
        'is_active', p_is_active
    );
END;
$function$;

ALTER FUNCTION public.fn_super_admin_subcategory_set_active(UUID, UUID, BOOLEAN)
    OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_super_admin_subcategory_set_active(UUID, UUID, BOOLEAN)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_super_admin_subcategory_set_active(UUID, UUID, BOOLEAN)
    TO nokshighor_app;

CREATE OR REPLACE FUNCTION public.fn_super_admin_business_category_set(
    p_actor_user_id UUID,
    p_business_id UUID,
    p_category_id UUID,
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
    v_category_code VARCHAR(40);
    v_category_name VARCHAR(120);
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

    SELECT c.category_code, c.category_name
    INTO v_category_code, v_category_name
    FROM public.product_category_master AS c
    WHERE c.id = p_category_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Category was not found' USING ERRCODE = 'P0002';
    END IF;

    IF p_is_assigned THEN
        INSERT INTO public.business_category_assignments (business_id, category_id, assigned_by)
        VALUES (p_business_id, p_category_id, p_actor_user_id)
        ON CONFLICT (business_id, category_id) DO NOTHING;
        v_changed := FOUND;
    ELSE
        DELETE FROM public.business_category_assignments AS a
        WHERE a.business_id = p_business_id
          AND a.category_id = p_category_id;
        v_changed := FOUND;
    END IF;

    IF v_changed THEN
        INSERT INTO public.audit_logs (
            business_id, user_id, action, table_name, record_id, new_values
        )
        VALUES (
            p_business_id,
            p_actor_user_id,
            CASE WHEN p_is_assigned THEN 'CATEGORY_ASSIGNED' ELSE 'CATEGORY_UNASSIGNED' END,
            'business_category_assignments',
            p_category_id,
            jsonb_build_object(
                'business_name', v_business_name,
                'category_code', v_category_code,
                'category_name', v_category_name,
                'is_assigned', p_is_assigned
            )
        );
    END IF;

    RETURN jsonb_build_object(
        'business_id', p_business_id,
        'category_id', p_category_id,
        'category_code', v_category_code,
        'category_name', v_category_name,
        'category_is_active', (
            SELECT c.is_active
            FROM public.product_category_master AS c
            WHERE c.id = p_category_id
        ),
        'is_assigned', p_is_assigned
    );
END;
$function$;

ALTER FUNCTION public.fn_super_admin_business_category_set(UUID, UUID, UUID, BOOLEAN)
    OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_super_admin_business_category_set(UUID, UUID, UUID, BOOLEAN)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_super_admin_business_category_set(UUID, UUID, UUID, BOOLEAN)
    TO nokshighor_app;

COMMIT;
