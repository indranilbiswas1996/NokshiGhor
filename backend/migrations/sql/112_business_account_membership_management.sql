BEGIN;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_roles WHERE rolname = 'nokshighor_account_manager'
    ) THEN
        CREATE ROLE nokshighor_account_manager
            NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
            NOREPLICATION NOBYPASSRLS NOINHERIT;
    END IF;
END
$$;

GRANT USAGE, CREATE ON SCHEMA public TO nokshighor_account_manager;

GRANT SELECT (id, business_name, status, deleted_at)
    ON public.businesses TO nokshighor_account_manager;
GRANT SELECT (id, full_name, email, phone, status, deleted_at)
    ON public.users TO nokshighor_account_manager;
GRANT INSERT (full_name, email, phone, password_hash, status, created_by)
    ON public.users TO nokshighor_account_manager;
GRANT SELECT (id, business_id, user_id, role_id, status, created_at)
    ON public.business_users TO nokshighor_account_manager;
GRANT INSERT (business_id, user_id, role_id, status, created_by, updated_by)
    ON public.business_users TO nokshighor_account_manager;
GRANT UPDATE (status, updated_at, updated_by)
    ON public.business_users TO nokshighor_account_manager;
GRANT SELECT (id, business_id, role_name, is_system)
    ON public.roles TO nokshighor_account_manager;
GRANT SELECT (business_id, role_id)
    ON public.business_role_access TO nokshighor_account_manager;
GRANT SELECT (id, business_id, branch_name, branch_code, is_active)
    ON public.branches TO nokshighor_account_manager;
GRANT SELECT (
    id, business_id, branch_id, business_user_id, assignment_type,
    assignment_status, effective_from, effective_to, assigned_at, assigned_by
)
    ON public.branch_user_assignments TO nokshighor_account_manager;
GRANT INSERT (
    business_id, branch_id, business_user_id, assignment_type,
    assignment_status, effective_from, assigned_at, assigned_by
)
    ON public.branch_user_assignments TO nokshighor_account_manager;
GRANT UPDATE (
    assignment_status, effective_to, revoked_at, revoked_by, revocation_reason
)
    ON public.branch_user_assignments TO nokshighor_account_manager;
GRANT INSERT (
    business_id, user_id, action, table_name, record_id, old_values, new_values
)
    ON public.audit_logs TO nokshighor_account_manager;
GRANT EXECUTE ON FUNCTION public.fn_is_super_admin(UUID)
    TO nokshighor_account_manager;

