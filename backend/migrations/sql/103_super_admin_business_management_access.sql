BEGIN;

GRANT SELECT (role_id, status)
ON public.business_users TO nokshighor_super_admin_manager;
GRANT SELECT (user_id)
ON public.super_admin_users TO nokshighor_owner_manager;
GRANT EXECUTE ON FUNCTION public.fn_is_super_admin(UUID)
TO nokshighor_owner_manager;
GRANT CREATE ON SCHEMA public TO nokshighor_super_admin_manager;

CREATE OR REPLACE FUNCTION public.fn_business_owner_or_super_admin_access(
    p_business_id UUID,
    p_actor_user_id UUID
)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.businesses b
        WHERE b.id = p_business_id
          AND b.status = 'active'
          AND b.deleted_at IS NULL
          AND (
              public.fn_is_super_admin(p_actor_user_id)
              OR EXISTS (
                  SELECT 1
                  FROM public.business_users bu
                  JOIN public.roles r
                    ON r.id = bu.role_id
                   AND r.business_id = bu.business_id
                  WHERE bu.business_id = p_business_id
                    AND bu.user_id = p_actor_user_id
                    AND bu.status = 'active'
                    AND LOWER(r.role_name) = 'owner'
              )
          )
    );
$$;

ALTER FUNCTION public.fn_business_owner_or_super_admin_access(UUID, UUID)
OWNER TO nokshighor_super_admin_manager;
REVOKE CREATE ON SCHEMA public FROM nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_business_owner_or_super_admin_access(UUID, UUID)
FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_business_owner_or_super_admin_access(UUID, UUID)
TO nokshighor_owner_manager, nokshighor_branch_manager;

