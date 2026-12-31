BEGIN;

ALTER TABLE public.sales
    ADD COLUMN IF NOT EXISTS show_selling_price_with_tax BOOLEAN;

CREATE OR REPLACE FUNCTION public.fn_set_sale_tax_display(
    p_business_id UUID,
    p_user_id UUID,
    p_sale_id UUID,
    p_show_selling_price_with_tax BOOLEAN
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_sale_id UUID;
BEGIN
    IF p_business_id IS NULL
       OR p_user_id IS NULL
       OR p_sale_id IS NULL
       OR p_show_selling_price_with_tax IS NULL THEN
        RAISE EXCEPTION 'Invalid sale tax display setting';
    END IF;

    IF NOT public.fn_is_super_admin(p_user_id)
       AND NOT EXISTS (
           SELECT 1
           FROM public.business_users bu
           WHERE bu.user_id = p_user_id
             AND bu.business_id = p_business_id
             AND bu.status = 'active'
       ) THEN
        RAISE EXCEPTION 'Active business membership required'
            USING ERRCODE = '42501';
    END IF;

    UPDATE public.sales s
    SET show_selling_price_with_tax = p_show_selling_price_with_tax,
        updated_at = NOW(),
        updated_by = p_user_id
    WHERE s.id = p_sale_id
      AND s.business_id = p_business_id
      AND s.sale_status = 'draft'
      AND s.deleted_at IS NULL
    RETURNING s.id INTO v_sale_id;

    IF v_sale_id IS NULL THEN
        RAISE EXCEPTION 'Draft sale not found'
            USING ERRCODE = 'P0002';
    END IF;

    RETURN v_sale_id;
END;
$function$;

ALTER FUNCTION public.fn_set_sale_tax_display(UUID, UUID, UUID, BOOLEAN)
    OWNER TO nokshighor_tax_writer;
REVOKE ALL ON FUNCTION public.fn_set_sale_tax_display(UUID, UUID, UUID, BOOLEAN)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_set_sale_tax_display(UUID, UUID, UUID, BOOLEAN)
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

    IF strpos(v_definition, 'v_sale.show_selling_price_with_tax') = 0 THEN
        v_anchor :=
            'IF NOT COALESCE((' || E'\n' ||
            '        SELECT settings.show_selling_price_with_tax' || E'\n' ||
            '        FROM public.business_tax_settings settings' || E'\n' ||
            '        WHERE settings.business_id = p_business_id' || E'\n' ||
            '    ), FALSE) THEN';
        v_replacement :=
            'IF NOT COALESCE(v_sale.show_selling_price_with_tax, (' || E'\n' ||
            '        SELECT settings.show_selling_price_with_tax' || E'\n' ||
            '        FROM public.business_tax_settings settings' || E'\n' ||
            '        WHERE settings.business_id = p_business_id' || E'\n' ||
            '    ), FALSE) THEN';
        v_updated := replace(v_definition, v_anchor, v_replacement);

        IF v_updated = v_definition
           OR strpos(v_updated, 'v_sale.show_selling_price_with_tax') = 0 THEN
            RAISE EXCEPTION 'Run migration 197 before adding per-order sales tax display';
        END IF;

        EXECUTE v_updated;
    END IF;
END;
$migration$;

COMMIT;
