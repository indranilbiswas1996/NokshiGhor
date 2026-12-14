BEGIN;

DO $migration$
DECLARE
    v_definition TEXT;
    v_updated TEXT;
    v_lock_anchor TEXT;
BEGIN
    v_definition := pg_catalog.pg_get_functiondef(
        'public.fn_schedule_tax_mapping_rule_set(uuid,uuid,uuid,timestamp with time zone)'::REGPROCEDURE
    );
    v_definition := replace(v_definition, E'\r\n', E'\n');

    v_lock_anchor :=
        '    PERFORM 1' || E'\n' ||
        '    FROM public.businesses' || E'\n' ||
        '    WHERE id = p_business_id' || E'\n' ||
        '    FOR UPDATE;';

    v_updated := replace(
        v_definition,
        v_lock_anchor,
        '    PERFORM pg_catalog.pg_advisory_xact_lock(' || E'\n' ||
        '        pg_catalog.hashtextextended(p_business_id::TEXT, 0)' || E'\n' ||
        '    );'
    );

    IF v_updated = v_definition OR strpos(v_updated, v_lock_anchor) > 0 THEN
        RAISE EXCEPTION 'Could not safely replace the tax mapping schedule lock';
    END IF;

    EXECUTE v_updated;
END;
$migration$;

COMMIT;