CREATE OR REPLACE FUNCTION public.fn_owner_list(
    p_business_id UUID,
    p_actor_user_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_result JSONB;
BEGIN
    IF NOT public.fn_business_owner_or_super_admin_access(
        p_business_id, p_actor_user_id
    ) THEN
        RAISE EXCEPTION 'Active Owner or Super Admin access is required';
    END IF;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'membership_id', bu.id,
                'user_id', u.id,
                'full_name', u.full_name,
                'email', u.email,
                'phone', u.phone,
                'profile_picture', u.profile_picture,
                'status', bu.status,
                'created_at', bu.created_at,
                'updated_at', bu.updated_at
            )
            ORDER BY u.full_name
        ),
        '[]'::JSONB
    )
    INTO v_result
    FROM public.business_users bu
    JOIN public.users u ON u.id = bu.user_id
    JOIN public.roles r
      ON r.id = bu.role_id
     AND r.business_id = bu.business_id
    WHERE bu.business_id = p_business_id
      AND LOWER(r.role_name) = 'owner'
      AND NOT EXISTS (
          SELECT 1
          FROM public.super_admin_users sa
          WHERE sa.user_id = u.id
      );

    RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_owner_add(
    p_business_id UUID,
    p_actor_user_id UUID,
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
AS $$
DECLARE
    v_user_id UUID;
    v_membership_id UUID;
    v_role_id UUID;
    v_existing_status VARCHAR(20);
    v_existing_membership UUID;
    v_created_user BOOLEAN := FALSE;
BEGIN
    IF NULLIF(BTRIM(p_full_name), '') IS NULL
       OR NULLIF(BTRIM(p_email), '') IS NULL THEN
        RAISE EXCEPTION 'Owner name and email are required';
    END IF;

    PERFORM pg_advisory_xact_lock(
        hashtextextended(p_business_id::TEXT, 0)
    );

    IF NOT public.fn_business_owner_or_super_admin_access(
        p_business_id, p_actor_user_id
    ) THEN
        RAISE EXCEPTION 'Active Owner or Super Admin access is required';
    END IF;

    SELECT r.id
    INTO v_role_id
    FROM public.roles r
    JOIN public.business_role_access bra
      ON bra.business_id = r.business_id
     AND bra.role_id = r.id
    WHERE r.business_id = p_business_id
      AND LOWER(r.role_name) = 'owner'
      AND r.is_system = FALSE
    LIMIT 1;

    IF v_role_id IS NULL THEN
        RAISE EXCEPTION 'Owner role is not configured for this Business';
    END IF;

    SELECT id, status
    INTO v_user_id, v_existing_status
    FROM public.users
    WHERE LOWER(email) = LOWER(BTRIM(p_email))
      AND deleted_at IS NULL
    LIMIT 1;

    IF v_user_id IS NOT NULL THEN
        IF v_existing_status <> 'active' THEN
            RAISE EXCEPTION 'Existing User is inactive or locked';
        END IF;
    ELSE
        IF NULLIF(BTRIM(p_password_hash), '') IS NULL THEN
            RAISE EXCEPTION 'Password hash is required for a new User';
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
        ON CONFLICT (lower(email))
        WHERE deleted_at IS NULL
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
                RAISE EXCEPTION 'Unable to create or reuse User';
            END IF;
        ELSE
            v_created_user := TRUE;
        END IF;
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.super_admin_users WHERE user_id = v_user_id
    ) THEN
        RAISE EXCEPTION 'A Super Admin account cannot be assigned as a Business Owner';
    END IF;

    SELECT id
    INTO v_existing_membership
    FROM public.business_users
    WHERE business_id = p_business_id
      AND user_id = v_user_id;

    IF v_existing_membership IS NOT NULL THEN
        RAISE EXCEPTION
            'User already has a Business membership; reactivate or manage the existing membership';
    END IF;

    INSERT INTO public.business_users (
        business_id, user_id, role_id, status, created_by
    )
    VALUES (
        p_business_id, v_user_id, v_role_id, 'active', p_actor_user_id
    )
    RETURNING id INTO v_membership_id;

    INSERT INTO public.audit_logs (
        business_id, user_id, action, table_name, record_id,
        old_values, new_values
    )
    VALUES (
        p_business_id, p_actor_user_id, 'INSERT', 'business_users',
        v_membership_id, NULL,
        jsonb_build_object(
            'user_id', v_user_id,
            'full_name', p_full_name,
            'email', p_email,
            'phone', p_phone,
            'role', 'Owner',
            'status', 'active',
            'new_user_created', v_created_user
        )
    );

    RETURN jsonb_build_object(
        'membership_id', v_membership_id,
        'user_id', v_user_id,
        'full_name', (SELECT full_name FROM public.users WHERE id = v_user_id),
        'email', (SELECT email FROM public.users WHERE id = v_user_id),
        'status', 'active',
        'new_user_created', v_created_user
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_owner_set_status(
    p_business_id UUID,
    p_actor_user_id UUID,
    p_membership_id UUID,
    p_status VARCHAR
)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_old_status VARCHAR(20);
    v_user_id UUID;
    v_active_owners BIGINT;
BEGIN
    IF p_status IS NULL OR p_status NOT IN ('active', 'inactive') THEN
        RAISE EXCEPTION 'Invalid Owner status';
    END IF;

    PERFORM pg_advisory_xact_lock(
        hashtextextended(p_business_id::TEXT, 0)
    );

    IF NOT public.fn_business_owner_or_super_admin_access(
        p_business_id, p_actor_user_id
    ) THEN
        RAISE EXCEPTION 'Active Owner or Super Admin access is required';
    END IF;

    SELECT bu.status, bu.user_id
    INTO v_old_status, v_user_id
    FROM public.business_users bu
    JOIN public.roles r
      ON r.id = bu.role_id
     AND r.business_id = bu.business_id
    WHERE bu.id = p_membership_id
      AND bu.business_id = p_business_id
      AND LOWER(r.role_name) = 'owner'
    FOR UPDATE OF bu;

    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Owner membership not found';
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.super_admin_users WHERE user_id = v_user_id
    ) THEN
        RAISE EXCEPTION 'Super Admin accounts cannot be managed as Business Owners';
    END IF;

    IF p_status = 'inactive' AND v_user_id = p_actor_user_id THEN
        RAISE EXCEPTION 'Owners cannot deactivate their own account';
    END IF;

    IF v_old_status = p_status THEN
        RETURN jsonb_build_object(
            'membership_id', p_membership_id,
            'user_id', v_user_id,
            'status', p_status,
            'changed', FALSE
        );
    END IF;

    IF p_status = 'inactive' THEN
        SELECT COUNT(*)
        INTO v_active_owners
        FROM public.business_users bu
        JOIN public.roles r
          ON r.id = bu.role_id
         AND r.business_id = bu.business_id
        WHERE bu.business_id = p_business_id
          AND bu.status = 'active'
          AND LOWER(r.role_name) = 'owner'
          AND NOT EXISTS (
              SELECT 1
              FROM public.super_admin_users sa
              WHERE sa.user_id = bu.user_id
          );

        IF v_active_owners <= 1 THEN
            RAISE EXCEPTION 'The last active Owner cannot be deactivated';
        END IF;
    END IF;

    UPDATE public.business_users
    SET status = p_status,
        updated_at = CURRENT_TIMESTAMP,
        updated_by = p_actor_user_id
    WHERE id = p_membership_id
      AND business_id = p_business_id;

    INSERT INTO public.audit_logs (
        business_id, user_id, action,
        table_name, record_id, old_values, new_values
    )
    VALUES (
        p_business_id, p_actor_user_id, 'UPDATE', 'business_users',
        p_membership_id,
        jsonb_build_object('user_id', v_user_id, 'status', v_old_status),
        jsonb_build_object('user_id', v_user_id, 'status', p_status)
    );

    RETURN jsonb_build_object(
        'membership_id', p_membership_id,
        'user_id', v_user_id,
        'status', p_status,
        'changed', TRUE
    );
