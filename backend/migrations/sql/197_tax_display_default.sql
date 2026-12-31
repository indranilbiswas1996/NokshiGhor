BEGIN;

ALTER TABLE public.business_tax_settings
    ADD COLUMN IF NOT EXISTS show_selling_price_with_tax BOOLEAN NOT NULL DEFAULT FALSE;

GRANT INSERT (
    business_id,
    timezone_name,
    default_tax_profile_version_id,
    country,
    state,
    region,
    tax_registration_number,
    registration_type,
    default_tax_type_id,
    tax_jurisdiction,
    place_of_supply,
    intra_state_enabled,
    inter_state_enabled,
    configuration,
    input_tax_recoverable,
    show_selling_price_with_tax,
    created_by,
    updated_by,
    updated_at
)
ON public.business_tax_settings TO nokshighor_tax_writer;

GRANT UPDATE (
    timezone_name,
    default_tax_profile_version_id,
    country,
    state,
    region,
    tax_registration_number,
    registration_type,
    default_tax_type_id,
    tax_jurisdiction,
    place_of_supply,
    intra_state_enabled,
    inter_state_enabled,
    configuration,
    input_tax_recoverable,
    show_selling_price_with_tax,
    updated_at,
    updated_by
)
ON public.business_tax_settings TO nokshighor_tax_writer;

GRANT SELECT (business_id, show_selling_price_with_tax)
ON public.business_tax_settings TO nokshighor_sales_reference_reader;

CREATE OR REPLACE FUNCTION public.fn_get_sales_tax_display_setting(
    p_user_id UUID,
    p_business_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_show_selling_price_with_tax BOOLEAN;
BEGIN
    IF p_user_id IS NULL OR p_business_id IS NULL THEN
        RAISE EXCEPTION 'Invalid user or business';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.business_users bu
        JOIN public.businesses b
          ON b.id = bu.business_id
        WHERE bu.user_id = p_user_id
          AND bu.business_id = p_business_id
          AND bu.status = 'active'
          AND b.status = 'active'
          AND b.deleted_at IS NULL
    ) THEN
        RAISE EXCEPTION 'Active business membership required'
            USING ERRCODE = '42501';
    END IF;

    SELECT settings.show_selling_price_with_tax
    INTO v_show_selling_price_with_tax
    FROM public.business_tax_settings settings
    WHERE settings.business_id = p_business_id;

    RETURN COALESCE(v_show_selling_price_with_tax, FALSE);
END;
$function$;

ALTER FUNCTION public.fn_get_sales_tax_display_setting(UUID, UUID)
    OWNER TO nokshighor_sales_reference_reader;
REVOKE ALL ON FUNCTION public.fn_get_sales_tax_display_setting(UUID, UUID)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_get_sales_tax_display_setting(UUID, UUID)
    TO nokshighor_app;

DO $migration$
DECLARE
    v_definition TEXT;
    v_updated TEXT;
    v_anchor TEXT;
    v_replacement TEXT;
BEGIN
    v_definition := pg_catalog.pg_get_functiondef(
        'public.fn_apply_sale_tax_snapshots(uuid,uuid,uuid)'::REGPROCEDURE
    );
    v_definition := replace(v_definition, E'\r\n', E'\n');
    v_anchor :=
        '    FOR v_item IN' || E'\n' ||
        '        SELECT si.*';
    v_replacement :=
        '    IF NOT COALESCE((' || E'\n' ||
        '        SELECT settings.show_selling_price_with_tax' || E'\n' ||
        '        FROM public.business_tax_settings settings' || E'\n' ||
        '        WHERE settings.business_id = p_business_id' || E'\n' ||
        '    ), FALSE) THEN' || E'\n' ||
        '        UPDATE public.sale_items si' || E'\n' ||
        '        SET tax_rate = 0,' || E'\n' ||
        '            tax_amount = 0,' || E'\n' ||
        '            line_total = round((si.quantity * si.unit_price) - si.discount_amount, 2),' || E'\n' ||
        '            updated_at = now(),' || E'\n' ||
        '            updated_by = p_user_id' || E'\n' ||
        '        WHERE si.business_id = p_business_id' || E'\n' ||
        '          AND si.sale_id = p_sale_id' || E'\n' ||
        '          AND si.deleted_at IS NULL;' || E'\n\n' ||
        '        UPDATE public.sales s' || E'\n' ||
        '        SET tax_amount = 0,' || E'\n' ||
        '            total_amount = round(' || E'\n' ||
        '                s.subtotal - s.discount_amount' || E'\n' ||
        '                + COALESCE(s.shipping_charge, 0)' || E'\n' ||
        '                + COALESCE(s.other_charges, 0),' || E'\n' ||
        '                2' || E'\n' ||
        '            ),' || E'\n' ||
        '            updated_at = now(),' || E'\n' ||
        '            updated_by = p_user_id' || E'\n' ||
        '        WHERE s.business_id = p_business_id' || E'\n' ||
        '          AND s.id = p_sale_id;' || E'\n\n' ||
        '        RETURN jsonb_build_object(' || E'\n' ||
        '            ''sale_id'', p_sale_id,' || E'\n' ||
        '            ''tax_amount'', 0,' || E'\n' ||
        '            ''snapshot_count'', 0' || E'\n' ||
        '        );' || E'\n' ||
        '    END IF;' || E'\n\n' ||
        v_anchor;

    IF strpos(v_definition, 'settings.show_selling_price_with_tax') = 0 THEN
        v_updated := replace(v_definition, v_anchor, v_replacement);
        IF v_updated = v_definition OR strpos(v_updated, 'settings.show_selling_price_with_tax') = 0 THEN
            RAISE EXCEPTION 'Could not add the business selling-tax setting to sale tax calculation';
        END IF;

        EXECUTE v_updated;
    END IF;
