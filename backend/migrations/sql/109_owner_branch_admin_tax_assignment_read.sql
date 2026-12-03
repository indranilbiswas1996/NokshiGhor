BEGIN;

INSERT INTO public.permissions (permission_key, description)
VALUES (
    'tax.assignment.view',
    'View profile version assignments for the active business'
)
ON CONFLICT (permission_key) DO NOTHING;

DELETE FROM public.role_permissions rp
USING public.roles r, public.permissions p
WHERE rp.role_id = r.id
  AND rp.permission_id = p.id
  AND LOWER(BTRIM(r.role_name)) IN ('owner', 'branch admin')
  AND (
      r.business_id IS NOT NULL
      OR EXISTS (
          SELECT 1
          FROM public.business_role_access bra
          WHERE bra.role_id = r.id
      )
  )
  AND p.permission_key IN ('tax.view', 'tax.manage');

INSERT INTO public.role_permissions (role_id, permission_id, created_by)
SELECT r.id, p.id, NULL
FROM public.roles r
CROSS JOIN public.permissions p
WHERE LOWER(BTRIM(r.role_name)) IN ('owner', 'branch admin')
  AND (
      r.business_id IS NOT NULL
      OR EXISTS (
          SELECT 1
          FROM public.business_role_access bra
          WHERE bra.role_id = r.id
      )
  )
  AND p.permission_key = 'tax.assignment.view'
ON CONFLICT (role_id, permission_id) DO NOTHING;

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
    )
    VALUES (
        v_business_id, BTRIM(p_business_name), p_actor_user_id
    );

    INSERT INTO public.roles (
        business_id, role_name, description, is_system, created_by
    )
    VALUES (
        v_business_id, 'Owner', 'Full access to this business', FALSE, p_actor_user_id
    )
    RETURNING id INTO v_owner_role_id;

    INSERT INTO public.role_permissions (role_id, permission_id, created_by)
    SELECT v_owner_role_id, p.id, p_actor_user_id
    FROM public.permissions p
    WHERE p.permission_key NOT IN ('tax.view', 'tax.manage')
    ON CONFLICT (role_id, permission_id) DO NOTHING;

    INSERT INTO public.business_users (
        business_id, user_id, role_id, status, created_by
    )
    VALUES (
        v_business_id, p_actor_user_id, v_owner_role_id, 'active', p_actor_user_id
    );

    INSERT INTO public.branches (
        business_id, branch_name, branch_code,
        is_default, is_active, created_by
    )
    VALUES (
        v_business_id, 'Main Branch', 'MAIN', TRUE, TRUE, p_actor_user_id
    )
    RETURNING id INTO v_branch_id;

    INSERT INTO public.warehouses (
        business_id, branch_id, warehouse_name, warehouse_code,
        is_default, is_active, created_by
    )
    VALUES (
        v_business_id, v_branch_id, 'Main Warehouse', 'MAIN', TRUE, TRUE, p_actor_user_id
    );

    INSERT INTO public.audit_logs (
        business_id, user_id, action, table_name, record_id,
        old_values, new_values
    )
    VALUES (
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
        'status', 'active'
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
