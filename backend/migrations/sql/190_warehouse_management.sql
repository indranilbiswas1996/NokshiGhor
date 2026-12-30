BEGIN;

GRANT SELECT, INSERT, UPDATE
    ON public.warehouses TO nokshighor_super_admin_manager;
GRANT SELECT (id, business_id, branch_name, is_active)
    ON public.branches TO nokshighor_super_admin_manager;
GRANT SELECT (id, status, deleted_at)
    ON public.businesses TO nokshighor_super_admin_manager;
GRANT SELECT (business_id, user_id, role_id, status)
    ON public.business_users TO nokshighor_super_admin_manager;
GRANT SELECT (id, role_name)
    ON public.roles TO nokshighor_super_admin_manager;
GRANT SELECT (business_id)
    ON public.roles TO nokshighor_super_admin_manager;
GRANT INSERT (business_id, user_id, action, table_name, record_id, old_values, new_values)
    ON public.audit_logs TO nokshighor_super_admin_manager;
GRANT EXECUTE ON FUNCTION public.fn_is_super_admin(UUID)
    TO nokshighor_super_admin_manager;
GRANT EXECUTE ON FUNCTION public.fn_business_owner_or_super_admin_access(UUID, UUID)
    TO nokshighor_super_admin_manager;
GRANT EXECUTE ON FUNCTION public.fn_accessible_branch_list(UUID, UUID)
    TO nokshighor_super_admin_manager;

UPDATE public.warehouses
SET is_default = FALSE
WHERE is_default = TRUE
    AND (is_active = FALSE OR deleted_at IS NOT NULL);

WITH missing_defaults AS (
        SELECT w.id,
                     ROW_NUMBER() OVER (
                             PARTITION BY w.business_id
                             ORDER BY w.created_at, w.id
                     ) AS warehouse_rank
        FROM public.warehouses w
        WHERE w.is_active = TRUE
            AND w.deleted_at IS NULL
            AND NOT EXISTS (
                    SELECT 1
                    FROM public.warehouses current_default
                    WHERE current_default.business_id = w.business_id
                        AND current_default.is_active = TRUE
                        AND current_default.is_default = TRUE
                        AND current_default.deleted_at IS NULL
            )
)
UPDATE public.warehouses w
SET is_default = TRUE
FROM missing_defaults candidate
WHERE candidate.warehouse_rank = 1
    AND candidate.id = w.id;

CREATE OR REPLACE FUNCTION public.fn_warehouse_list(
    p_actor_user_id UUID,
    p_business_id UUID
)
RETURNS TABLE (
    id UUID,
    business_id UUID,
    branch_id UUID,
    branch_name VARCHAR(150),
    warehouse_name VARCHAR(150),
    warehouse_code VARCHAR(50),
    address TEXT,
    phone VARCHAR(20),
    is_default BOOLEAN,
    is_active BOOLEAN,
    created_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_can_manage BOOLEAN;
    v_is_branch_admin BOOLEAN := FALSE;
    v_accessible_branch_ids UUID[] := ARRAY[]::UUID[];
BEGIN
    IF p_actor_user_id IS NULL OR p_business_id IS NULL THEN
        RAISE EXCEPTION 'User and business are required' USING ERRCODE = '42501';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.businesses b
        WHERE b.id = p_business_id
          AND b.status = 'active'
          AND b.deleted_at IS NULL
    ) THEN
        RAISE EXCEPTION 'Active business was not found' USING ERRCODE = 'P0002';
    END IF;

    v_can_manage := public.fn_business_owner_or_super_admin_access(
        p_business_id, p_actor_user_id
    );

    IF NOT v_can_manage THEN
        IF NOT EXISTS (
            SELECT 1
            FROM public.business_users bu
            JOIN public.roles r ON r.id = bu.role_id
            WHERE bu.business_id = p_business_id
              AND bu.user_id = p_actor_user_id
              AND bu.status = 'active'
              AND LOWER(BTRIM(r.role_name)) IN ('admin', 'branch admin')
        ) THEN
            RAISE EXCEPTION 'Active Admin access is required' USING ERRCODE = '42501';
        END IF;

        SELECT EXISTS (
            SELECT 1
            FROM public.business_users bu
            JOIN public.roles r ON r.id = bu.role_id
            WHERE bu.business_id = p_business_id
              AND bu.user_id = p_actor_user_id
              AND bu.status = 'active'
              AND LOWER(BTRIM(r.role_name)) = 'branch admin'
        ) INTO v_is_branch_admin;

        IF v_is_branch_admin THEN
            SELECT COALESCE(array_agg(accessible.id), ARRAY[]::UUID[])
            INTO v_accessible_branch_ids
            FROM public.fn_accessible_branch_list(
                p_business_id, p_actor_user_id
            ) accessible;
        END IF;
    END IF;

    RETURN QUERY
    SELECT w.id, w.business_id, w.branch_id, br.branch_name,
           w.warehouse_name, w.warehouse_code, w.address, w.phone,
           w.is_default, w.is_active, w.created_at, w.updated_at
    FROM public.warehouses w
    JOIN public.branches br
      ON br.business_id = w.business_id
     AND br.id = w.branch_id
    WHERE w.business_id = p_business_id
      AND w.deleted_at IS NULL
      AND (
          v_can_manage
          OR (
              w.is_active
              AND br.is_active
              AND (NOT v_is_branch_admin OR w.branch_id = ANY(v_accessible_branch_ids))
          )
      )
    ORDER BY LOWER(w.warehouse_name), w.warehouse_name, w.id;