END;
$$;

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
AS $$
DECLARE
    v_old_picture TEXT;
    v_new_picture TEXT;
BEGIN
    IF p_profile_picture IS NOT NULL
       AND (
           p_profile_picture !~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$'
           OR octet_length(decode(split_part(p_profile_picture, ',', 2), 'base64')) > 51200
       ) THEN
        RAISE EXCEPTION 'Profile picture must be a valid image no larger than 50 KB';
    END IF;

    IF NOT public.fn_business_owner_or_super_admin_access(
        p_business_id, p_actor_user_id
    ) THEN
        RAISE EXCEPTION 'Active Owner or Super Admin access is required';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.business_users bu
        JOIN public.roles r
          ON r.id = bu.role_id
         AND r.business_id = bu.business_id
        WHERE bu.business_id = p_business_id
          AND bu.user_id = p_target_user_id
          AND bu.status = 'active'
          AND LOWER(r.role_name) = 'owner'
          AND NOT EXISTS (
              SELECT 1
              FROM public.super_admin_users sa
              WHERE sa.user_id = bu.user_id
          )
    ) THEN
        RAISE EXCEPTION 'Active Owner profile not found';
    END IF;

    SELECT u.profile_picture
    INTO v_old_picture
    FROM public.users u
    WHERE u.id = p_target_user_id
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
    WHERE id = p_target_user_id
      AND status = 'active'
      AND deleted_at IS NULL
    RETURNING profile_picture INTO v_new_picture;

    INSERT INTO public.audit_logs (
        business_id, user_id, action, table_name, record_id,
        old_values, new_values
    )
    VALUES (
        p_business_id, p_actor_user_id, 'UPDATE', 'users',
        p_target_user_id,
        jsonb_build_object('has_profile_picture', v_old_picture IS NOT NULL),
        jsonb_build_object('has_profile_picture', v_new_picture IS NOT NULL)
    );

    RETURN jsonb_build_object(
        'user_id', p_target_user_id,
        'profile_picture', v_new_picture
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_branch_list(
    p_business_id UUID,
    p_actor_user_id UUID
)
RETURNS TABLE (
    id UUID,
    branch_name VARCHAR(150),
    branch_code VARCHAR(50),
    address TEXT,
    phone VARCHAR(20),
    email VARCHAR(255),
    is_default BOOLEAN,
    is_active BOOLEAN,
    created_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM public.businesses b
        WHERE b.id = p_business_id
          AND b.status = 'active'
          AND b.deleted_at IS NULL
    ) THEN
        RAISE EXCEPTION 'Business is not active' USING ERRCODE = 'P0001';
    END IF;

    IF NOT public.fn_business_owner_or_super_admin_access(
        p_business_id, p_actor_user_id
    ) THEN
        RAISE EXCEPTION 'Active Owner or Super Admin access is required'
            USING ERRCODE = 'P0001';
    END IF;

    RETURN QUERY
    SELECT br.id, br.branch_name, br.branch_code, br.address, br.phone, br.email,
           br.is_default, br.is_active, br.created_at, br.updated_at
    FROM public.branches br
    WHERE br.business_id = p_business_id
    ORDER BY br.is_default DESC, br.branch_name ASC;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_branch_create(
    p_business_id UUID,
    p_actor_user_id UUID,
    p_branch_name VARCHAR,
    p_branch_code VARCHAR DEFAULT NULL,
    p_address TEXT DEFAULT NULL,
    p_phone VARCHAR DEFAULT NULL,
    p_email VARCHAR DEFAULT NULL
)
RETURNS public.branches
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_branch public.branches%ROWTYPE;
    v_branch_name VARCHAR;
    v_branch_code VARCHAR;
BEGIN
    v_branch_name := NULLIF(BTRIM(p_branch_name), '');
    v_branch_code := NULLIF(UPPER(BTRIM(p_branch_code)), '');

    IF v_branch_name IS NULL THEN
        RAISE EXCEPTION 'Branch name is required.' USING ERRCODE = 'P0001';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.businesses
        WHERE id = p_business_id
          AND status = 'active'
          AND deleted_at IS NULL
    ) THEN
        RAISE EXCEPTION 'Active business not found.' USING ERRCODE = 'P0001';
    END IF;

    IF NOT public.fn_business_owner_or_super_admin_access(
        p_business_id, p_actor_user_id
    ) THEN
        RAISE EXCEPTION 'Active Owner or Super Admin access is required.'
            USING ERRCODE = 'P0001';
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.branches
        WHERE business_id = p_business_id
          AND LOWER(BTRIM(branch_name)) = LOWER(v_branch_name)
    ) THEN
        RAISE EXCEPTION 'A branch with this name already exists.' USING ERRCODE = 'P0001';
    END IF;

    IF v_branch_code IS NOT NULL AND EXISTS (
        SELECT 1 FROM public.branches
        WHERE business_id = p_business_id
          AND UPPER(BTRIM(branch_code)) = v_branch_code
    ) THEN
        RAISE EXCEPTION 'A branch with this code already exists.' USING ERRCODE = 'P0001';
    END IF;

    INSERT INTO public.branches (
        business_id, branch_name, branch_code, address, phone, email,
        is_default, is_active, created_by
    )
    VALUES (
        p_business_id, v_branch_name, v_branch_code,
        NULLIF(BTRIM(p_address), ''), NULLIF(BTRIM(p_phone), ''),
        NULLIF(BTRIM(p_email), ''), FALSE, TRUE, p_actor_user_id
    )
    RETURNING * INTO v_branch;

    INSERT INTO public.audit_logs (
        business_id, user_id, action, table_name, record_id, old_values, new_values
    )
    VALUES (
        p_business_id, p_actor_user_id, 'BRANCH_CREATED', 'branches',
        v_branch.id, NULL, TO_JSONB(v_branch)
    );

    RETURN v_branch;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_branch_update(
    p_business_id UUID,
    p_actor_user_id UUID,
    p_branch_id UUID,
    p_branch_name VARCHAR,
    p_branch_code VARCHAR,
    p_address TEXT,
    p_phone VARCHAR,
    p_email VARCHAR
)
RETURNS public.branches
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_branch public.branches%ROWTYPE;
    v_old_branch public.branches%ROWTYPE;
    v_branch_name VARCHAR;
    v_branch_code VARCHAR;
