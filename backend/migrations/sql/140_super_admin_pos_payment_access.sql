BEGIN;

DO $$
DECLARE
    v_definition TEXT;
    v_updated TEXT;
BEGIN
    v_definition := pg_catalog.pg_get_functiondef(
        'public.fn_record_sale_payment(uuid,uuid,uuid,uuid,numeric,character varying)'::REGPROCEDURE
    );
    v_updated := replace(
        v_definition,
        'AND b.deleted_at IS NULL
    ) THEN
        RAISE EXCEPTION ''Active business membership required'';',
        'AND b.deleted_at IS NULL
    ) AND NOT public.fn_is_super_admin(p_user_id) THEN
        RAISE EXCEPTION ''Active business membership required'';'
    );
    IF v_updated = v_definition THEN
        RAISE EXCEPTION 'Payment business membership guard did not match';
    END IF;
    EXECUTE v_updated;
END
$$;

COMMIT;