END;
$function$;

ALTER FUNCTION public.fn_warehouse_list(UUID, UUID)
    OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_warehouse_list(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_warehouse_list(UUID, UUID) TO nokshighor_app;

CREATE OR REPLACE FUNCTION public.fn_warehouse_create(
    p_actor_user_id UUID,
    p_business_id UUID,
    p_branch_id UUID,
    p_warehouse_name VARCHAR,
    p_warehouse_code VARCHAR,
    p_address TEXT,
    p_phone VARCHAR
)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_warehouse public.warehouses%ROWTYPE;
    v_name VARCHAR(150) := NULLIF(BTRIM(p_warehouse_name), '');
    v_code VARCHAR(50) := NULLIF(UPPER(BTRIM(p_warehouse_code)), '');
BEGIN
    IF NOT public.fn_business_owner_or_super_admin_access(
        p_business_id, p_actor_user_id
    ) THEN
        RAISE EXCEPTION 'Super Admin or active business Owner access is required'
            USING ERRCODE = '42501';
    END IF;

    IF v_name IS NULL THEN
        RAISE EXCEPTION 'Warehouse name is required' USING ERRCODE = 'P0001';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.branches
        WHERE id = p_branch_id
          AND business_id = p_business_id
          AND is_active = TRUE
    ) THEN
        RAISE EXCEPTION 'Active branch was not found' USING ERRCODE = 'P0002';
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.warehouses
        WHERE business_id = p_business_id
          AND deleted_at IS NULL
          AND LOWER(BTRIM(warehouse_name)) = LOWER(v_name)
    ) THEN
        RAISE EXCEPTION 'A warehouse with this name already exists' USING ERRCODE = 'P0001';
    END IF;

    IF v_code IS NOT NULL AND EXISTS (
        SELECT 1 FROM public.warehouses
        WHERE business_id = p_business_id
          AND deleted_at IS NULL
          AND UPPER(BTRIM(warehouse_code)) = v_code
    ) THEN
        RAISE EXCEPTION 'A warehouse with this code already exists' USING ERRCODE = 'P0001';
    END IF;

    INSERT INTO public.warehouses (
        business_id, branch_id, warehouse_name, warehouse_code,
        address, phone, is_default, is_active, created_by
    )
    VALUES (
        p_business_id, p_branch_id, v_name, v_code,
        NULLIF(BTRIM(p_address), ''), NULLIF(BTRIM(p_phone), ''),
        NOT EXISTS (
            SELECT 1 FROM public.warehouses
            WHERE business_id = p_business_id
                            AND is_active = TRUE
              AND is_default = TRUE
              AND deleted_at IS NULL
        ),
        TRUE,
        p_actor_user_id
    )
    RETURNING * INTO v_warehouse;

    INSERT INTO public.audit_logs (
        business_id, user_id, action, table_name, record_id, new_values
    )
    VALUES (
        p_business_id, p_actor_user_id, 'WAREHOUSE_CREATED', 'warehouses',
        v_warehouse.id, TO_JSONB(v_warehouse)
    );

    RETURN (
        SELECT TO_JSONB(w) || JSONB_BUILD_OBJECT('branch_name', br.branch_name)
        FROM public.warehouses w
        JOIN public.branches br
          ON br.business_id = w.business_id AND br.id = w.branch_id
        WHERE w.id = v_warehouse.id
    );
