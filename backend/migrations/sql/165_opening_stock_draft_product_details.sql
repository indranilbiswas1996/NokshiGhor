BEGIN;

GRANT SELECT (id, business_id, product_name, sku)
ON public.products
TO nokshighor_opening_stock_reader;

GRANT SELECT (id, unit_name, unit_symbol)
ON public.units
TO nokshighor_opening_stock_reader;

DO $migration$
DECLARE
    v_definition TEXT;
    v_updated TEXT;
BEGIN
    v_definition := pg_catalog.pg_get_functiondef(
        'public.fn_list_opening_stock_drafts(uuid,uuid,uuid)'::REGPROCEDURE
    );
    v_definition := replace(v_definition, E'\r\n', E'\n');

    v_updated := replace(
        v_definition,
        $old$'product_id', i.product_id,
                                'quantity', i.quantity,$old$,
        $new$'product_id', i.product_id,
                                'product_name', p.product_name,
                                'sku', p.sku,
                                'quantity', i.quantity,$new$
    );
    v_updated := replace(
        v_updated,
        $old$'unit_id', i.unit_id,
                                'unit_cost', i.unit_cost,$old$,
        $new$'unit_id', i.unit_id,
                                'unit_name', u.unit_name,
                                'unit_symbol', u.unit_symbol,
                                'unit_cost', i.unit_cost,$new$
    );
    v_updated := replace(
        v_updated,
        $old$FROM public.opening_stock_items i
                        WHERE i.business_id = d.business_id
                          AND i.opening_stock_document_id = d.id$old$,
        $new$FROM public.opening_stock_items i
                        JOIN public.products p
                          ON p.business_id = i.business_id
                         AND p.id = i.product_id
                        JOIN public.units u ON u.id = i.unit_id
                        WHERE i.business_id = d.business_id
                          AND i.opening_stock_document_id = d.id$new$
    );

    IF v_updated = v_definition
       OR strpos(v_updated, '''product_name'', p.product_name') = 0
       OR strpos(v_updated, 'JOIN public.units u ON u.id = i.unit_id') = 0
    THEN
        RAISE EXCEPTION
            'Could not add product details to opening stock draft items';
    END IF;

    EXECUTE v_updated;
END;
$migration$;

COMMIT;
