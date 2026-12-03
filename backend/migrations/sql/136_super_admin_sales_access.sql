BEGIN;

GRANT EXECUTE ON FUNCTION public.fn_is_super_admin(UUID)
    TO nokshighor_sales_writer,
       nokshighor_sales_reference_reader,
       nokshighor_sales_reader,
       nokshighor_sale_poster,
       nokshighor_sale_payment_writer,
       nokshighor_branch_manager;

DO $$
DECLARE
    v_function REGPROCEDURE;
    v_definition TEXT;
    v_updated TEXT;
    v_user_parameter TEXT;
    v_functions REGPROCEDURE[] := ARRAY[
        'public.fn_get_sales_products(uuid,uuid)'::REGPROCEDURE,
        'public.fn_get_sales_customers(uuid,uuid)'::REGPROCEDURE,
        'public.fn_get_sales_warehouses(uuid,uuid)'::REGPROCEDURE,
        'public.fn_get_sales_payment_methods(uuid,uuid)'::REGPROCEDURE,
        'public.fn_get_sales_list(uuid,uuid,integer,integer,character varying,uuid)'::REGPROCEDURE,
        'public.fn_get_sale_details(uuid,uuid,uuid)'::REGPROCEDURE,
        'public.fn_post_sale(uuid,uuid,uuid)'::REGPROCEDURE,
        'public.fn_record_sale_payment(uuid,uuid,uuid,uuid,numeric,character varying)'::REGPROCEDURE
    ];
BEGIN
    FOREACH v_function IN ARRAY v_functions LOOP
        v_definition := pg_catalog.pg_get_functiondef(v_function);
        v_user_parameter := 'p_user_id';
        v_updated := pg_catalog.regexp_replace(
            v_definition,
            '(IF NOT EXISTS \(\s*SELECT 1\s+FROM public\.business_users bu.*?\))\s+THEN',
            E'\\1 AND NOT public.fn_is_super_admin(' || v_user_parameter || E') THEN',
            's'
        );
        IF v_updated = v_definition THEN
            RAISE EXCEPTION 'Expected business membership guard not found in %', v_function;
        END IF;
        EXECUTE v_updated;
    END LOOP;
END
$$;

DO $$
DECLARE
    v_definition TEXT;
    v_updated TEXT;
BEGIN
    v_definition := pg_catalog.pg_get_functiondef(
        'public.fn_set_walk_in_sale_details(uuid,uuid,uuid,text,text)'::REGPROCEDURE
    );
    v_updated := pg_catalog.regexp_replace(
        v_definition,
        '(IF NOT EXISTS \(\s*SELECT 1\s+FROM public\.business_users\s+WHERE business_id = p_business_id AND user_id = p_user_id AND status = ''active''\s*\))\s+THEN',
        E'\\1 AND NOT public.fn_is_super_admin(p_user_id) THEN',
        's'
    );
    IF v_updated = v_definition THEN
        RAISE EXCEPTION 'Expected walk-in membership guard was not found';
    END IF;
    EXECUTE v_updated;
END
$$;

DO $$
DECLARE
    v_definition TEXT;
    v_updated TEXT;
BEGIN
    v_definition := pg_catalog.pg_get_functiondef(
        'public.fn_create_sales_draft(uuid,uuid,uuid,uuid,date,date,numeric,numeric,numeric,text,jsonb)'::REGPROCEDURE
    );
    v_updated := pg_catalog.regexp_replace(
        v_definition,
        'IF NOT FOUND THEN\s*RAISE EXCEPTION ''User has no active access to this business'';\s*END IF;',
        'IF NOT FOUND AND public.fn_is_super_admin(p_user_id) THEN '
        || 'SELECT business_name INTO v_business_name FROM public.businesses '
        || 'WHERE id = p_business_id AND status = ''active'' AND deleted_at IS NULL; '
        || 'END IF; IF v_business_name IS NULL THEN '
        || 'RAISE EXCEPTION ''User has no active access to this business''; END IF;',
        's'
    );
    IF v_updated = v_definition THEN
        RAISE EXCEPTION 'Expected sales draft business guard was not found';
    END IF;
    EXECUTE v_updated;
END
$$;

DO $$
DECLARE
    v_definition TEXT;
    v_updated TEXT;
BEGIN
    v_definition := pg_catalog.pg_get_functiondef(
        'public.fn_validate_branch_context(uuid,uuid,uuid,uuid)'::REGPROCEDURE
    );
    v_updated := pg_catalog.regexp_replace(
        v_definition,
        '(AND NOT EXISTS \(\s*SELECT 1\s+FROM public\.branch_user_assignments bua.*?\))\s+THEN',
        E'\\1 AND NOT public.fn_is_super_admin(p_actor_user_id) THEN',
        's'
    );
    IF v_updated = v_definition THEN
        RAISE EXCEPTION 'Expected branch access guard was not found';
    END IF;
    EXECUTE v_updated;
END
$$;

COMMIT;