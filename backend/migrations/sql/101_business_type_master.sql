BEGIN;

CREATE TABLE public.business_types (
    code VARCHAR(40) PRIMARY KEY,
    name VARCHAR(100) NOT NULL UNIQUE,
    display_order INTEGER NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO public.business_types (code, name, display_order)
VALUES
    ('computer', 'Computer', 1), 
    ('electrical', 'Electrical', 2),
    ('interior', 'Interior', 3),
    ('other', 'Other', 4);

ALTER TABLE public.businesses
    DROP CONSTRAINT IF EXISTS businesses_business_type_check;

ALTER TABLE public.businesses
    ADD CONSTRAINT businesses_business_type_fk
    FOREIGN KEY (business_type)
    REFERENCES public.business_types (code)
    ON UPDATE CASCADE
    ON DELETE RESTRICT;

GRANT SELECT ON public.business_types TO nokshighor_super_admin_manager;

CREATE OR REPLACE FUNCTION public.fn_super_admin_business_type_list(
    p_actor_user_id UUID
)
RETURNS TABLE (
    code VARCHAR(40),
    name VARCHAR(100)
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
    IF NOT public.fn_is_super_admin(p_actor_user_id) THEN
        RAISE EXCEPTION 'Super Admin access is required';
    END IF;

    RETURN QUERY
    SELECT bt.code, bt.name
    FROM public.business_types bt
    WHERE bt.is_active
    ORDER BY bt.display_order, bt.name;
END;
$$;

ALTER FUNCTION public.fn_super_admin_business_type_list(UUID)
OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_super_admin_business_type_list(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_super_admin_business_type_list(UUID)
TO nokshighor_app;

CREATE OR REPLACE FUNCTION public.fn_super_admin_business_create(
    p_actor_user_id UUID,
    p_business_name VARCHAR,
    p_business_type VARCHAR
)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_business_id UUID;
    v_owner_role_id UUID;
    v_branch_id UUID;
BEGIN
    IF NOT public.fn_is_super_admin(p_actor_user_id) THEN
        RAISE EXCEPTION 'Super Admin access is required';
    END IF;

    IF NULLIF(BTRIM(p_business_name), '') IS NULL THEN
        RAISE EXCEPTION 'Business name is required';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.business_types bt
        WHERE bt.code = p_business_type
          AND bt.is_active
    ) THEN
        RAISE EXCEPTION 'Invalid business type';
    END IF;

    INSERT INTO public.businesses (
        business_name, business_type, status, created_by
    )
    VALUES (
        BTRIM(p_business_name), p_business_type, 'active', p_actor_user_id
    )
    RETURNING id INTO v_business_id;

    INSERT INTO public.business_settings (
        business_id, shop_name, created_by
    ) VALUES (v_business_id, BTRIM(p_business_name), p_actor_user_id);

    INSERT INTO public.roles (
        business_id, role_name, description, is_system, created_by
    ) VALUES (
        v_business_id, 'Owner', 'Full access to this business', FALSE, p_actor_user_id
    ) RETURNING id INTO v_owner_role_id;

    INSERT INTO public.role_permissions (role_id, permission_id, created_by)
    SELECT v_owner_role_id, p.id, p_actor_user_id
    FROM public.permissions p
    ON CONFLICT (role_id, permission_id) DO NOTHING;

    INSERT INTO public.business_users (
        business_id, user_id, role_id, status, created_by
    ) VALUES (
        v_business_id, p_actor_user_id, v_owner_role_id, 'active', p_actor_user_id
    );

    INSERT INTO public.branches (
        business_id, branch_name, branch_code,
        is_default, is_active, created_by
    ) VALUES (
        v_business_id, 'Main Branch', 'MAIN', TRUE, TRUE, p_actor_user_id
    ) RETURNING id INTO v_branch_id;

    INSERT INTO public.warehouses (
        business_id, branch_id, warehouse_name, warehouse_code,
        is_default, is_active, created_by
    ) VALUES (
        v_business_id, v_branch_id, 'Main Warehouse', 'MAIN', TRUE, TRUE, p_actor_user_id
    );

    INSERT INTO public.audit_logs (
        business_id, user_id, action, table_name, record_id,
        old_values, new_values
    ) VALUES (
        v_business_id, p_actor_user_id, 'BUSINESS_CREATED', 'businesses',
        v_business_id, NULL,
        jsonb_build_object(
            'business_name', BTRIM(p_business_name),
            'business_type', p_business_type,
            'status', 'active'
        )
    );

    RETURN jsonb_build_object(
        'id', v_business_id,
        'business_name', BTRIM(p_business_name),
        'business_type', p_business_type,
        'status', 'active',
        'role_name', 'Owner'
    );
END;
$$;

ALTER FUNCTION public.fn_super_admin_business_create(UUID, VARCHAR, VARCHAR)
OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_super_admin_business_create(UUID, VARCHAR, VARCHAR)
FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_super_admin_business_create(UUID, VARCHAR, VARCHAR)
TO nokshighor_app;

COMMIT;
