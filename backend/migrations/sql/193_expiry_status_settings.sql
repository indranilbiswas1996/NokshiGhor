BEGIN;

CREATE TABLE public.business_expiry_status_settings (
    business_id UUID PRIMARY KEY REFERENCES public.businesses(id) ON DELETE CASCADE,
    items JSONB NOT NULL,
    updated_by UUID NOT NULL REFERENCES public.users(id),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT business_expiry_status_settings_items_array
        CHECK (jsonb_typeof(items) = 'array')
);

REVOKE ALL ON public.business_expiry_status_settings FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE ON public.business_expiry_status_settings
    TO nokshighor_super_admin_manager;

GRANT EXECUTE ON FUNCTION public.fn_auth_user_businesses(UUID)
    TO nokshighor_super_admin_manager;
GRANT EXECUTE ON FUNCTION public.fn_business_owner_or_super_admin_access(UUID, UUID)
    TO nokshighor_super_admin_manager;

CREATE OR REPLACE FUNCTION public.fn_get_expiry_status_settings(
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
    v_items JSONB;
BEGIN
    IF p_actor_user_id IS NULL OR p_business_id IS NULL THEN
        RAISE EXCEPTION 'User and business are required' USING ERRCODE = '42501';
    END IF;

    IF NOT public.fn_is_super_admin(p_actor_user_id)
       AND NOT EXISTS (
           SELECT 1
           FROM public.fn_auth_user_businesses(p_actor_user_id) business_access
           WHERE business_access.business_id = p_business_id
       ) THEN
        RAISE EXCEPTION 'Active business access is required' USING ERRCODE = '42501';
    END IF;

    SELECT settings.items
    INTO v_items
    FROM public.business_expiry_status_settings settings
    WHERE settings.business_id = p_business_id;

    RETURN COALESCE(
        v_items,
        '[
            {"id":"expired","expiry_left":"Expired","status":"Deep Red – Expired","color":"#8B0000"},
            {"id":"critical","expiry_left":"0–7 day","status":"Red – Critical","color":"#DC2626"},
            {"id":"warning","expiry_left":"8–30 day","status":"Orange – Warning","color":"#F97316"},
            {"id":"attention","expiry_left":"31–90 day","status":"Yellow – Attention","color":"#EAB308"},
            {"id":"safe","expiry_left":"More than 90 days","status":"Green – Safe","color":"#16A34A"}
        ]'::JSONB
    );
END;
$function$;

ALTER FUNCTION public.fn_get_expiry_status_settings(UUID, UUID)
    OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_get_expiry_status_settings(UUID, UUID)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_get_expiry_status_settings(UUID, UUID)
    TO nokshighor_app;

CREATE OR REPLACE FUNCTION public.fn_save_expiry_status_settings(
    p_actor_user_id UUID,
    p_business_id UUID,
    p_items JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_items JSONB;
BEGIN
    IF NOT public.fn_business_owner_or_super_admin_access(
        p_business_id, p_actor_user_id
    ) THEN
        RAISE EXCEPTION 'Active Owner or Super Admin access is required'
            USING ERRCODE = '42501';
    END IF;

    IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' THEN
        RAISE EXCEPTION 'Invalid expiry status settings'
            USING ERRCODE = '22023';
    END IF;

    IF jsonb_array_length(p_items) <> 5
       OR ARRAY(
           SELECT item ->> 'id'
           FROM jsonb_array_elements(p_items) WITH ORDINALITY AS entries(item, position)
           ORDER BY position
       ) <> ARRAY['expired', 'critical', 'warning', 'attention', 'safe']::TEXT[]
       OR EXISTS (
           SELECT 1
           FROM jsonb_array_elements(p_items) AS entries(item)
           WHERE NULLIF(BTRIM(item ->> 'expiry_left'), '') IS NULL
              OR LENGTH(item ->> 'expiry_left') > 50
              OR NULLIF(BTRIM(item ->> 'status'), '') IS NULL
              OR LENGTH(item ->> 'status') > 80
              OR COALESCE(item ->> 'color', '') !~ '^#[0-9A-Fa-f]{6}$'
       ) THEN
        RAISE EXCEPTION 'Invalid expiry status settings'
            USING ERRCODE = '22023';
    END IF;

    SELECT jsonb_agg(
        jsonb_build_object(
            'id', item ->> 'id',
            'expiry_left', BTRIM(item ->> 'expiry_left'),
            'status', BTRIM(item ->> 'status'),
            'color', UPPER(item ->> 'color')
        )
        ORDER BY position
    )
    INTO v_items
    FROM jsonb_array_elements(p_items) WITH ORDINALITY AS entries(item, position);

    INSERT INTO public.business_expiry_status_settings (
        business_id, items, updated_by, updated_at
    )
    VALUES (p_business_id, v_items, p_actor_user_id, NOW())
    ON CONFLICT (business_id) DO UPDATE SET
        items = EXCLUDED.items,
        updated_by = EXCLUDED.updated_by,
        updated_at = NOW();

    RETURN v_items;
END;
$function$;

ALTER FUNCTION public.fn_save_expiry_status_settings(UUID, UUID, JSONB)
    OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_save_expiry_status_settings(UUID, UUID, JSONB)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_save_expiry_status_settings(UUID, UUID, JSONB)
    TO nokshighor_app;

COMMIT;