END;
$migration$;

CREATE OR REPLACE FUNCTION public.fn_upsert_business_tax_settings(
    p_user_id UUID,
    p_business_id UUID,
    p_settings JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_old JSONB;
    v_new JSONB;
BEGIN
    PERFORM public.fn_tax_assert_manage(p_user_id, p_business_id);

    SELECT to_jsonb(settings)
    INTO v_old
    FROM public.business_tax_settings settings
    WHERE settings.business_id = p_business_id;

    INSERT INTO public.business_tax_settings (
        business_id,
        timezone_name,
        default_tax_profile_version_id,
        country,
        state,
        region,
        tax_registration_number,
        registration_type,
        default_tax_type_id,
        tax_jurisdiction,
        place_of_supply,
        intra_state_enabled,
        inter_state_enabled,
        configuration,
        input_tax_recoverable,
        show_selling_price_with_tax,
        created_by,
        updated_by,
        updated_at
    )
    VALUES (
        p_business_id,
        COALESCE(p_settings->>'timezone_name', 'Asia/Kolkata'),
        NULLIF(p_settings->>'default_tax_profile_version_id', '')::UUID,
        p_settings->>'country',
        p_settings->>'state',
        p_settings->>'region',
        p_settings->>'tax_registration_number',
        p_settings->>'registration_type',
        NULLIF(p_settings->>'default_tax_type_id', '')::UUID,
        p_settings->>'tax_jurisdiction',
        p_settings->>'place_of_supply',
        COALESCE((p_settings->>'intra_state_enabled')::BOOLEAN, TRUE),
        COALESCE((p_settings->>'inter_state_enabled')::BOOLEAN, TRUE),
        COALESCE(p_settings->'configuration', '{}'::JSONB),
        COALESCE((p_settings->>'input_tax_recoverable')::BOOLEAN, FALSE),
        COALESCE((p_settings->>'show_selling_price_with_tax')::BOOLEAN, FALSE),
        p_user_id,
        p_user_id,
        NOW()
    )
    ON CONFLICT (business_id) DO UPDATE SET
        timezone_name = EXCLUDED.timezone_name,
        country = EXCLUDED.country,
        state = EXCLUDED.state,
        region = EXCLUDED.region,
        tax_registration_number = EXCLUDED.tax_registration_number,
        registration_type = EXCLUDED.registration_type,
        default_tax_type_id = EXCLUDED.default_tax_type_id,
        default_tax_profile_version_id = EXCLUDED.default_tax_profile_version_id,
        tax_jurisdiction = EXCLUDED.tax_jurisdiction,
        place_of_supply = EXCLUDED.place_of_supply,
        intra_state_enabled = EXCLUDED.intra_state_enabled,
        inter_state_enabled = EXCLUDED.inter_state_enabled,
        configuration = EXCLUDED.configuration,
        input_tax_recoverable = EXCLUDED.input_tax_recoverable,
        show_selling_price_with_tax = EXCLUDED.show_selling_price_with_tax,
        updated_at = NOW(),
        updated_by = p_user_id;

    SELECT to_jsonb(settings)
    INTO v_new
    FROM public.business_tax_settings settings
    WHERE settings.business_id = p_business_id;

    INSERT INTO public.tax_audit_logs (
        business_id,
        entity_type,
        entity_id,
        action,
        old_values,
        new_values,
        changed_by,
        actor_user_id
    )
    VALUES (
        p_business_id,
        'business_tax_settings',
        p_business_id,
        'updated',
        v_old,
        v_new,
        p_user_id,
        p_user_id
    );

    RETURN v_new;
END;
$function$;

ALTER FUNCTION public.fn_upsert_business_tax_settings(UUID, UUID, JSONB)
    OWNER TO nokshighor_tax_writer;
REVOKE ALL ON FUNCTION public.fn_upsert_business_tax_settings(UUID, UUID, JSONB)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_upsert_business_tax_settings(UUID, UUID, JSONB)
    TO nokshighor_app;

COMMIT;
