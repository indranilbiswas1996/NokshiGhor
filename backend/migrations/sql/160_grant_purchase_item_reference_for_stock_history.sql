BEGIN;

GRANT SELECT (purchase_item_id)
ON public.stock_ledger TO nokshighor_inventory_reader;

COMMIT;