END;
$function$;

ALTER FUNCTION public.fn_warehouse_create(UUID, UUID, UUID, VARCHAR, VARCHAR, TEXT, VARCHAR)
    OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_warehouse_create(UUID, UUID, UUID, VARCHAR, VARCHAR, TEXT, VARCHAR)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_warehouse_create(UUID, UUID, UUID, VARCHAR, VARCHAR, TEXT, VARCHAR)
    TO nokshighor_app;

CREATE OR REPLACE FUNCTION public.fn_warehouse_update(
    p_actor_user_id UUID,
    p_business_id UUID,
    p_warehouse_id UUID,
    p_branch_id UUID,
    p_warehouse_name VARCHAR,
    p_warehouse_code VARCHAR,
    p_address TEXT,
    p_phone VARCHAR
)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_old public.warehouses%ROWTYPE;
    v_warehouse public.warehouses%ROWTYPE;
    v_name VARCHAR(150) := NULLIF(BTRIM(p_warehouse_name), '');
    v_code VARCHAR(50) := NULLIF(UPPER(BTRIM(p_warehouse_code)), '');
BEGIN
    IF NOT public.fn_business_owner_or_super_admin_access(
        p_business_id, p_actor_user_id
    ) THEN
        RAISE EXCEPTION 'Super Admin or active business Owner access is required'
            USING ERRCODE = '42501';
    END IF;

    IF v_name IS NULL THEN
        RAISE EXCEPTION 'Warehouse name is required' USING ERRCODE = 'P0001';
    END IF;

    SELECT * INTO v_old
    FROM public.warehouses
    WHERE id = p_warehouse_id
      AND business_id = p_business_id
      AND deleted_at IS NULL
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Warehouse was not found' USING ERRCODE = 'P0002';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.branches
        WHERE id = p_branch_id
          AND business_id = p_business_id
          AND is_active = TRUE
    ) THEN
        RAISE EXCEPTION 'Active branch was not found' USING ERRCODE = 'P0002';
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.warehouses
        WHERE business_id = p_business_id
          AND id <> p_warehouse_id
          AND deleted_at IS NULL
          AND LOWER(BTRIM(warehouse_name)) = LOWER(v_name)
    ) THEN
        RAISE EXCEPTION 'A warehouse with this name already exists' USING ERRCODE = 'P0001';
    END IF;

    IF v_code IS NOT NULL AND EXISTS (
        SELECT 1 FROM public.warehouses
        WHERE business_id = p_business_id
          AND id <> p_warehouse_id
          AND deleted_at IS NULL
          AND UPPER(BTRIM(warehouse_code)) = v_code
    ) THEN
        RAISE EXCEPTION 'A warehouse with this code already exists' USING ERRCODE = 'P0001';
    END IF;

    UPDATE public.warehouses
    SET branch_id = p_branch_id,
        warehouse_name = v_name,
        warehouse_code = v_code,
        address = NULLIF(BTRIM(p_address), ''),
        phone = NULLIF(BTRIM(p_phone), ''),
        updated_at = NOW(),
        updated_by = p_actor_user_id
    WHERE id = p_warehouse_id
      AND business_id = p_business_id
    RETURNING * INTO v_warehouse;

    INSERT INTO public.audit_logs (
        business_id, user_id, action, table_name, record_id, old_values, new_values
    )
    VALUES (
        p_business_id, p_actor_user_id, 'WAREHOUSE_UPDATED', 'warehouses',
        v_warehouse.id, TO_JSONB(v_old), TO_JSONB(v_warehouse)
    );

    RETURN (
        SELECT TO_JSONB(w) || JSONB_BUILD_OBJECT('branch_name', br.branch_name)
        FROM public.warehouses w
        JOIN public.branches br
          ON br.business_id = w.business_id AND br.id = w.branch_id
        WHERE w.id = v_warehouse.id
    );