BEGIN
    v_branch_name := NULLIF(BTRIM(p_branch_name), '');
    v_branch_code := NULLIF(UPPER(BTRIM(p_branch_code)), '');

    IF v_branch_name IS NULL THEN
        RAISE EXCEPTION 'Branch name is required.' USING ERRCODE = 'P0001';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.businesses
        WHERE id = p_business_id
          AND status = 'active'
          AND deleted_at IS NULL
    ) THEN
        RAISE EXCEPTION 'Active business not found.' USING ERRCODE = 'P0001';
    END IF;

    IF NOT public.fn_business_owner_or_super_admin_access(
        p_business_id, p_actor_user_id
    ) THEN
        RAISE EXCEPTION 'Active Owner or Super Admin access is required.'
            USING ERRCODE = 'P0001';
    END IF;

    SELECT * INTO v_old_branch
    FROM public.branches
    WHERE id = p_branch_id AND business_id = p_business_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Branch not found.' USING ERRCODE = 'P0001';
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.branches
        WHERE business_id = p_business_id
          AND id <> p_branch_id
          AND LOWER(BTRIM(branch_name)) = LOWER(v_branch_name)
    ) THEN
        RAISE EXCEPTION 'A branch with this name already exists.' USING ERRCODE = 'P0001';
    END IF;

    IF v_branch_code IS NOT NULL AND EXISTS (
        SELECT 1 FROM public.branches
        WHERE business_id = p_business_id
          AND id <> p_branch_id
          AND UPPER(BTRIM(branch_code)) = v_branch_code
    ) THEN
        RAISE EXCEPTION 'A branch with this code already exists.' USING ERRCODE = 'P0001';
    END IF;

    UPDATE public.branches
    SET branch_name = v_branch_name,
        branch_code = v_branch_code,
        address = NULLIF(BTRIM(p_address), ''),
        phone = NULLIF(BTRIM(p_phone), ''),
        email = NULLIF(BTRIM(p_email), ''),
        updated_at = CURRENT_TIMESTAMP,
        updated_by = p_actor_user_id
    WHERE id = p_branch_id AND business_id = p_business_id
    RETURNING * INTO v_branch;

    INSERT INTO public.audit_logs (
        business_id, user_id, action, table_name, record_id, old_values, new_values
    )
    VALUES (
        p_business_id, p_actor_user_id, 'BRANCH_UPDATED', 'branches',
        p_branch_id, TO_JSONB(v_old_branch), TO_JSONB(v_branch)
    );

    RETURN v_branch;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_branch_set_status(
    p_business_id UUID,
    p_actor_user_id UUID,
    p_branch_id UUID,
    p_is_active BOOLEAN
)
RETURNS public.branches
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_branch public.branches%ROWTYPE;
    v_old_branch public.branches%ROWTYPE;
    v_active_count INTEGER;
