BEGIN;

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
    IF NULLIF(BTRIM(p_email), '') IS NULL THEN
        RAISE EXCEPTION 'Owner email is required';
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
        IF NULLIF(BTRIM(p_full_name), '') IS NULL THEN
            RAISE EXCEPTION 'Owner name is required for a new User';
        END IF;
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

    SELECT id
    INTO v_existing_membership
    FROM public.business_users
    WHERE business_id = p_business_id
      AND user_id = v_user_id;

    IF v_existing_membership IS NOT NULL THEN
        RAISE EXCEPTION
            'User already has a Business membership. Reactivate or manage the existing membership';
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

CREATE OR REPLACE FUNCTION public.fn_super_admin_business_owner_add(
    p_actor_user_id UUID,
    p_business_id UUID,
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
    v_created_user BOOLEAN := FALSE;
BEGIN
    IF NOT public.fn_is_super_admin(p_actor_user_id) THEN
        RAISE EXCEPTION 'Super Admin access is required';
    END IF;

    IF NULLIF(BTRIM(p_email), '') IS NULL THEN
        RAISE EXCEPTION 'Owner email is required';
    END IF;

    PERFORM pg_advisory_xact_lock(
        hashtextextended(p_business_id::TEXT, 0)
    );

    IF NOT EXISTS (
        SELECT 1
        FROM public.businesses
        WHERE id = p_business_id
          AND status = 'active'
          AND deleted_at IS NULL
    ) THEN
        RAISE EXCEPTION 'Business not found or inactive';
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
        IF NULLIF(BTRIM(p_full_name), '') IS NULL THEN
            RAISE EXCEPTION 'Owner name is required for a new User';
        END IF;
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
        SELECT 1
        FROM public.business_users
        WHERE business_id = p_business_id
          AND user_id = v_user_id
    ) THEN
        RAISE EXCEPTION
            'User already has a Business membership. Reactivate or manage the existing membership';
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
        'full_name', (
            SELECT full_name FROM public.users WHERE id = v_user_id
        ),
        'email', (
            SELECT email FROM public.users WHERE id = v_user_id
        ),
        'status', 'active',
        'new_user_created', v_created_user
    );
END;
$$;

COMMIT;
