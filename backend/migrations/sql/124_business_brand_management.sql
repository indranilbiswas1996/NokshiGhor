BEGIN;

CREATE TABLE public.business_brands (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    business_id UUID NOT NULL
        REFERENCES public.businesses(id) ON DELETE RESTRICT,
    brand_name VARCHAR(100) NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
    updated_at TIMESTAMPTZ,
    updated_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
    CONSTRAINT uq_business_brands_business_id
        UNIQUE (business_id, id)
);

CREATE UNIQUE INDEX uq_business_brands_name
    ON public.business_brands (business_id, LOWER(BTRIM(brand_name)));

CREATE INDEX idx_business_brands_business_active
    ON public.business_brands (business_id, is_active);

GRANT SELECT, INSERT, UPDATE
    ON public.business_brands
    TO nokshighor_super_admin_manager;

CREATE OR REPLACE FUNCTION public.fn_business_brand_list(
    p_actor_user_id UUID,
    p_business_id UUID
)
RETURNS TABLE (
    id UUID,
    business_id UUID,
    brand_name VARCHAR(100),
    is_active BOOLEAN
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_is_super_admin BOOLEAN;
    v_can_manage BOOLEAN := FALSE;
BEGIN
    IF p_actor_user_id IS NULL OR p_business_id IS NULL THEN
        RAISE EXCEPTION 'User and business are required' USING ERRCODE = '42501';
    END IF;

    v_is_super_admin := public.fn_is_super_admin(p_actor_user_id);

    IF NOT EXISTS (
        SELECT 1
        FROM public.businesses AS b
        WHERE b.id = p_business_id
          AND b.status = 'active'
          AND b.deleted_at IS NULL
    ) THEN
        RAISE EXCEPTION 'Active business was not found' USING ERRCODE = 'P0002';
    END IF;

    IF NOT v_is_super_admin THEN
        v_can_manage := EXISTS (
            SELECT 1
            FROM public.business_users AS bu
            JOIN public.roles AS r ON r.id = bu.role_id
            WHERE bu.user_id = p_actor_user_id
              AND bu.business_id = p_business_id
              AND bu.status = 'active'
              AND LOWER(BTRIM(r.role_name)) = 'owner'
        );

        IF NOT v_can_manage AND NOT EXISTS (
            SELECT 1
            FROM public.business_users AS bu
            JOIN public.roles AS r ON r.id = bu.role_id
            WHERE bu.user_id = p_actor_user_id
              AND bu.business_id = p_business_id
              AND bu.status = 'active'
              AND LOWER(BTRIM(r.role_name)) IN ('owner', 'branch admin')
        ) THEN
            RAISE EXCEPTION 'Active Owner or Branch Admin membership is required'
                USING ERRCODE = '42501';
        END IF;
    ELSE
        v_can_manage := TRUE;
    END IF;

    RETURN QUERY
    SELECT bb.id, bb.business_id, bb.brand_name, bb.is_active
    FROM public.business_brands AS bb
    WHERE bb.business_id = p_business_id
      AND (v_can_manage OR bb.is_active)
    ORDER BY LOWER(bb.brand_name), bb.id;
END;
$function$;

ALTER FUNCTION public.fn_business_brand_list(UUID, UUID)
    OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_business_brand_list(UUID, UUID)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_business_brand_list(UUID, UUID)
    TO nokshighor_app;

CREATE OR REPLACE FUNCTION public.fn_business_brand_create(
    p_actor_user_id UUID,
    p_business_id UUID,
    p_brand_name VARCHAR
)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_name VARCHAR(100) := BTRIM(p_brand_name);
    v_id UUID;
BEGIN
    IF p_actor_user_id IS NULL OR p_business_id IS NULL
       OR NOT public.fn_is_super_admin(p_actor_user_id) AND NOT EXISTS (
            SELECT 1
            FROM public.business_users AS bu
            JOIN public.roles AS r ON r.id = bu.role_id
            JOIN public.businesses AS b ON b.id = bu.business_id
            WHERE bu.user_id = p_actor_user_id
              AND bu.business_id = p_business_id
              AND bu.status = 'active'
              AND LOWER(BTRIM(r.role_name)) = 'owner'
              AND b.status = 'active'
              AND b.deleted_at IS NULL
       )
    THEN
        RAISE EXCEPTION 'Super Admin or active business Owner access is required'
            USING ERRCODE = '42501';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM public.businesses AS b
        WHERE b.id = p_business_id AND b.status = 'active' AND b.deleted_at IS NULL
    ) THEN
        RAISE EXCEPTION 'Active business was not found' USING ERRCODE = 'P0002';
    END IF;
    IF v_name IS NULL OR v_name = '' THEN
        RAISE EXCEPTION 'Brand name is required';
    END IF;

    INSERT INTO public.business_brands (business_id, brand_name, created_by)
    VALUES (p_business_id, v_name, p_actor_user_id)
    RETURNING id INTO v_id;

    INSERT INTO public.audit_logs (
        business_id, user_id, action, table_name, record_id, new_values
    )
    VALUES (
        p_business_id,
        p_actor_user_id,
        'BRAND_CREATED',
        'business_brands',
        v_id,
        jsonb_build_object('brand_name', v_name, 'is_active', TRUE)
    );

    RETURN jsonb_build_object(
        'id', v_id,
        'business_id', p_business_id,
        'brand_name', v_name,
        'is_active', TRUE
    );
END;
$function$;

