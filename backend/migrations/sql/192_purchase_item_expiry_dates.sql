BEGIN;

ALTER TABLE public.purchase_items
    ADD COLUMN expiry_date DATE;

ALTER TABLE public.stock_ledger
    ADD COLUMN expiry_date DATE;

GRANT SELECT (expiry_date)
    ON public.purchase_items TO nokshighor_purchase_manager;
GRANT INSERT (expiry_date)
    ON public.purchase_items TO nokshighor_purchase_manager;
GRANT INSERT (expiry_date)
    ON public.stock_ledger TO nokshighor_purchase_manager;

DO $migration$
DECLARE
    v_definition TEXT;
    v_updated TEXT;
    v_after_columns TEXT;
BEGIN
    v_definition := pg_catalog.pg_get_functiondef(
        'public.fn_save_purchase_draft(uuid,uuid,uuid,uuid,uuid,uuid,text,date,date,numeric,numeric,text,jsonb)'::REGPROCEDURE
    );
    v_updated := replace(
        v_definition,
        'discount_amount, tax_rate, tax_amount, line_total, created_by',
        'discount_amount, tax_rate, tax_amount, line_total, expiry_date, created_by'
    );
    IF v_updated = v_definition THEN
        RAISE EXCEPTION 'Unable to add expiry date column to the purchase draft function';
    END IF;
    v_after_columns := v_updated;
    v_updated := regexp_replace(
        v_updated,
        'v_unit_cost, v_discount, v_tax_rate, v_tax, v_line_total,[[:space:]]+p_actor_user_id',
        'v_unit_cost, v_discount, v_tax_rate, v_tax, v_line_total, '
            || 'NULLIF(v_item ->> ''expiry_date'', '''')::DATE, p_actor_user_id'
    );
    IF v_updated = v_after_columns THEN
        RAISE EXCEPTION 'Unable to add expiry date value to the purchase draft function';
    END IF;
    EXECUTE v_updated;
END;
$migration$;

DO $migration$
DECLARE
    v_definition TEXT;
    v_updated TEXT;
BEGIN
    v_definition := pg_catalog.pg_get_functiondef(
        'public.fn_purchase_list(uuid,uuid,uuid,integer,integer)'::REGPROCEDURE
    );
    v_updated := replace(
        v_definition,
        '''line_total'', pi.line_total',
        '''line_total'', pi.line_total, ''expiry_date'', pi.expiry_date'
    );
    IF v_updated = v_definition THEN
        RAISE EXCEPTION 'Unable to add expiry date to the purchase list function';
    END IF;
    EXECUTE v_updated;
END;
$migration$;

DO $migration$
DECLARE
    v_definition TEXT;
    v_updated TEXT;
    v_after_select TEXT;
    v_after_columns TEXT;
BEGIN
    v_definition := pg_catalog.pg_get_functiondef(
        'public.fn_post_purchase(uuid,uuid,uuid,uuid)'::REGPROCEDURE
    );
    v_updated := replace(
        v_definition,
        'pi.tax_amount' || E'\n        FROM public.purchase_items pi',
        'pi.tax_amount, pi.expiry_date' || E'\n        FROM public.purchase_items pi'
    );
    IF v_updated = v_definition THEN
        RAISE EXCEPTION 'Unable to add expiry date to the posted purchase item query';
    END IF;
    v_after_select := v_updated;
    v_updated := replace(
        v_after_select,
        'purchase_item_id, movement_at, notes, created_by',
        'purchase_item_id, expiry_date, movement_at, notes, created_by'
    );
    IF v_updated = v_after_select THEN
        RAISE EXCEPTION 'Unable to add expiry date to the stock ledger insert columns';
    END IF;
    v_after_columns := v_updated;
    v_updated := replace(
        v_after_columns,
        'v_item.id, (v_purchase.purchase_date::TIMESTAMP AT TIME ZONE ''UTC''),',
        'v_item.id, v_item.expiry_date, (v_purchase.purchase_date::TIMESTAMP AT TIME ZONE ''UTC''),'
    );
    IF v_updated = v_after_columns THEN
        RAISE EXCEPTION 'Unable to add expiry date to the stock ledger values';
    END IF;
    EXECUTE v_updated;
END;
$migration$;

COMMIT;
