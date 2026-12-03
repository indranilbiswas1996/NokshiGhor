BEGIN;

DO $$
DECLARE
    v_definition TEXT;
    v_updated TEXT;
BEGIN
    v_definition := pg_catalog.pg_get_functiondef(
        'public.fn_apply_sale_tax_snapshots(uuid,uuid,uuid)'::REGPROCEDURE
    );
    v_updated := v_definition;
    v_updated := replace(v_updated, 'v_sale RECORD;', 'v_sale public.sales%ROWTYPE;');
    v_updated := replace(v_updated, 'v_item RECORD;', 'v_item public.sale_items%ROWTYPE;');
    v_updated := replace(v_updated, 'v_version RECORD;', 'v_version public.tax_profile_versions%ROWTYPE;');
    v_updated := replace(v_updated, 'v_component RECORD;', 'v_component public.tax_profile_version_components%ROWTYPE;');
    v_updated := replace(v_updated, 'v_assignment RECORD;', 'v_assignment public.product_tax_assignments%ROWTYPE;');
    v_updated := replace(v_updated, 'v_rule RECORD;', 'v_rule public.tax_mapping_rules%ROWTYPE;');
    v_updated := replace(v_updated, 'v_tax_type RECORD;', 'v_tax_type public.tax_types%ROWTYPE;');

    IF v_updated = v_definition
       OR v_updated LIKE '%v_sale RECORD;%'
       OR v_updated LIKE '%v_item RECORD;%'
       OR v_updated LIKE '%v_version RECORD;%'
       OR v_updated LIKE '%v_component RECORD;%'
       OR v_updated LIKE '%v_assignment RECORD;%'
       OR v_updated LIKE '%v_rule RECORD;%'
       OR v_updated LIKE '%v_tax_type RECORD;%' THEN
        RAISE EXCEPTION 'Expected untyped tax snapshot records were not all found';
    END IF;

    EXECUTE v_updated;
END
$$;

COMMIT;