CREATE OR REPLACE FUNCTION public.fn_accounts_assert_manager(
    p_actor_user_id UUID,
    p_actor_business_id UUID,
    p_target_business_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
BEGIN
    IF public.fn_is_super_admin(p_actor_user_id) THEN
        RETURN TRUE;
    END IF;

    IF p_actor_business_id IS NULL
       OR p_actor_business_id <> p_target_business_id
       OR NOT EXISTS (
            SELECT 1
            FROM public.business_users bu
            JOIN public.businesses b ON b.id = bu.business_id
            JOIN public.roles r ON r.id = bu.role_id
            JOIN public.users u ON u.id = bu.user_id
            WHERE bu.business_id = p_actor_business_id
              AND bu.user_id = p_actor_user_id
              AND bu.status = 'active'
              AND b.status = 'active'
              AND b.deleted_at IS NULL
              AND u.status = 'active'
              AND u.deleted_at IS NULL
              AND LOWER(BTRIM(r.role_name)) = 'owner'
              AND r.business_id = bu.business_id
              AND NOT r.is_system
       ) THEN
        RAISE EXCEPTION 'Active Business Owner access is required'
            USING ERRCODE = '42501';
    END IF;

    RETURN TRUE;
END;
$function$;

ALTER FUNCTION public.fn_accounts_assert_manager(UUID, UUID, UUID)
    OWNER TO nokshighor_account_manager;

CREATE OR REPLACE FUNCTION public.fn_accounts_list(
    p_actor_user_id UUID,
    p_actor_business_id UUID,
    p_business_filter UUID DEFAULT NULL,
    p_branch_filter UUID DEFAULT NULL,
    p_search TEXT DEFAULT NULL,
    p_status_filter VARCHAR DEFAULT NULL,
    p_limit INTEGER DEFAULT 100,
    p_offset INTEGER DEFAULT 0
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_is_super_admin BOOLEAN;
    v_businesses JSONB;
    v_branches JSONB;
    v_items JSONB;
    v_total_count BIGINT;
    v_limit INTEGER := LEAST(GREATEST(COALESCE(p_limit, 100), 1), 100);
    v_offset INTEGER := GREATEST(COALESCE(p_offset, 0), 0);
BEGIN
    v_is_super_admin := public.fn_is_super_admin(p_actor_user_id);

    IF NOT v_is_super_admin THEN
        PERFORM public.fn_accounts_assert_manager(
            p_actor_user_id, p_actor_business_id, p_actor_business_id
        );
        IF p_business_filter IS NOT NULL
           AND p_business_filter <> p_actor_business_id THEN
            RAISE EXCEPTION 'Owners can only view accounts in their own Business'
                USING ERRCODE = '42501';
        END IF;
    END IF;

    IF p_status_filter IS NOT NULL
       AND p_status_filter NOT IN ('active', 'inactive') THEN
        RAISE EXCEPTION 'Invalid account status filter'
            USING ERRCODE = '22023';
    END IF;

    IF p_branch_filter IS NOT NULL AND NOT EXISTS (
        SELECT 1
        FROM public.branches br
        WHERE br.id = p_branch_filter
          AND (
              (v_is_super_admin AND (
                  p_business_filter IS NULL
                  OR br.business_id = p_business_filter
              ))
              OR (
                  NOT v_is_super_admin
                  AND br.business_id = p_actor_business_id
              )
          )
    ) THEN
        RAISE EXCEPTION 'Branch filter does not belong to an accessible Business'
            USING ERRCODE = '22023';
    END IF;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'id', b.id,
                'business_name', b.business_name,
                'status', b.status
            )
            ORDER BY b.business_name
        ),
        '[]'::JSONB
    )
    INTO v_businesses
    FROM public.businesses b
    WHERE b.deleted_at IS NULL
      AND (
          v_is_super_admin
          OR b.id = p_actor_business_id
      );

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'id', br.id,
                'business_id', br.business_id,
                'business_name', b.business_name,
                'branch_name', br.branch_name,
                'branch_code', br.branch_code,
                'is_active', br.is_active
            )
            ORDER BY b.business_name, br.branch_name
        ),
        '[]'::JSONB
    )
    INTO v_branches
    FROM public.branches br
    JOIN public.businesses b ON b.id = br.business_id
    WHERE b.deleted_at IS NULL
      AND (
          v_is_super_admin
          OR b.id = p_actor_business_id
      )
      AND (
          p_business_filter IS NULL
          OR br.business_id = p_business_filter
      );

    WITH filtered_accounts AS (
        SELECT
            bu.id AS membership_id,
            bu.user_id,
            u.full_name,
            u.email,
            u.phone,
            u.status AS login_status,
            bu.status AS membership_status,
            bu.created_at,
            b.id AS business_id,
            b.business_name,
            r.role_name,
            COALESCE((
                SELECT jsonb_agg(
                    jsonb_build_object(
                        'assignment_id', a.id,
                        'branch_id', br.id,
                        'branch_name', br.branch_name
                    )
                    ORDER BY br.branch_name
                )
                FROM public.branch_user_assignments a
                JOIN public.branches br
                  ON br.id = a.branch_id
                 AND br.business_id = a.business_id
                WHERE a.business_id = bu.business_id
                  AND a.business_user_id = bu.id
                  AND a.assignment_type = 'branch_admin'
                  AND a.assignment_status = 'active'
            ), '[]'::JSONB) AS branches
        FROM public.business_users bu
        JOIN public.users u ON u.id = bu.user_id
        JOIN public.roles r ON r.id = bu.role_id
        JOIN public.businesses b ON b.id = bu.business_id
        WHERE b.deleted_at IS NULL
          AND u.deleted_at IS NULL
          AND (
              v_is_super_admin
              OR bu.business_id = p_actor_business_id
          )
          AND (
              p_business_filter IS NULL
              OR bu.business_id = p_business_filter
          )
          AND (
              p_status_filter IS NULL
              OR bu.status = p_status_filter
          )
          AND (
              p_branch_filter IS NULL
              OR LOWER(BTRIM(r.role_name)) = 'owner'
              OR EXISTS (
                  SELECT 1
                  FROM public.branch_user_assignments a
                  WHERE a.business_id = bu.business_id
                    AND a.business_user_id = bu.id
                    AND a.branch_id = p_branch_filter
                    AND a.assignment_type = 'branch_admin'
                    AND a.assignment_status = 'active'
              )
          )
          AND (
              NULLIF(BTRIM(p_search), '') IS NULL
              OR CONCAT_WS(
                  ' ', u.full_name, u.email, u.phone,
                  r.role_name, b.business_name
              ) ILIKE '%' || BTRIM(p_search) || '%'
          )
    )
    SELECT COUNT(*)
    INTO v_total_count
    FROM filtered_accounts;

    WITH filtered_accounts AS (
        SELECT
            bu.id AS membership_id,
            bu.user_id,
            u.full_name,
            u.email,
            u.phone,
            u.status AS login_status,
            bu.status AS membership_status,
            bu.created_at,
            b.id AS business_id,
            b.business_name,
            r.role_name,
            COALESCE((
                SELECT jsonb_agg(
                    jsonb_build_object(
                        'assignment_id', a.id,
                        'branch_id', br.id,
                        'branch_name', br.branch_name
                    )
                    ORDER BY br.branch_name
                )
                FROM public.branch_user_assignments a
                JOIN public.branches br
                  ON br.id = a.branch_id
                 AND br.business_id = a.business_id
                WHERE a.business_id = bu.business_id
                  AND a.business_user_id = bu.id
                  AND a.assignment_type = 'branch_admin'
                  AND a.assignment_status = 'active'
            ), '[]'::JSONB) AS branches
        FROM public.business_users bu
        JOIN public.users u ON u.id = bu.user_id
        JOIN public.roles r ON r.id = bu.role_id
        JOIN public.businesses b ON b.id = bu.business_id
        WHERE b.deleted_at IS NULL
          AND u.deleted_at IS NULL
          AND (v_is_super_admin OR bu.business_id = p_actor_business_id)
          AND (p_business_filter IS NULL OR bu.business_id = p_business_filter)
          AND (p_status_filter IS NULL OR bu.status = p_status_filter)
          AND (
              p_branch_filter IS NULL
              OR LOWER(BTRIM(r.role_name)) = 'owner'
              OR EXISTS (
                  SELECT 1
                  FROM public.branch_user_assignments a
                  WHERE a.business_id = bu.business_id
                    AND a.business_user_id = bu.id
                    AND a.branch_id = p_branch_filter
                    AND a.assignment_type = 'branch_admin'
                    AND a.assignment_status = 'active'
              )
          )
          AND (
              NULLIF(BTRIM(p_search), '') IS NULL
              OR CONCAT_WS(
                  ' ', u.full_name, u.email, u.phone,
                  r.role_name, b.business_name
              ) ILIKE '%' || BTRIM(p_search) || '%'
          )
    )
    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'membership_id', page.membership_id,
                'user_id', page.user_id,
                'full_name', page.full_name,
                'email', page.email,
                'phone', page.phone,
                'login_status', page.login_status,
                'status', page.membership_status,
                'created_at', page.created_at,
                'business_id', page.business_id,
                'business_name', page.business_name,
                'role_name', page.role_name,
                'branches', page.branches
            )
            ORDER BY page.business_name, page.full_name, page.email
        ),
        '[]'::JSONB
    )
    INTO v_items
    FROM (
        SELECT *
        FROM filtered_accounts
        ORDER BY business_name, full_name, email
        LIMIT v_limit OFFSET v_offset
    ) page;

    RETURN jsonb_build_object(
        'items', v_items,
        'total_count', v_total_count,
        'businesses', v_businesses,
        'branches', v_branches,
        'limit', v_limit,
        'offset', v_offset
    );