ALTER FUNCTION public.fn_business_brand_create(UUID, UUID, VARCHAR)
    OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_business_brand_create(UUID, UUID, VARCHAR)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_business_brand_create(UUID, UUID, VARCHAR)
    TO nokshighor_app;

CREATE OR REPLACE FUNCTION public.fn_business_brand_update(
    p_actor_user_id UUID,
    p_business_id UUID,
    p_brand_id UUID,
    p_brand_name VARCHAR
)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_name VARCHAR(100) := BTRIM(p_brand_name);
    v_old_name VARCHAR(100);
    v_is_active BOOLEAN;
BEGIN
    IF p_actor_user_id IS NULL OR p_business_id IS NULL
       OR NOT public.fn_is_super_admin(p_actor_user_id) AND NOT EXISTS (
            SELECT 1
            FROM public.business_users AS bu
            JOIN public.roles AS r ON r.id = bu.role_id
            JOIN public.businesses AS b ON b.id = bu.business_id
            WHERE bu.user_id = p_actor_user_id
              AND bu.business_id = p_business_id
              AND bu.status = 'active'
              AND LOWER(BTRIM(r.role_name)) = 'owner'
              AND b.status = 'active'
              AND b.deleted_at IS NULL
       )
    THEN
        RAISE EXCEPTION 'Super Admin or active business Owner access is required'
            USING ERRCODE = '42501';
    END IF;
    IF v_name IS NULL OR v_name = '' THEN
        RAISE EXCEPTION 'Brand name is required';
    END IF;

    SELECT bb.brand_name, bb.is_active
    INTO v_old_name, v_is_active
    FROM public.business_brands AS bb
    WHERE bb.id = p_brand_id
      AND bb.business_id = p_business_id
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Brand was not found' USING ERRCODE = 'P0002';
    END IF;

    UPDATE public.business_brands
    SET brand_name = v_name,
        updated_at = CURRENT_TIMESTAMP,
        updated_by = p_actor_user_id
    WHERE id = p_brand_id
      AND business_id = p_business_id;

    INSERT INTO public.audit_logs (
        business_id, user_id, action, table_name, record_id, old_values, new_values
    )
    VALUES (
        p_business_id,
        p_actor_user_id,
        'BRAND_UPDATED',
        'business_brands',
        p_brand_id,
        jsonb_build_object('brand_name', v_old_name),
        jsonb_build_object('brand_name', v_name, 'is_active', v_is_active)
    );

    RETURN jsonb_build_object(
        'id', p_brand_id,
        'business_id', p_business_id,
        'brand_name', v_name,
        'is_active', v_is_active
    );
END;
$function$;

ALTER FUNCTION public.fn_business_brand_update(UUID, UUID, UUID, VARCHAR)
    OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_business_brand_update(UUID, UUID, UUID, VARCHAR)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_business_brand_update(UUID, UUID, UUID, VARCHAR)
    TO nokshighor_app;

CREATE OR REPLACE FUNCTION public.fn_business_brand_set_active(
    p_actor_user_id UUID,
    p_business_id UUID,
    p_brand_id UUID,
    p_is_active BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_name VARCHAR(100);
    v_old_is_active BOOLEAN;
BEGIN
    IF p_actor_user_id IS NULL OR p_business_id IS NULL
       OR NOT public.fn_is_super_admin(p_actor_user_id) AND NOT EXISTS (
            SELECT 1
            FROM public.business_users AS bu
            JOIN public.roles AS r ON r.id = bu.role_id
            JOIN public.businesses AS b ON b.id = bu.business_id
            WHERE bu.user_id = p_actor_user_id
              AND bu.business_id = p_business_id
              AND bu.status = 'active'
              AND LOWER(BTRIM(r.role_name)) = 'owner'
              AND b.status = 'active'
              AND b.deleted_at IS NULL
       )
    THEN
        RAISE EXCEPTION 'Super Admin or active business Owner access is required'
            USING ERRCODE = '42501';
    END IF;
    IF p_is_active IS NULL THEN
        RAISE EXCEPTION 'Brand status is required';
    END IF;

    SELECT bb.brand_name, bb.is_active
    INTO v_name, v_old_is_active
    FROM public.business_brands AS bb
    WHERE bb.id = p_brand_id
      AND bb.business_id = p_business_id
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Brand was not found' USING ERRCODE = 'P0002';
    END IF;

    IF v_old_is_active IS DISTINCT FROM p_is_active THEN
        UPDATE public.business_brands
        SET is_active = p_is_active,
            updated_at = CURRENT_TIMESTAMP,
            updated_by = p_actor_user_id
        WHERE id = p_brand_id
          AND business_id = p_business_id;

        INSERT INTO public.audit_logs (
            business_id, user_id, action, table_name, record_id, old_values, new_values
        )
        VALUES (
            p_business_id,
            p_actor_user_id,
            'BRAND_STATUS',
            'business_brands',
            p_brand_id,
            jsonb_build_object('brand_name', v_name, 'is_active', v_old_is_active),
            jsonb_build_object('brand_name', v_name, 'is_active', p_is_active)
        );
    END IF;

    RETURN jsonb_build_object(
        'id', p_brand_id,
        'business_id', p_business_id,
        'brand_name', v_name,
        'is_active', p_is_active
    );
END;
$function$;

ALTER FUNCTION public.fn_business_brand_set_active(UUID, UUID, UUID, BOOLEAN)
    OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_business_brand_set_active(UUID, UUID, UUID, BOOLEAN)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_business_brand_set_active(UUID, UUID, UUID, BOOLEAN)
    TO nokshighor_app;

COMMIT;
