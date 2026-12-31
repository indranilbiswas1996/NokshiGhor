BEGIN;

INSERT INTO public.permissions (permission_key, description)
VALUES
    ('dashboard.view', 'View business dashboard'),
    ('dashboard.manage', 'Manage business dashboard'),
    ('products.view', 'View products'),
    ('products.manage', 'Manage products'),
    ('inventory.view', 'View inventory'),
    ('inventory.manage', 'Manage inventory'),
    ('purchases.view', 'View purchases'),
    ('purchases.manage', 'Manage purchases'),
    ('sales.view', 'View sales'),
    ('sales.manage', 'Manage sales'),
    ('customers.view', 'View customers'),
    ('customers.manage', 'Manage customers')
ON CONFLICT (permission_key) DO NOTHING;

CREATE TABLE public.business_role_permission_overrides (
    business_id UUID NOT NULL,
    role_id UUID NOT NULL,
    permission_id UUID NOT NULL REFERENCES public.permissions(id) ON DELETE RESTRICT,
    is_allowed BOOLEAN NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
    PRIMARY KEY (business_id, role_id, permission_id),
    FOREIGN KEY (business_id, role_id)
        REFERENCES public.business_role_access (business_id, role_id)
        ON DELETE RESTRICT
);

CREATE TABLE public.business_access_control_audit (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE RESTRICT,
    role_id UUID NOT NULL REFERENCES public.roles(id) ON DELETE RESTRICT,
    permission_id UUID NOT NULL REFERENCES public.permissions(id) ON DELETE RESTRICT,
    old_allowed BOOLEAN NOT NULL,
    new_allowed BOOLEAN NOT NULL,
    changed_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_business_access_control_audit_recent
    ON public.business_access_control_audit (business_id, created_at DESC);

GRANT SELECT (id, role_name, business_id)
ON public.roles TO nokshighor_permission_reader;
GRANT SELECT (business_id, role_id)
ON public.business_role_access TO nokshighor_permission_reader;
GRANT SELECT (
    business_id, role_id, permission_id, is_allowed, updated_at, updated_by
)
ON public.business_role_permission_overrides TO nokshighor_permission_reader;
GRANT INSERT (business_id, role_id, permission_id, is_allowed, updated_at, updated_by),
      UPDATE (is_allowed, updated_at, updated_by)
ON public.business_role_permission_overrides TO nokshighor_permission_reader;
GRANT SELECT (id, business_id, role_id, permission_id, old_allowed, new_allowed, changed_by, created_at),
      INSERT (business_id, role_id, permission_id, old_allowed, new_allowed, changed_by)
ON public.business_access_control_audit TO nokshighor_permission_reader;
GRANT SELECT (id, role_name, business_id)
ON public.roles TO nokshighor_super_admin_manager;
GRANT SELECT (role_id, permission_id)
ON public.role_permissions TO nokshighor_super_admin_manager;
GRANT INSERT (role_id, permission_id, created_by)
ON public.role_permissions TO nokshighor_super_admin_manager;

CREATE OR REPLACE FUNCTION public.fn_seed_business_module_role_permissions()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
BEGIN
    INSERT INTO public.role_permissions (role_id, permission_id, created_by)
    SELECT NEW.id, p.id, NULL
    FROM public.permissions p
    WHERE
        (
            LOWER(BTRIM(NEW.role_name)) = 'owner'
            AND p.permission_key IN (
                'dashboard.view', 'dashboard.manage',
                'products.view', 'products.manage',
                'inventory.view', 'inventory.manage',
                'purchases.view', 'purchases.manage',
                'sales.view', 'sales.manage',
                'customers.view', 'customers.manage'
            )
        )
        OR
        (
            LOWER(BTRIM(NEW.role_name)) = 'branch admin'
            AND p.permission_key IN (
                'dashboard.view',
                'products.view',
                'inventory.view',
                'purchases.view',
                'sales.view', 'sales.manage',
                'customers.view', 'customers.manage'
            )
        )
    ON CONFLICT (role_id, permission_id) DO NOTHING;

    RETURN NEW;
END;
$function$;

ALTER FUNCTION public.fn_seed_business_module_role_permissions()
OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_seed_business_module_role_permissions() FROM PUBLIC;

CREATE TRIGGER trg_seed_business_module_role_permissions
AFTER INSERT ON public.roles
FOR EACH ROW
EXECUTE FUNCTION public.fn_seed_business_module_role_permissions();

INSERT INTO public.role_permissions (role_id, permission_id, created_by)
SELECT r.id, p.id, NULL
FROM public.roles r
CROSS JOIN public.permissions p
WHERE
    (
        LOWER(BTRIM(r.role_name)) = 'owner'
        AND p.permission_key IN (
            'dashboard.view', 'dashboard.manage',
            'products.view', 'products.manage',
            'inventory.view', 'inventory.manage',
            'purchases.view', 'purchases.manage',
            'sales.view', 'sales.manage',
            'customers.view', 'customers.manage'
        )
    )
    OR
    (
        LOWER(BTRIM(r.role_name)) = 'branch admin'
        AND p.permission_key IN (
            'dashboard.view',
            'products.view',
            'inventory.view',
            'purchases.view',
            'sales.view', 'sales.manage',
            'customers.view', 'customers.manage'
        )
    )
ON CONFLICT (role_id, permission_id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.fn_auth_user_has_permission(
    p_user_id UUID,
    p_business_id UUID,
    p_permission_key TEXT
)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
    SELECT COALESCE(
        (
            SELECT o.is_allowed
            FROM public.business_users bu
            JOIN public.business_role_permission_overrides o
              ON o.business_id = bu.business_id
             AND o.role_id = bu.role_id
            JOIN public.permissions p
              ON p.id = o.permission_id
            JOIN public.businesses b
              ON b.id = bu.business_id
            WHERE bu.user_id = p_user_id
              AND bu.business_id = p_business_id
              AND bu.status = 'active'
              AND b.status = 'active'
              AND b.deleted_at IS NULL
              AND p.permission_key = p_permission_key
        ),
        CASE
            WHEN p_permission_key LIKE '%.view' THEN (
                SELECT o.is_allowed
                FROM public.business_users bu
                JOIN public.business_role_permission_overrides o
                  ON o.business_id = bu.business_id
                 AND o.role_id = bu.role_id
                JOIN public.permissions p
                  ON p.id = o.permission_id
                JOIN public.businesses b
                  ON b.id = bu.business_id
                WHERE bu.user_id = p_user_id
                  AND bu.business_id = p_business_id
                  AND bu.status = 'active'
                  AND b.status = 'active'
                  AND b.deleted_at IS NULL
                  AND p.permission_key = LEFT(p_permission_key, LENGTH(p_permission_key) - 5) || '.manage'
                  AND o.is_allowed = TRUE
            )
            ELSE NULL
        END,
        EXISTS (
            SELECT 1
            FROM public.business_users bu
            JOIN public.businesses b
              ON b.id = bu.business_id
            JOIN public.role_permissions rp
              ON rp.role_id = bu.role_id
            JOIN public.permissions p
              ON p.id = rp.permission_id
            WHERE bu.user_id = p_user_id
              AND bu.business_id = p_business_id
              AND bu.status = 'active'
              AND b.status = 'active'
              AND b.deleted_at IS NULL
              AND p.permission_key = p_permission_key
        )
    );
$function$;

ALTER FUNCTION public.fn_auth_user_has_permission(UUID, UUID, TEXT)
OWNER TO nokshighor_permission_reader;
REVOKE ALL ON FUNCTION public.fn_auth_user_has_permission(UUID, UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_auth_user_has_permission(UUID, UUID, TEXT)
TO nokshighor_app;
GRANT EXECUTE ON FUNCTION public.fn_auth_user_has_permission(UUID, UUID, TEXT)
TO nokshighor_permission_reader;
GRANT EXECUTE ON FUNCTION public.fn_is_super_admin(UUID)
TO nokshighor_permission_reader;
GRANT EXECUTE ON FUNCTION public.fn_auth_user_has_permission(UUID, UUID, TEXT)
TO nokshighor_super_admin_manager, nokshighor_sales_writer;

CREATE OR REPLACE FUNCTION public.fn_product_catalog_access(
    p_actor_user_id UUID,
    p_business_id UUID,
    p_can_manage BOOLEAN
)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
    SELECT p_actor_user_id IS NOT NULL
       AND p_business_id IS NOT NULL
       AND EXISTS (
            SELECT 1
            FROM public.businesses b
            WHERE b.id = p_business_id
              AND b.status = 'active'
              AND b.deleted_at IS NULL
       )
       AND (
            public.fn_is_super_admin(p_actor_user_id)
            OR (
                EXISTS (
                    SELECT 1
                    FROM public.business_users bu
                    WHERE bu.user_id = p_actor_user_id
                      AND bu.business_id = p_business_id
                      AND bu.status = 'active'
                )
                AND CASE WHEN p_can_manage THEN
                    public.fn_auth_user_has_permission(
                        p_actor_user_id, p_business_id, 'products.manage'
                    )
                    OR public.fn_auth_user_has_permission(
                        p_actor_user_id, p_business_id, 'inventory.manage'
                    )
                    OR public.fn_auth_user_has_permission(
                        p_actor_user_id, p_business_id, 'purchases.manage'
                    )
                ELSE
                    public.fn_auth_user_has_permission(
                        p_actor_user_id, p_business_id, 'products.view'
                    )
                    OR public.fn_auth_user_has_permission(
                        p_actor_user_id, p_business_id, 'inventory.view'
                    )
                    OR public.fn_auth_user_has_permission(
                        p_actor_user_id, p_business_id, 'purchases.view'
                    )
                END
            )
       );
$function$;

ALTER FUNCTION public.fn_product_catalog_access(UUID, UUID, BOOLEAN)
OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_product_catalog_access(UUID, UUID, BOOLEAN)
FROM PUBLIC, nokshighor_app;

CREATE OR REPLACE FUNCTION public.fn_product_qr_page_access(
    p_actor_user_id UUID,
    p_business_id UUID
)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
    SELECT public.fn_product_catalog_access(
        p_actor_user_id, p_business_id, FALSE
    )
    AND public.fn_auth_user_has_permission(
        p_actor_user_id, p_business_id, 'products.view'
    );
$function$;

ALTER FUNCTION public.fn_product_qr_page_access(UUID, UUID)
OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_product_qr_page_access(UUID, UUID)
FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.fn_update_customer_name(
    p_user_id UUID,
    p_business_id UUID,
    p_customer_id UUID,
    p_customer_name TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_party_id UUID;
    v_customer_name TEXT;
    v_phone TEXT;
BEGIN
    IF p_user_id IS NULL OR p_business_id IS NULL OR p_customer_id IS NULL THEN
        RAISE EXCEPTION 'User, business and customer are required';
    END IF;

    v_customer_name := BTRIM(COALESCE(p_customer_name, ''));
    IF v_customer_name = '' OR LENGTH(v_customer_name) > 200 THEN
        RAISE EXCEPTION 'Customer name must be between 1 and 200 characters'
            USING ERRCODE = '22023';
    END IF;

    IF NOT public.fn_is_super_admin(p_user_id)
       AND NOT public.fn_auth_user_has_permission(
            p_user_id, p_business_id, 'customers.manage'
       ) THEN
        RAISE EXCEPTION 'Customer management permission required'
            USING ERRCODE = '42501';
    END IF;

    SELECT c.party_id
    INTO v_party_id
    FROM public.customers c
    JOIN public.parties p
      ON p.business_id = c.business_id
     AND p.id = c.party_id
    WHERE c.id = p_customer_id
      AND c.business_id = p_business_id
      AND c.deleted_at IS NULL
      AND p.deleted_at IS NULL;

    IF v_party_id IS NULL THEN
        RETURN NULL;
    END IF;

    UPDATE public.parties p
    SET party_name = v_customer_name,
        updated_at = NOW(),
        updated_by = p_user_id
    WHERE p.id = v_party_id
      AND p.business_id = p_business_id
    RETURNING p.phone INTO v_phone;

    RETURN jsonb_build_object(
        'id', p_customer_id,
        'customer_name', v_customer_name,
        'phone', v_phone
    );
END;
$function$;

ALTER FUNCTION public.fn_update_customer_name(UUID, UUID, UUID, TEXT)
OWNER TO nokshighor_sales_writer;

CREATE OR REPLACE FUNCTION public.fn_business_access_control_can_manage(
    p_actor_user_id UUID,
    p_business_id UUID,
    p_target_role_name TEXT DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
    SELECT EXISTS (
        SELECT 1
        FROM public.businesses b
        WHERE b.id = p_business_id
          AND b.status = 'active'
          AND b.deleted_at IS NULL
          AND (
              (
                  public.fn_is_super_admin(p_actor_user_id)
                  AND (
                      p_target_role_name IS NULL
                      OR LOWER(BTRIM(p_target_role_name)) IN ('owner', 'branch admin')
                  )
              )
              OR EXISTS (
                  SELECT 1
                  FROM public.business_users bu
                  JOIN public.roles r ON r.id = bu.role_id
                  WHERE bu.business_id = b.id
                    AND bu.user_id = p_actor_user_id
                    AND bu.status = 'active'
                    AND LOWER(BTRIM(r.role_name)) = 'owner'
                    AND (
                        p_target_role_name IS NULL
                        OR LOWER(BTRIM(p_target_role_name)) = 'branch admin'
                    )
              )
          )
    );
$function$;

CREATE OR REPLACE FUNCTION public.fn_business_user_module_permissions(
    p_actor_user_id UUID,
    p_business_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_is_super_admin BOOLEAN;
    v_permissions JSONB;
BEGIN
    v_is_super_admin := public.fn_is_super_admin(p_actor_user_id);

    IF NOT EXISTS (
        SELECT 1
        FROM public.businesses b
        WHERE b.id = p_business_id
          AND b.status = 'active'
          AND b.deleted_at IS NULL
    ) OR (
        NOT v_is_super_admin
        AND NOT EXISTS (
            SELECT 1
            FROM public.business_users bu
            WHERE bu.business_id = p_business_id
              AND bu.user_id = p_actor_user_id
              AND bu.status = 'active'
        )
    ) THEN
        RAISE EXCEPTION 'Business access is not available'
            USING ERRCODE = '42501';
    END IF;

    SELECT jsonb_object_agg(
        modules.module_key,
        jsonb_build_object(
            'read', v_is_super_admin OR public.fn_auth_user_has_permission(
                p_actor_user_id, p_business_id, modules.module_key || '.view'
            ),
            'write', v_is_super_admin OR public.fn_auth_user_has_permission(
                p_actor_user_id, p_business_id, modules.module_key || '.manage'
            )
        )
    )
    INTO v_permissions
    FROM (
        VALUES
            ('dashboard'), ('products'), ('inventory'),
            ('purchases'), ('sales'), ('customers')
    ) AS modules(module_key);

    RETURN v_permissions;
END;
$function$;

CREATE OR REPLACE FUNCTION public.fn_business_access_control_matrix(
    p_actor_user_id UUID,
    p_business_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_matrix JSONB;
BEGIN
    IF NOT public.fn_business_access_control_can_manage(p_actor_user_id, p_business_id) THEN
        RAISE EXCEPTION 'You cannot manage access for this business'
            USING ERRCODE = '42501';
    END IF;

    WITH selected_roles AS (
        SELECT DISTINCT ON (LOWER(BTRIM(r.role_name)))
            r.id,
            BTRIM(r.role_name) AS role_name
        FROM public.business_role_access bra
        JOIN public.roles r ON r.id = bra.role_id
        WHERE bra.business_id = p_business_id
          AND LOWER(BTRIM(r.role_name)) IN ('owner', 'branch admin')
        ORDER BY
            LOWER(BTRIM(r.role_name)),
            COALESCE(r.business_id = p_business_id, FALSE) DESC,
            r.id
    ),
    role_modules AS (
        SELECT
            sr.id AS role_id,
            sr.role_name,
            modules.module_key,
            COALESCE((
                SELECT o.is_allowed
                FROM public.business_role_permission_overrides o
                JOIN public.permissions p ON p.id = o.permission_id
                WHERE o.business_id = p_business_id
                  AND o.role_id = sr.id
                  AND p.permission_key = modules.module_key || '.view'
            ), EXISTS (
                SELECT 1
                FROM public.role_permissions rp
                JOIN public.permissions p ON p.id = rp.permission_id
                WHERE rp.role_id = sr.id
                  AND p.permission_key = modules.module_key || '.view'
            )) AS can_read,
            COALESCE((
                SELECT o.is_allowed
                FROM public.business_role_permission_overrides o
                JOIN public.permissions p ON p.id = o.permission_id
                WHERE o.business_id = p_business_id
                  AND o.role_id = sr.id
                  AND p.permission_key = modules.module_key || '.manage'
            ), EXISTS (
                SELECT 1
                FROM public.role_permissions rp
                JOIN public.permissions p ON p.id = rp.permission_id
                WHERE rp.role_id = sr.id
                  AND p.permission_key = modules.module_key || '.manage'
            )) AS can_write
        FROM selected_roles sr
        CROSS JOIN (
            VALUES
                ('dashboard'), ('products'), ('inventory'),
                ('purchases'), ('sales'), ('customers')
        ) AS modules(module_key)
    )
    SELECT jsonb_build_object(
        'business_id', p_business_id,
        'roles', COALESCE(
            jsonb_agg(
                jsonb_build_object(
                    'role_name', role_name,
                    'can_edit', public.fn_is_super_admin(p_actor_user_id)
                        OR (LOWER(role_name) = 'branch admin' AND EXISTS (
                            SELECT 1
                            FROM public.business_users bu
                            JOIN public.roles actor_role ON actor_role.id = bu.role_id
                            WHERE bu.business_id = p_business_id
                              AND bu.user_id = p_actor_user_id
                              AND bu.status = 'active'
                              AND LOWER(BTRIM(actor_role.role_name)) = 'owner'
                        )),
                    'modules', modules
                )
                ORDER BY CASE LOWER(role_name) WHEN 'owner' THEN 0 ELSE 1 END
            ),
            '[]'::JSONB
        )
    )
    INTO v_matrix
    FROM (
        SELECT
            role_id,
            role_name,
            jsonb_object_agg(
                module_key,
                jsonb_build_object('read', can_read, 'write', can_write)
            ) AS modules
        FROM role_modules
        GROUP BY role_id, role_name
    ) role_matrix;

    RETURN v_matrix;
END;
$function$;

CREATE OR REPLACE FUNCTION public.fn_save_business_access_control(
    p_actor_user_id UUID,
    p_business_id UUID,
    p_target_role_name TEXT,
    p_permissions JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_role_id UUID;
    v_module TEXT;
    v_read BOOLEAN;
    v_write BOOLEAN;
    v_permission_key TEXT;
    v_permission_id UUID;
    v_old_value BOOLEAN;
    v_new_value BOOLEAN;
    v_default_value BOOLEAN;
    v_modules CONSTANT TEXT[] := ARRAY[
        'dashboard', 'products', 'inventory',
        'purchases', 'sales', 'customers'
    ];
BEGIN
    IF NOT public.fn_business_access_control_can_manage(
        p_actor_user_id, p_business_id, p_target_role_name
    ) THEN
        RAISE EXCEPTION 'You cannot edit this role for the selected business'
            USING ERRCODE = '42501';
    END IF;

    IF jsonb_typeof(p_permissions) <> 'object'
       OR (SELECT COUNT(*) FROM jsonb_object_keys(p_permissions)) <> array_length(v_modules, 1)
       OR EXISTS (
            SELECT 1
            FROM jsonb_object_keys(p_permissions) AS submitted(module_key)
            WHERE submitted.module_key <> ALL(v_modules)
       ) THEN
        RAISE EXCEPTION 'A complete permission setting is required for every module'
            USING ERRCODE = '22023';
    END IF;

    SELECT r.id
    INTO v_role_id
    FROM public.business_role_access bra
    JOIN public.roles r ON r.id = bra.role_id
    WHERE bra.business_id = p_business_id
      AND LOWER(BTRIM(r.role_name)) = LOWER(BTRIM(p_target_role_name))
      AND LOWER(BTRIM(r.role_name)) IN ('owner', 'branch admin')
    ORDER BY COALESCE(r.business_id = p_business_id, FALSE) DESC, r.id
    LIMIT 1;

    IF v_role_id IS NULL THEN
        RAISE EXCEPTION 'The selected role is not available in this business'
            USING ERRCODE = '22023';
    END IF;

    FOREACH v_module IN ARRAY v_modules LOOP
        IF jsonb_typeof(p_permissions -> v_module) IS DISTINCT FROM 'object'
           OR jsonb_typeof(p_permissions -> v_module -> 'read') IS DISTINCT FROM 'boolean'
           OR jsonb_typeof(p_permissions -> v_module -> 'write') IS DISTINCT FROM 'boolean' THEN
            RAISE EXCEPTION 'Each module requires read and write settings'
                USING ERRCODE = '22023';
        END IF;

        v_read := (p_permissions -> v_module ->> 'read')::BOOLEAN;
        v_write := (p_permissions -> v_module ->> 'write')::BOOLEAN;

        IF v_write AND NOT v_read THEN
            RAISE EXCEPTION 'Write access requires read access'
                USING ERRCODE = '22023';
        END IF;

        FOREACH v_permission_key IN ARRAY ARRAY[
            v_module || '.view', v_module || '.manage'
        ] LOOP
            v_new_value := CASE
                WHEN v_permission_key LIKE '%.view' THEN v_read
                ELSE v_write
            END;

            SELECT id INTO v_permission_id
            FROM public.permissions
            WHERE permission_key = v_permission_key;

            IF v_permission_id IS NULL THEN
                RAISE EXCEPTION 'Permission configuration is incomplete'
                    USING ERRCODE = '22023';
            END IF;

            v_default_value := EXISTS (
                SELECT 1
                FROM public.role_permissions rp
                WHERE rp.role_id = v_role_id
                  AND rp.permission_id = v_permission_id
            );

            SELECT is_allowed INTO v_old_value
            FROM public.business_role_permission_overrides
            WHERE business_id = p_business_id
              AND role_id = v_role_id
              AND permission_id = v_permission_id;

            IF NOT FOUND THEN
                v_old_value := v_default_value;
            END IF;

            INSERT INTO public.business_role_permission_overrides (
                business_id, role_id, permission_id, is_allowed, updated_at, updated_by
            )
            VALUES (
                p_business_id, v_role_id, v_permission_id, v_new_value, NOW(), p_actor_user_id
            )
            ON CONFLICT (business_id, role_id, permission_id)
            DO UPDATE SET
                is_allowed = EXCLUDED.is_allowed,
                updated_at = EXCLUDED.updated_at,
                updated_by = EXCLUDED.updated_by;

            IF v_old_value IS DISTINCT FROM v_new_value THEN
                INSERT INTO public.business_access_control_audit (
                    business_id, role_id, permission_id,
                    old_allowed, new_allowed, changed_by
                )
                VALUES (
                    p_business_id, v_role_id, v_permission_id,
                    v_old_value, v_new_value, p_actor_user_id
                );
            END IF;
        END LOOP;
    END LOOP;

    RETURN public.fn_business_access_control_matrix(p_actor_user_id, p_business_id);
END;
$function$;

CREATE OR REPLACE FUNCTION public.fn_business_access_control_audit(
    p_actor_user_id UUID,
    p_business_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_audit JSONB;
BEGIN
    IF NOT public.fn_business_access_control_can_manage(p_actor_user_id, p_business_id) THEN
        RAISE EXCEPTION 'You cannot view access history for this business'
            USING ERRCODE = '42501';
    END IF;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'role_name', r.role_name,
                'permission_key', p.permission_key,
                'old_allowed', a.old_allowed,
                'new_allowed', a.new_allowed,
                'changed_by', u.full_name,
                'created_at', a.created_at
            )
            ORDER BY a.created_at DESC
        ),
        '[]'::JSONB
    )
    INTO v_audit
    FROM (
        SELECT *
        FROM public.business_access_control_audit
        WHERE business_id = p_business_id
        ORDER BY created_at DESC
        LIMIT 50
    ) a
    JOIN public.roles r ON r.id = a.role_id
    JOIN public.permissions p ON p.id = a.permission_id
    LEFT JOIN public.users u ON u.id = a.changed_by;

    RETURN v_audit;
END;
$function$;

GRANT SELECT (id, full_name)
ON public.users TO nokshighor_permission_reader;

ALTER FUNCTION public.fn_business_access_control_can_manage(UUID, UUID, TEXT)
OWNER TO nokshighor_permission_reader;
ALTER FUNCTION public.fn_business_user_module_permissions(UUID, UUID)
OWNER TO nokshighor_permission_reader;
ALTER FUNCTION public.fn_business_access_control_matrix(UUID, UUID)
OWNER TO nokshighor_permission_reader;
ALTER FUNCTION public.fn_save_business_access_control(UUID, UUID, TEXT, JSONB)
OWNER TO nokshighor_permission_reader;
ALTER FUNCTION public.fn_business_access_control_audit(UUID, UUID)
OWNER TO nokshighor_permission_reader;

REVOKE ALL ON FUNCTION public.fn_business_access_control_can_manage(UUID, UUID, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_business_user_module_permissions(UUID, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_business_access_control_matrix(UUID, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_save_business_access_control(UUID, UUID, TEXT, JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_business_access_control_audit(UUID, UUID) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.fn_business_user_module_permissions(UUID, UUID)
TO nokshighor_app;
GRANT EXECUTE ON FUNCTION public.fn_business_access_control_matrix(UUID, UUID)
TO nokshighor_app;
GRANT EXECUTE ON FUNCTION public.fn_save_business_access_control(UUID, UUID, TEXT, JSONB)
TO nokshighor_app;
GRANT EXECUTE ON FUNCTION public.fn_business_access_control_audit(UUID, UUID)
TO nokshighor_app;

COMMIT;