END;
$function$;

ALTER FUNCTION public.fn_accounts_list(UUID, UUID, UUID, UUID, TEXT, VARCHAR, INTEGER, INTEGER)
    OWNER TO nokshighor_account_manager;

CREATE OR REPLACE FUNCTION public.fn_accounts_create(
    p_actor_user_id UUID,
    p_actor_business_id UUID,
    p_business_id UUID,
    p_role_name VARCHAR,
    p_branch_id UUID,
    p_full_name VARCHAR,
    p_email VARCHAR,
    p_phone VARCHAR,
    p_password_hash TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_is_super_admin BOOLEAN;
    v_user_id UUID;
    v_membership_id UUID;
    v_role_id UUID;
    v_existing_status VARCHAR;
    v_created_user BOOLEAN := FALSE;
    v_normalized_role TEXT := LOWER(BTRIM(p_role_name));
BEGIN
    v_is_super_admin := public.fn_is_super_admin(p_actor_user_id);
    PERFORM public.fn_accounts_assert_manager(
        p_actor_user_id, p_actor_business_id, p_business_id
    );

    IF v_normalized_role NOT IN ('owner', 'branch admin') THEN
        RAISE EXCEPTION 'Only Owner and Branch Admin memberships can be created'
            USING ERRCODE = '22023';
    END IF;

    IF NOT v_is_super_admin AND v_normalized_role <> 'branch admin' THEN
        RAISE EXCEPTION 'Owners may only create Branch Admin memberships'
            USING ERRCODE = '42501';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.businesses b
        WHERE b.id = p_business_id
          AND b.status = 'active'
          AND b.deleted_at IS NULL
    ) THEN
        RAISE EXCEPTION 'Accounts can only be created in an active Business'
            USING ERRCODE = '22023';
    END IF;

    IF v_normalized_role = 'branch admin' THEN
        IF p_branch_id IS NULL OR NOT EXISTS (
            SELECT 1
            FROM public.branches br
            WHERE br.id = p_branch_id
              AND br.business_id = p_business_id
              AND br.is_active
        ) THEN
            RAISE EXCEPTION 'Select an active Branch for the Branch Admin'
                USING ERRCODE = '22023';
        END IF;
    ELSIF p_branch_id IS NOT NULL THEN
        RAISE EXCEPTION 'Owner memberships are available to all Branches'
            USING ERRCODE = '22023';
    END IF;

    SELECT r.id
    INTO v_role_id
    FROM public.roles r
    JOIN public.business_role_access bra
      ON bra.business_id = r.business_id
     AND bra.role_id = r.id
    WHERE r.business_id = p_business_id
      AND LOWER(BTRIM(r.role_name)) = v_normalized_role
      AND NOT r.is_system
    LIMIT 1;

    IF v_role_id IS NULL THEN
        RAISE EXCEPTION 'The selected membership role is not configured for this Business'
            USING ERRCODE = '22023';
    END IF;

    SELECT id, status
    INTO v_user_id, v_existing_status
    FROM public.users
    WHERE LOWER(email) = LOWER(BTRIM(p_email))
      AND deleted_at IS NULL
    LIMIT 1;

    IF v_user_id IS NOT NULL THEN
        IF v_existing_status <> 'active' THEN
            RAISE EXCEPTION 'An inactive login account cannot be added'
                USING ERRCODE = '22023';
        END IF;
    ELSE
        IF NULLIF(BTRIM(p_full_name), '') IS NULL
           OR NULLIF(BTRIM(p_password_hash), '') IS NULL THEN
            RAISE EXCEPTION 'Name and password are required for a new login account'
                USING ERRCODE = '22023';
        END IF;

        INSERT INTO public.users (
            full_name, email, phone, password_hash, status, created_by
        )
        VALUES (
            BTRIM(p_full_name),
            LOWER(BTRIM(p_email)),
            NULLIF(BTRIM(p_phone), ''),
            p_password_hash,
            'active',
            p_actor_user_id
        )
        ON CONFLICT (LOWER(email)) WHERE deleted_at IS NULL
        DO NOTHING
        RETURNING id INTO v_user_id;

        IF v_user_id IS NULL THEN
            SELECT id, status
            INTO v_user_id, v_existing_status
            FROM public.users
            WHERE LOWER(email) = LOWER(BTRIM(p_email))
              AND deleted_at IS NULL
            LIMIT 1;
            IF v_user_id IS NULL OR v_existing_status <> 'active' THEN
                RAISE EXCEPTION 'Unable to create or reuse this login account'
                    USING ERRCODE = '22023';
            END IF;
        ELSE
            v_created_user := TRUE;
        END IF;
    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.business_users bu
        WHERE bu.business_id = p_business_id
          AND bu.user_id = v_user_id
    ) THEN
        RAISE EXCEPTION 'This user already has a membership in the selected Business'
            USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.business_users (
        business_id, user_id, role_id, status, created_by, updated_by
    )
    VALUES (
        p_business_id, v_user_id, v_role_id, 'active',
        p_actor_user_id, p_actor_user_id
    )
    RETURNING id INTO v_membership_id;

    IF v_normalized_role = 'branch admin' THEN
        INSERT INTO public.branch_user_assignments (
            business_id, branch_id, business_user_id, assignment_type,
            assignment_status, effective_from, assigned_at, assigned_by
        )
        VALUES (
            p_business_id, p_branch_id, v_membership_id, 'branch_admin',
            'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, p_actor_user_id
        );
    END IF;

    INSERT INTO public.audit_logs (
        business_id, user_id, action, table_name, record_id,
        old_values, new_values
    )
    VALUES (
        p_business_id, p_actor_user_id, 'ACCOUNT_MEMBERSHIP_CREATED',
        'business_users', v_membership_id, NULL,
        jsonb_build_object(
            'membership_id', v_membership_id,
            'user_id', v_user_id,
            'role_name', p_role_name,
            'branch_id', p_branch_id,
            'status', 'active',
            'new_login_created', v_created_user
        )
    );

    RETURN jsonb_build_object(
        'membership_id', v_membership_id,
        'user_id', v_user_id,
        'full_name', (SELECT u.full_name FROM public.users u WHERE u.id = v_user_id),
        'email', (SELECT u.email FROM public.users u WHERE u.id = v_user_id),
        'role_name', p_role_name,
        'status', 'active',
        'new_login_created', v_created_user
    );