END;
$function$;

ALTER FUNCTION public.fn_warehouse_update(UUID, UUID, UUID, UUID, VARCHAR, VARCHAR, TEXT, VARCHAR)
    OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_warehouse_update(UUID, UUID, UUID, UUID, VARCHAR, VARCHAR, TEXT, VARCHAR)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_warehouse_update(UUID, UUID, UUID, UUID, VARCHAR, VARCHAR, TEXT, VARCHAR)
    TO nokshighor_app;

CREATE OR REPLACE FUNCTION public.fn_warehouse_set_status(
    p_actor_user_id UUID,
    p_business_id UUID,
    p_warehouse_id UUID,
    p_is_active BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_old public.warehouses%ROWTYPE;
    v_warehouse public.warehouses%ROWTYPE;
    v_replacement_old public.warehouses%ROWTYPE;
    v_replacement public.warehouses%ROWTYPE;
BEGIN
    IF NOT public.fn_business_owner_or_super_admin_access(
        p_business_id, p_actor_user_id
    ) THEN
        RAISE EXCEPTION 'Super Admin or active business Owner access is required'
            USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_old
    FROM public.warehouses
    WHERE id = p_warehouse_id
      AND business_id = p_business_id
      AND deleted_at IS NULL
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Warehouse was not found' USING ERRCODE = 'P0002';
    END IF;

    IF NOT p_is_active AND v_old.is_default THEN
        SELECT w.* INTO v_replacement_old
        FROM public.warehouses w
        JOIN public.branches br
          ON br.business_id = w.business_id
         AND br.id = w.branch_id
         AND br.is_active = TRUE
        WHERE w.business_id = p_business_id
          AND w.id <> p_warehouse_id
          AND w.is_active = TRUE
          AND w.deleted_at IS NULL
        ORDER BY w.created_at, w.id
        LIMIT 1
        FOR UPDATE OF w;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Activate or create another active warehouse before deactivating the default.'
                USING ERRCODE = 'P0001';
        END IF;

        UPDATE public.warehouses
        SET is_default = FALSE,
            updated_at = NOW(),
            updated_by = p_actor_user_id
        WHERE id = p_warehouse_id
          AND business_id = p_business_id;

        UPDATE public.warehouses
        SET is_default = TRUE,
            updated_at = NOW(),
            updated_by = p_actor_user_id
        WHERE id = v_replacement_old.id
          AND business_id = p_business_id
        RETURNING * INTO v_replacement;

        INSERT INTO public.audit_logs (
            business_id, user_id, action, table_name, record_id, old_values, new_values
        )
        VALUES (
            p_business_id, p_actor_user_id, 'WAREHOUSE_DEFAULT_CHANGED', 'warehouses',
            v_replacement.id, TO_JSONB(v_replacement_old), TO_JSONB(v_replacement)
        );
    END IF;

    UPDATE public.warehouses
    SET is_active = p_is_active,
        is_default = CASE
            WHEN NOT p_is_active THEN FALSE
            WHEN is_default THEN TRUE
            WHEN NOT EXISTS (
                SELECT 1
                FROM public.warehouses active_default
                WHERE active_default.business_id = p_business_id
                  AND active_default.id <> p_warehouse_id
                  AND active_default.is_active = TRUE
                  AND active_default.is_default = TRUE
                  AND active_default.deleted_at IS NULL
            ) THEN TRUE
            ELSE FALSE
        END,
        updated_at = NOW(),
        updated_by = p_actor_user_id
    WHERE id = p_warehouse_id
      AND business_id = p_business_id
    RETURNING * INTO v_warehouse;

    INSERT INTO public.audit_logs (
        business_id, user_id, action, table_name, record_id, old_values, new_values
    )
    VALUES (
        p_business_id, p_actor_user_id,
        CASE WHEN p_is_active THEN 'WAREHOUSE_ACTIVATED' ELSE 'WAREHOUSE_DEACTIVATED' END,
        'warehouses', v_warehouse.id, TO_JSONB(v_old), TO_JSONB(v_warehouse)
    );

    RETURN (
        SELECT TO_JSONB(w) || JSONB_BUILD_OBJECT('branch_name', br.branch_name)
        FROM public.warehouses w
        JOIN public.branches br
          ON br.business_id = w.business_id AND br.id = w.branch_id
        WHERE w.id = v_warehouse.id
    );
END;
$function$;

ALTER FUNCTION public.fn_warehouse_set_status(UUID, UUID, UUID, BOOLEAN)
    OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_warehouse_set_status(UUID, UUID, UUID, BOOLEAN)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_warehouse_set_status(UUID, UUID, UUID, BOOLEAN)
    TO nokshighor_app;

CREATE OR REPLACE FUNCTION public.fn_warehouse_set_default(
    p_actor_user_id UUID,
    p_business_id UUID,
    p_warehouse_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_old_default public.warehouses%ROWTYPE;
    v_warehouse public.warehouses%ROWTYPE;
BEGIN
    IF NOT public.fn_business_owner_or_super_admin_access(
        p_business_id, p_actor_user_id
    ) THEN
        RAISE EXCEPTION 'Super Admin or active business Owner access is required'
            USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_warehouse
    FROM public.warehouses
    WHERE id = p_warehouse_id
      AND business_id = p_business_id
      AND deleted_at IS NULL
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Warehouse was not found' USING ERRCODE = 'P0002';
    END IF;

    IF NOT v_warehouse.is_active THEN
        RAISE EXCEPTION 'An inactive warehouse cannot be set as default' USING ERRCODE = 'P0001';
    END IF;

    SELECT * INTO v_old_default
    FROM public.warehouses
    WHERE business_id = p_business_id
      AND is_default = TRUE
      AND deleted_at IS NULL
      AND id <> p_warehouse_id
    FOR UPDATE;

    UPDATE public.warehouses
    SET is_default = FALSE,
        updated_at = NOW(),
        updated_by = p_actor_user_id
    WHERE business_id = p_business_id
      AND is_default = TRUE
      AND deleted_at IS NULL
      AND id <> p_warehouse_id;

    UPDATE public.warehouses
    SET is_default = TRUE,
        updated_at = NOW(),
        updated_by = p_actor_user_id
    WHERE id = p_warehouse_id
      AND business_id = p_business_id
    RETURNING * INTO v_warehouse;

    INSERT INTO public.audit_logs (
        business_id, user_id, action, table_name, record_id, old_values, new_values
    )
    VALUES (
        p_business_id, p_actor_user_id, 'WAREHOUSE_DEFAULT_CHANGED', 'warehouses',
        v_warehouse.id,
        CASE WHEN v_old_default.id IS NULL THEN NULL ELSE TO_JSONB(v_old_default) END,
        TO_JSONB(v_warehouse)
    );

    RETURN (
        SELECT TO_JSONB(w) || JSONB_BUILD_OBJECT('branch_name', br.branch_name)
        FROM public.warehouses w
        JOIN public.branches br
          ON br.business_id = w.business_id AND br.id = w.branch_id
        WHERE w.id = v_warehouse.id
    );
END;
$function$;

ALTER FUNCTION public.fn_warehouse_set_default(UUID, UUID, UUID)
    OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_warehouse_set_default(UUID, UUID, UUID)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_warehouse_set_default(UUID, UUID, UUID)
    TO nokshighor_app;

COMMIT;
