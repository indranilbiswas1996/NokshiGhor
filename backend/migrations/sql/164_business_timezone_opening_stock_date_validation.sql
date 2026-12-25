BEGIN;

GRANT SELECT (business_id, timezone_name)
ON public.business_tax_settings
TO nokshighor_opening_stock_writer;

DO $migration$
DECLARE
    v_function REGPROCEDURE;
    v_definition TEXT;
    v_updated TEXT;
    v_functions REGPROCEDURE[] := ARRAY[
        'public.fn_create_opening_stock_draft(uuid,uuid,uuid,date,text,jsonb)'::REGPROCEDURE,
        'public.fn_update_opening_stock_draft(uuid,uuid,uuid,uuid,date,text,jsonb)'::REGPROCEDURE
    ];
BEGIN
    FOREACH v_function IN ARRAY v_functions LOOP
        v_definition := pg_catalog.pg_get_functiondef(v_function);
        v_definition := replace(v_definition, E'\r\n', E'\n');
        v_updated := replace(
            v_definition,
            'IF p_opening_date > CURRENT_DATE THEN',
            $replacement$IF p_opening_date > (
        CURRENT_TIMESTAMP AT TIME ZONE COALESCE(
            (SELECT settings.timezone_name
             FROM public.business_tax_settings settings
             WHERE settings.business_id = p_business_id),
            'Asia/Kolkata'
        )
    )::DATE THEN$replacement$
        );

        IF v_updated = v_definition THEN
            RAISE EXCEPTION
                'Could not update business-timezone date validation for %',
                v_function;
        END IF;

        EXECUTE v_updated;
    END LOOP;
END;
$migration$;

COMMIT;