END;
$function$;

ALTER FUNCTION public.fn_accounts_create(UUID, UUID, UUID, VARCHAR, UUID, VARCHAR, VARCHAR, VARCHAR, TEXT)
    OWNER TO nokshighor_account_manager;

CREATE OR REPLACE FUNCTION public.fn_accounts_set_status(
    p_actor_user_id UUID,
    p_actor_business_id UUID,
    p_membership_id UUID,
    p_status VARCHAR
)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_membership_id UUID;
    v_business_id UUID;
    v_user_id UUID;
    v_role_id UUID;
    v_membership_status VARCHAR;
    v_role_name VARCHAR;
BEGIN
    SELECT bu.id, bu.business_id, bu.user_id, bu.role_id, bu.status
    INTO v_membership_id, v_business_id, v_user_id, v_role_id, v_membership_status
    FROM public.business_users bu
    WHERE bu.id = p_membership_id
    FOR UPDATE OF bu;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Account membership not found'
            USING ERRCODE = '22023';
    END IF;

    SELECT r.role_name
    INTO v_role_name
    FROM public.roles r
    WHERE r.id = v_role_id;

    PERFORM public.fn_accounts_assert_manager(
        p_actor_user_id, p_actor_business_id, v_business_id
    );

    IF p_status NOT IN ('active', 'inactive') THEN
        RAISE EXCEPTION 'Account status must be active or inactive'
            USING ERRCODE = '22023';
    END IF;

    IF p_status = 'inactive' AND v_user_id = p_actor_user_id THEN
        RAISE EXCEPTION 'You cannot deactivate your own Business membership'
            USING ERRCODE = '42501';
    END IF;

    IF p_status = 'inactive' AND LOWER(BTRIM(v_role_name)) = 'owner'
       AND NOT EXISTS (
            SELECT 1
            FROM public.business_users other_membership
            JOIN public.roles other_role ON other_role.id = other_membership.role_id
            JOIN public.users other_user ON other_user.id = other_membership.user_id
            WHERE other_membership.business_id = v_business_id
              AND other_membership.id <> v_membership_id
              AND other_membership.status = 'active'
              AND other_user.status = 'active'
              AND other_user.deleted_at IS NULL
              AND LOWER(BTRIM(other_role.role_name)) = 'owner'
              AND NOT other_role.is_system
       ) THEN
        RAISE EXCEPTION 'The last active Owner membership cannot be deactivated'
            USING ERRCODE = '22023';
    END IF;

    UPDATE public.business_users
    SET status = p_status,
        updated_at = CURRENT_TIMESTAMP,
        updated_by = p_actor_user_id
    WHERE id = v_membership_id;

    INSERT INTO public.audit_logs (
        business_id, user_id, action, table_name, record_id,
        old_values, new_values
    )
    VALUES (
        v_business_id, p_actor_user_id, 'ACCOUNT_MEMBERSHIP_STATUS',
        'business_users', v_membership_id,
        jsonb_build_object('status', v_membership_status),
        jsonb_build_object('status', p_status)
    );

    RETURN jsonb_build_object(
        'membership_id', v_membership_id,
        'status', p_status
    );