BEGIN
    IF p_is_active IS NULL THEN
        RAISE EXCEPTION 'Branch status is required.';
    END IF;

    PERFORM 1
    FROM public.businesses
    WHERE id = p_business_id
      AND status = 'active'
      AND deleted_at IS NULL
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Active business not found.';
    END IF;

    IF NOT public.fn_business_owner_or_super_admin_access(
        p_business_id, p_actor_user_id
    ) THEN
        RAISE EXCEPTION 'Active Owner or Super Admin access is required.';
    END IF;

    SELECT * INTO v_old_branch
    FROM public.branches
    WHERE id = p_branch_id AND business_id = p_business_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Branch not found.';
    END IF;

    IF v_old_branch.is_active = p_is_active THEN
        RETURN v_old_branch;
    END IF;

    IF NOT p_is_active THEN
        IF v_old_branch.is_default THEN
            RAISE EXCEPTION 'The default branch cannot be deactivated.';
        END IF;

        SELECT COUNT(*) INTO v_active_count
        FROM public.branches
        WHERE business_id = p_business_id AND is_active = TRUE;

        IF v_active_count <= 1 THEN
            RAISE EXCEPTION 'The last active branch cannot be deactivated.';
        END IF;
    END IF;

    UPDATE public.branches
    SET is_active = p_is_active,
        updated_at = CURRENT_TIMESTAMP,
        updated_by = p_actor_user_id
    WHERE id = p_branch_id AND business_id = p_business_id
    RETURNING * INTO v_branch;

    INSERT INTO public.audit_logs (
        business_id, user_id, action, table_name, record_id, old_values, new_values
    )
    VALUES (
        p_business_id, p_actor_user_id,
        CASE WHEN p_is_active THEN 'BRANCH_ACTIVATED' ELSE 'BRANCH_DEACTIVATED' END,
        'branches', p_branch_id, TO_JSONB(v_old_branch), TO_JSONB(v_branch)
    );

    RETURN v_branch;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_branch_set_default(
    p_business_id UUID,
    p_actor_user_id UUID,
    p_branch_id UUID
)
RETURNS public.branches
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_branch public.branches%ROWTYPE;
    v_old_default public.branches%ROWTYPE;
    v_new_branch public.branches%ROWTYPE;
