BEGIN;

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
    v_default_items JSONB := '[
        {"id":"expired","expiry_left":"Expired","status":"Deep Red – Expired","color":"#8B0000"},
        {"id":"critical","expiry_left":"7","status":"Red – Critical","color":"#DC2626"},
        {"id":"warning","expiry_left":"30","status":"Orange – Warning","color":"#F97316"},
        {"id":"attention","expiry_left":"90","status":"Yellow – Attention","color":"#EAB308"},
        {"id":"safe","expiry_left":"More than 90 days","status":"Green – Safe","color":"#16A34A"}
    ]'::JSONB;
    v_saved_items JSONB;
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
    INTO v_saved_items
    FROM public.business_expiry_status_settings settings
    WHERE settings.business_id = p_business_id;

    SELECT jsonb_agg(
        defaults.item || jsonb_build_object(
            'expiry_left',
            CASE defaults.item ->> 'id'
                WHEN 'expired' THEN defaults.item ->> 'expiry_left'
                WHEN 'critical' THEN COALESCE(
                    CASE
                        WHEN saved.item ->> 'expiry_left' ~ '^[1-9][0-9]{0,4}$'
                            THEN saved.item ->> 'expiry_left'
                        WHEN saved.item ->> 'expiry_left' ~ '[0-9]'
                            THEN regexp_replace(
                                saved.item ->> 'expiry_left',
                                '^.*[^0-9]([0-9]+)[^0-9]*$',
                                '\1'
                            )
                    END,
                    defaults.item ->> 'expiry_left'
                )
                WHEN 'warning' THEN COALESCE(
                    CASE
                        WHEN saved.item ->> 'expiry_left' ~ '^[1-9][0-9]{0,4}$'
                            THEN saved.item ->> 'expiry_left'
                        WHEN saved.item ->> 'expiry_left' ~ '[0-9]'
                            THEN regexp_replace(
                                saved.item ->> 'expiry_left',
                                '^.*[^0-9]([0-9]+)[^0-9]*$',
                                '\1'
                            )
                    END,
                    defaults.item ->> 'expiry_left'
                )
                WHEN 'attention' THEN COALESCE(
                    CASE
                        WHEN saved.item ->> 'expiry_left' ~ '^[1-9][0-9]{0,4}$'
                            THEN saved.item ->> 'expiry_left'
                        WHEN saved.item ->> 'expiry_left' ~ '[0-9]'
                            THEN regexp_replace(
                                saved.item ->> 'expiry_left',
                                '^.*[^0-9]([0-9]+)[^0-9]*$',
                                '\1'
                            )
                    END,
                    defaults.item ->> 'expiry_left'
                )
                ELSE defaults.item ->> 'expiry_left'
            END
        )
        ORDER BY defaults.position
    )
    INTO v_items
    FROM jsonb_array_elements(v_default_items)
        WITH ORDINALITY AS defaults(item, position)
    LEFT JOIN LATERAL (
        SELECT saved_entry.item
        FROM jsonb_array_elements(COALESCE(v_saved_items, '[]'::JSONB))
            AS saved_entry(item)
        WHERE saved_entry.item ->> 'id' = defaults.item ->> 'id'
        LIMIT 1
    ) saved ON TRUE;

    v_items := jsonb_set(
        v_items,
        '{4,expiry_left}',
        to_jsonb('More than ' || (v_items -> 3 ->> 'expiry_left') || ' days')
    );

    RETURN v_items;
END;
$function$;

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
    v_attention_days INTEGER;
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
       OR p_items -> 0 ->> 'expiry_left' IS DISTINCT FROM 'Expired'
       OR (p_items -> 1 ->> 'expiry_left') !~ '^[1-9][0-9]{0,4}$'
       OR (p_items -> 2 ->> 'expiry_left') !~ '^[1-9][0-9]{0,4}$'
       OR (p_items -> 3 ->> 'expiry_left') !~ '^[1-9][0-9]{0,4}$'
       OR jsonb_typeof(p_items -> 1) IS DISTINCT FROM 'object'
       OR jsonb_typeof(p_items -> 2) IS DISTINCT FROM 'object'
       OR jsonb_typeof(p_items -> 3) IS DISTINCT FROM 'object' THEN
        RAISE EXCEPTION 'Invalid expiry status settings'
            USING ERRCODE = '22023';
    END IF;

    IF (p_items -> 1 ->> 'expiry_left')::INTEGER
            >= (p_items -> 2 ->> 'expiry_left')::INTEGER
       OR (p_items -> 2 ->> 'expiry_left')::INTEGER
            >= (p_items -> 3 ->> 'expiry_left')::INTEGER THEN
        RAISE EXCEPTION 'Expiry day thresholds must be in ascending order'
            USING ERRCODE = '22023';
    END IF;

    v_attention_days := (p_items -> 3 ->> 'expiry_left')::INTEGER;
    IF p_items -> 4 ->> 'expiry_left'
       IS DISTINCT FROM 'More than ' || v_attention_days::TEXT || ' days' THEN
        RAISE EXCEPTION 'Invalid safe expiry threshold'
            USING ERRCODE = '22023';
    END IF;

    SELECT jsonb_agg(
        CASE item ->> 'id'
            WHEN 'expired' THEN jsonb_build_object(
                'id', 'expired', 'expiry_left', 'Expired',
                'status', 'Deep Red – Expired', 'color', '#8B0000'
            )
            WHEN 'critical' THEN jsonb_build_object(
                'id', 'critical', 'expiry_left', BTRIM(item ->> 'expiry_left'),
                'status', 'Red – Critical', 'color', '#DC2626'
            )
            WHEN 'warning' THEN jsonb_build_object(
                'id', 'warning', 'expiry_left', BTRIM(item ->> 'expiry_left'),
                'status', 'Orange – Warning', 'color', '#F97316'
            )
            WHEN 'attention' THEN jsonb_build_object(
                'id', 'attention', 'expiry_left', BTRIM(item ->> 'expiry_left'),
                'status', 'Yellow – Attention', 'color', '#EAB308'
            )
            WHEN 'safe' THEN jsonb_build_object(
                'id', 'safe',
                'expiry_left', 'More than ' || v_attention_days::TEXT || ' days',
                'status', 'Green – Safe', 'color', '#16A34A'
            )
        END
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

COMMIT;