END;
$function$;

ALTER FUNCTION public.fn_accounts_set_status(UUID, UUID, UUID, VARCHAR)
    OWNER TO nokshighor_account_manager;

CREATE OR REPLACE FUNCTION public.fn_accounts_update_branches(
    p_actor_user_id UUID,
    p_actor_business_id UUID,
    p_membership_id UUID,
    p_branch_ids UUID[]
)
RETURNS BOOLEAN
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_membership_id UUID;
    v_business_id UUID;
    v_role_id UUID;
    v_membership_status VARCHAR;
    v_role_name VARCHAR;
    v_now TIMESTAMPTZ := CURRENT_TIMESTAMP;
    v_old_branch_ids JSONB;
    v_new_branch_ids JSONB;
BEGIN
    SELECT bu.id, bu.business_id, bu.role_id, bu.status
    INTO v_membership_id, v_business_id, v_role_id, v_membership_status
    FROM public.business_users bu
    WHERE bu.id = p_membership_id
    FOR UPDATE OF bu;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Account membership not found'
            USING ERRCODE = '22023';
    END IF;

    SELECT r.role_name
    INTO v_role_name
    FROM public.roles r
    WHERE r.id = v_role_id;

    PERFORM public.fn_accounts_assert_manager(
        p_actor_user_id, p_actor_business_id, v_business_id
    );

    IF LOWER(BTRIM(v_role_name)) <> 'branch admin'
       OR v_membership_status <> 'active' THEN
        RAISE EXCEPTION 'Only active Branch Admin memberships can be edited'
            USING ERRCODE = '22023';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM unnest(COALESCE(p_branch_ids, ARRAY[]::UUID[])) AS selected_branch(id)
        LEFT JOIN public.branches br
          ON br.id = selected_branch.id
         AND br.business_id = v_business_id
         AND br.is_active
        WHERE br.id IS NULL
    ) THEN
        RAISE EXCEPTION 'All selected Branches must be active and belong to this Business'
            USING ERRCODE = '22023';
    END IF;

    SELECT COALESCE(jsonb_agg(a.branch_id ORDER BY a.branch_id), '[]'::JSONB)
    INTO v_old_branch_ids
    FROM public.branch_user_assignments a
    WHERE a.business_id = v_business_id
      AND a.business_user_id = v_membership_id
      AND a.assignment_type = 'branch_admin'
      AND a.assignment_status = 'active';

    UPDATE public.branch_user_assignments a
    SET assignment_status = 'revoked',
        effective_to = v_now,
        revoked_at = v_now,
        revoked_by = p_actor_user_id,
        revocation_reason = 'Updated through Accounts'
    WHERE a.business_id = v_business_id
      AND a.business_user_id = v_membership_id
      AND a.assignment_type = 'branch_admin'
      AND a.assignment_status = 'active'
      AND NOT (a.branch_id = ANY(COALESCE(p_branch_ids, ARRAY[]::UUID[])));

    INSERT INTO public.branch_user_assignments (
        business_id, branch_id, business_user_id, assignment_type,
        assignment_status, effective_from, assigned_at, assigned_by
    )
    SELECT
        v_business_id,
        selected_branch.id,
        v_membership_id,
        'branch_admin',
        'active',
        v_now,
        v_now,
        p_actor_user_id
    FROM (
        SELECT DISTINCT unnest(COALESCE(p_branch_ids, ARRAY[]::UUID[])) AS id
    ) selected_branch
    WHERE NOT EXISTS (
        SELECT 1
        FROM public.branch_user_assignments a
        WHERE a.business_id = v_business_id
          AND a.business_user_id = v_membership_id
          AND a.branch_id = selected_branch.id
          AND a.assignment_type = 'branch_admin'
          AND a.assignment_status = 'active'
    );

    SELECT COALESCE(jsonb_agg(a.branch_id ORDER BY a.branch_id), '[]'::JSONB)
    INTO v_new_branch_ids
    FROM public.branch_user_assignments a
    WHERE a.business_id = v_business_id
      AND a.business_user_id = v_membership_id
      AND a.assignment_type = 'branch_admin'
      AND a.assignment_status = 'active';

    INSERT INTO public.audit_logs (
        business_id, user_id, action, table_name, record_id,
        old_values, new_values
    )
    VALUES (
        v_business_id, p_actor_user_id, 'ACCOUNT_BRANCH_ACCESS_UPDATED',
        'branch_user_assignments', v_membership_id,
        jsonb_build_object('branch_ids', v_old_branch_ids),
        jsonb_build_object('branch_ids', v_new_branch_ids)
    );

    RETURN TRUE;