BEGIN
    PERFORM 1
    FROM public.businesses
    WHERE id = p_business_id
      AND status = 'active'
      AND deleted_at IS NULL
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Active business not found.';
    END IF;

    IF NOT public.fn_business_owner_or_super_admin_access(
        p_business_id, p_actor_user_id
    ) THEN
        RAISE EXCEPTION 'Active Owner or Super Admin access is required.';
    END IF;

    SELECT * INTO v_branch
    FROM public.branches
    WHERE id = p_branch_id AND business_id = p_business_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Branch not found.';
    END IF;

    IF NOT v_branch.is_active THEN
        RAISE EXCEPTION 'Inactive branch cannot be set as default.';
    END IF;

    IF v_branch.is_default THEN
        RETURN v_branch;
    END IF;

    SELECT * INTO v_old_default
    FROM public.branches
    WHERE business_id = p_business_id AND is_default = TRUE
    FOR UPDATE;

    IF FOUND THEN
        UPDATE public.branches
        SET is_default = FALSE,
            updated_at = CURRENT_TIMESTAMP,
            updated_by = p_actor_user_id
        WHERE id = v_old_default.id
        RETURNING * INTO v_old_default;

        INSERT INTO public.audit_logs (
            business_id, user_id, action, table_name, record_id, old_values, new_values
        )
        VALUES (
            p_business_id, p_actor_user_id, 'BRANCH_DEFAULT_REMOVED',
            'branches', v_old_default.id,
            TO_JSONB(v_old_default) || '{"is_default": true}'::JSONB,
            TO_JSONB(v_old_default)
        );
    END IF;

    UPDATE public.branches
    SET is_default = TRUE,
        updated_at = CURRENT_TIMESTAMP,
        updated_by = p_actor_user_id
    WHERE id = p_branch_id AND business_id = p_business_id
    RETURNING * INTO v_new_branch;

    INSERT INTO public.audit_logs (
        business_id, user_id, action, table_name, record_id, old_values, new_values
    )
    VALUES (
        p_business_id, p_actor_user_id, 'BRANCH_DEFAULT_SET',
        'branches', p_branch_id, TO_JSONB(v_branch), TO_JSONB(v_new_branch)
    );

    RETURN v_new_branch;
END;
$$;

COMMIT;