END;
$function$;

ALTER FUNCTION public.fn_accounts_update_branches(UUID, UUID, UUID, UUID[])
    OWNER TO nokshighor_account_manager;

REVOKE CREATE ON SCHEMA public FROM nokshighor_account_manager;

REVOKE ALL ON FUNCTION public.fn_accounts_assert_manager(UUID, UUID, UUID)
    FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_accounts_list(UUID, UUID, UUID, UUID, TEXT, VARCHAR, INTEGER, INTEGER)
    FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_accounts_create(UUID, UUID, UUID, VARCHAR, UUID, VARCHAR, VARCHAR, VARCHAR, TEXT)
    FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_accounts_set_status(UUID, UUID, UUID, VARCHAR)
    FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_accounts_update_branches(UUID, UUID, UUID, UUID[])
    FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.fn_accounts_list(UUID, UUID, UUID, UUID, TEXT, VARCHAR, INTEGER, INTEGER)
    TO nokshighor_app;
GRANT EXECUTE ON FUNCTION public.fn_accounts_create(UUID, UUID, UUID, VARCHAR, UUID, VARCHAR, VARCHAR, VARCHAR, TEXT)
    TO nokshighor_app;
GRANT EXECUTE ON FUNCTION public.fn_accounts_set_status(UUID, UUID, UUID, VARCHAR)
    TO nokshighor_app;
GRANT EXECUTE ON FUNCTION public.fn_accounts_update_branches(UUID, UUID, UUID, UUID[])
    TO nokshighor_app;

COMMIT;
