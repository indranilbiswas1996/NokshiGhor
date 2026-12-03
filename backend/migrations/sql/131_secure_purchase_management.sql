BEGIN;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_roles
        WHERE rolname = 'nokshighor_purchase_manager'
    ) THEN
        CREATE ROLE nokshighor_purchase_manager
            NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
            NOREPLICATION NOBYPASSRLS NOINHERIT;
    END IF;
END;
$$;

GRANT USAGE ON SCHEMA public TO nokshighor_purchase_manager;
GRANT CREATE ON SCHEMA public TO nokshighor_purchase_manager;

GRANT SELECT (id, business_name)
ON public.businesses TO nokshighor_purchase_manager;
GRANT SELECT (id, business_id, branch_name, is_active)
ON public.branches TO nokshighor_purchase_manager;
GRANT SELECT (
    id, business_id, branch_id, warehouse_name, warehouse_code,
    is_active, deleted_at
)
ON public.warehouses TO nokshighor_purchase_manager;
GRANT SELECT (
    id, business_id, unit_id, product_name, product_type, sku,
    hsn_sac_code, purchase_price, tax_rate, track_inventory,
    is_active, deleted_at
)
ON public.products TO nokshighor_purchase_manager;
GRANT SELECT (id, unit_name, unit_symbol, decimal_places, is_active)
ON public.units TO nokshighor_purchase_manager;
GRANT SELECT (business_id, unit_id)
ON public.business_unit_access TO nokshighor_purchase_manager;
GRANT SELECT (
    id, business_id, party_name, party_type, phone, gstin,
    is_active, deleted_at
)
ON public.parties TO nokshighor_purchase_manager;
GRANT INSERT (
    business_id, party_name, party_type, phone, gstin, created_by
)
ON public.parties TO nokshighor_purchase_manager;
GRANT SELECT (
    id, business_id, party_id, supplier_code, payment_terms_days, deleted_at
)
ON public.suppliers TO nokshighor_purchase_manager;
GRANT INSERT (business_id, party_id, created_by)
ON public.suppliers TO nokshighor_purchase_manager;
GRANT SELECT (
    id, business_id, supplier_id, warehouse_id, purchase_number,
    supplier_invoice_number, purchase_date, due_date, purchase_status,
    payment_status, subtotal, discount_amount, tax_amount, transport_charge,
    other_charges, round_off, total_amount, paid_amount, notes,
    supplier_name_snapshot, supplier_phone_snapshot, supplier_gstin_snapshot,
    shop_name_snapshot, shop_address_snapshot, shop_gstin_snapshot,
    posted_at, created_at, created_by, deleted_at
)
ON public.purchases TO nokshighor_purchase_manager;
GRANT INSERT (
    id, business_id, supplier_id, warehouse_id, purchase_number,
    supplier_invoice_number, purchase_date, due_date, purchase_status,
    payment_status, subtotal, discount_amount, tax_amount, transport_charge,
    other_charges, round_off, total_amount, paid_amount, notes,
    supplier_name_snapshot, supplier_phone_snapshot, supplier_gstin_snapshot,
    shop_name_snapshot, shop_address_snapshot, shop_gstin_snapshot, created_by
)
ON public.purchases TO nokshighor_purchase_manager;
GRANT UPDATE (
    supplier_id, warehouse_id, supplier_invoice_number, purchase_date,
    due_date, purchase_status, payment_status, subtotal, discount_amount,
    tax_amount, transport_charge, other_charges, round_off, total_amount,
    paid_amount, notes, supplier_name_snapshot, supplier_phone_snapshot,
    supplier_gstin_snapshot, shop_name_snapshot, shop_address_snapshot,
    shop_gstin_snapshot, posted_at, posted_by, updated_at, updated_by
)
ON public.purchases TO nokshighor_purchase_manager;
GRANT SELECT (
    id, business_id, purchase_id, product_id, product_name_snapshot,
    sku_snapshot, hsn_sac_snapshot, quantity, unit_id, unit_cost,
    discount_amount, tax_rate, tax_amount, line_total, deleted_at
)
ON public.purchase_items TO nokshighor_purchase_manager;
GRANT INSERT (
    business_id, purchase_id, product_id, product_name_snapshot,
    sku_snapshot, hsn_sac_snapshot, quantity, unit_id, unit_cost,
    discount_amount, tax_rate, tax_amount, line_total, created_by
)
ON public.purchase_items TO nokshighor_purchase_manager;
GRANT UPDATE (deleted_at, updated_at, updated_by)
ON public.purchase_items TO nokshighor_purchase_manager;
GRANT INSERT (
    business_id, product_id, warehouse_id, movement_type,
    movement_direction, quantity, unit_id, unit_cost, total_cost,
    purchase_item_id, movement_at, notes, created_by
)
ON public.stock_ledger TO nokshighor_purchase_manager;

GRANT EXECUTE ON FUNCTION public.fn_product_catalog_access(UUID, UUID, BOOLEAN)
TO nokshighor_purchase_manager;
GRANT EXECUTE ON FUNCTION public.fn_is_super_admin(UUID)
TO nokshighor_purchase_manager;
GRANT EXECUTE ON FUNCTION public.fn_accessible_branch_list(UUID, UUID)
TO nokshighor_purchase_manager;
GRANT EXECUTE ON FUNCTION public.fn_validate_branch_context(UUID, UUID, UUID, UUID)
TO nokshighor_purchase_manager;

CREATE OR REPLACE FUNCTION public.fn_purchase_validate_branch(
    p_actor_user_id UUID,
    p_business_id UUID,
    p_branch_id UUID,
    p_warehouse_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
BEGIN
    IF p_branch_id IS NULL THEN
        RETURN;
    END IF;

    IF public.fn_is_super_admin(p_actor_user_id) THEN
        IF NOT EXISTS (
            SELECT 1
            FROM public.branches br
            JOIN public.warehouses w
              ON w.business_id = br.business_id
             AND w.branch_id = br.id
            WHERE br.id = p_branch_id
              AND br.business_id = p_business_id
              AND br.is_active
              AND (p_warehouse_id IS NULL OR w.id = p_warehouse_id)
              AND w.is_active
              AND w.deleted_at IS NULL
        ) THEN
            RAISE EXCEPTION 'Selected branch or warehouse is not available'
                USING ERRCODE = 'P0001';
        END IF;
    ELSE
        PERFORM public.fn_validate_branch_context(
            p_business_id,
            p_actor_user_id,
            p_branch_id,
            p_warehouse_id
        );
    END IF;
END;
$function$;

ALTER FUNCTION public.fn_purchase_validate_branch(UUID, UUID, UUID, UUID)
OWNER TO nokshighor_purchase_manager;
REVOKE ALL ON FUNCTION public.fn_purchase_validate_branch(UUID, UUID, UUID, UUID)
FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.fn_purchase_reference_data(
    p_actor_user_id UUID,
    p_business_id UUID,
    p_branch_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_is_super_admin BOOLEAN;
    v_accessible_branch_ids UUID[] := ARRAY[]::UUID[];
    v_result JSONB;
BEGIN
    IF NOT public.fn_product_catalog_access(
        p_actor_user_id, p_business_id, TRUE
    ) THEN
        RAISE EXCEPTION 'Purchase management access is not allowed'
            USING ERRCODE = '42501';
    END IF;

    v_is_super_admin := public.fn_is_super_admin(p_actor_user_id);

    IF NOT v_is_super_admin THEN
        SELECT COALESCE(array_agg(accessible.id), ARRAY[]::UUID[])
        INTO v_accessible_branch_ids
        FROM public.fn_accessible_branch_list(
            p_business_id, p_actor_user_id
        ) accessible;
    END IF;

    IF p_branch_id IS NOT NULL THEN
        PERFORM public.fn_purchase_validate_branch(
            p_actor_user_id, p_business_id, p_branch_id, NULL
        );
    END IF;

    SELECT jsonb_build_object(
        'suppliers',
        COALESCE((
            SELECT jsonb_agg(
                jsonb_build_object(
                    'id', s.id,
                    'supplier_name', p.party_name,
                    'phone', p.phone,
                    'gstin', p.gstin,
                    'payment_terms_days', s.payment_terms_days
                )
                ORDER BY LOWER(p.party_name), s.id
            )
            FROM public.suppliers s
            JOIN public.parties p
              ON p.business_id = s.business_id
             AND p.id = s.party_id
            WHERE s.business_id = p_business_id
              AND s.deleted_at IS NULL
              AND p.is_active
              AND p.deleted_at IS NULL
        ), '[]'::JSONB),
        'warehouses',
        COALESCE((
            SELECT jsonb_agg(
                jsonb_build_object(
                    'id', w.id,
                    'warehouse_name', w.warehouse_name,
                    'warehouse_code', w.warehouse_code,
                    'branch_id', w.branch_id,
                    'branch_name', br.branch_name
                )
                ORDER BY br.branch_name, w.warehouse_name
            )
            FROM public.warehouses w
            JOIN public.branches br
              ON br.business_id = w.business_id
             AND br.id = w.branch_id
            WHERE w.business_id = p_business_id
              AND w.is_active
              AND w.deleted_at IS NULL
              AND br.is_active
              AND (p_branch_id IS NULL OR w.branch_id = p_branch_id)
              AND (
                  v_is_super_admin
                  OR w.branch_id = ANY(v_accessible_branch_ids)
              )
        ), '[]'::JSONB),
        'products',
        COALESCE((
            SELECT jsonb_agg(
                jsonb_build_object(
                    'id', p.id,
                    'product_name', p.product_name,
                    'sku', p.sku,
                    'unit_id', u.id,
                    'unit_name', u.unit_name,
                    'unit_symbol', u.unit_symbol,
                    'decimal_places', u.decimal_places,
                    'purchase_price', COALESCE((
                        SELECT pi.unit_cost
                        FROM public.purchase_items pi
                        JOIN public.purchases pur
                          ON pur.business_id = pi.business_id
                         AND pur.id = pi.purchase_id
                        WHERE pi.business_id = p.business_id
                          AND pi.product_id = p.id
                          AND pi.deleted_at IS NULL
                          AND pur.purchase_status IN (
                              'posted', 'partially_returned', 'returned'
                          )
                          AND pur.deleted_at IS NULL
                        ORDER BY pur.purchase_date DESC, pur.posted_at DESC, pi.id DESC
                        LIMIT 1
                    ), p.purchase_price),
                    'tax_rate', p.tax_rate
                )
                ORDER BY LOWER(p.product_name), p.id
            )
            FROM public.products p
            JOIN public.units u ON u.id = p.unit_id
            JOIN public.business_unit_access bua
              ON bua.business_id = p.business_id
             AND bua.unit_id = p.unit_id
            WHERE p.business_id = p_business_id
              AND p.product_type = 'goods'
              AND p.track_inventory
              AND p.is_active
              AND p.deleted_at IS NULL
              AND u.is_active
        ), '[]'::JSONB)
    )
    INTO v_result;

    RETURN v_result;
END;
$function$;

ALTER FUNCTION public.fn_purchase_reference_data(UUID, UUID, UUID)
OWNER TO nokshighor_purchase_manager;
REVOKE ALL ON FUNCTION public.fn_purchase_reference_data(UUID, UUID, UUID)
FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_purchase_reference_data(UUID, UUID, UUID)
TO nokshighor_app;

CREATE OR REPLACE FUNCTION public.fn_purchase_list(
    p_actor_user_id UUID,
    p_business_id UUID,
    p_branch_id UUID DEFAULT NULL,
    p_limit INTEGER DEFAULT 100,
    p_offset INTEGER DEFAULT 0
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_is_super_admin BOOLEAN;
    v_accessible_branch_ids UUID[] := ARRAY[]::UUID[];
    v_result JSONB;
BEGIN
    IF NOT public.fn_product_catalog_access(
        p_actor_user_id, p_business_id, FALSE
    ) THEN
        RAISE EXCEPTION 'Purchase history access is not allowed'
            USING ERRCODE = '42501';
    END IF;

    IF p_limit < 1 OR p_limit > 100 OR p_offset < 0 THEN
        RAISE EXCEPTION 'Invalid purchase list range'
            USING ERRCODE = 'P0001';
    END IF;

    v_is_super_admin := public.fn_is_super_admin(p_actor_user_id);

    IF NOT v_is_super_admin THEN
        SELECT COALESCE(array_agg(accessible.id), ARRAY[]::UUID[])
        INTO v_accessible_branch_ids
        FROM public.fn_accessible_branch_list(
            p_business_id, p_actor_user_id
        ) accessible;
    END IF;

    IF p_branch_id IS NOT NULL THEN
        PERFORM public.fn_purchase_validate_branch(
            p_actor_user_id, p_business_id, p_branch_id, NULL
        );
    END IF;

    SELECT jsonb_build_object(
        'purchases',
        COALESCE(jsonb_agg(purchase_row ORDER BY purchase_date DESC, created_at DESC), '[]'::JSONB)
    )
    INTO v_result
    FROM (
        SELECT jsonb_build_object(
            'id', pur.id,
            'purchase_number', pur.purchase_number,
            'supplier_id', pur.supplier_id,
            'supplier_name', pur.supplier_name_snapshot,
            'supplier_invoice_number', pur.supplier_invoice_number,
            'purchase_date', pur.purchase_date,
            'due_date', pur.due_date,
            'purchase_status', pur.purchase_status,
            'payment_status', pur.payment_status,
            'warehouse_id', w.id,
            'warehouse_name', w.warehouse_name,
            'branch_id', w.branch_id,
            'branch_name', br.branch_name,
            'subtotal', pur.subtotal,
            'discount_amount', pur.discount_amount,
            'tax_amount', pur.tax_amount,
            'transport_charge', pur.transport_charge,
            'other_charges', pur.other_charges,
            'total_amount', pur.total_amount,
            'notes', pur.notes,
            'created_at', pur.created_at,
            'items', COALESCE((
                SELECT jsonb_agg(
                    jsonb_build_object(
                        'id', pi.id,
                        'product_id', pi.product_id,
                        'product_name', pi.product_name_snapshot,
                        'sku', pi.sku_snapshot,
                        'quantity', pi.quantity,
                        'unit_id', pi.unit_id,
                        'unit_cost', pi.unit_cost,
                        'discount_amount', pi.discount_amount,
                        'tax_rate', pi.tax_rate,
                        'tax_amount', pi.tax_amount,
                        'line_total', pi.line_total
                    )
                    ORDER BY pi.id
                )
                FROM public.purchase_items pi
                WHERE pi.business_id = pur.business_id
                  AND pi.purchase_id = pur.id
                  AND pi.deleted_at IS NULL
            ), '[]'::JSONB)
        ) AS purchase_row,
        pur.purchase_date,
        pur.created_at
        FROM public.purchases pur
        JOIN public.warehouses w
          ON w.business_id = pur.business_id
         AND w.id = pur.warehouse_id
        JOIN public.branches br
          ON br.business_id = w.business_id
         AND br.id = w.branch_id
        WHERE pur.business_id = p_business_id
          AND pur.deleted_at IS NULL
          AND (p_branch_id IS NULL OR w.branch_id = p_branch_id)
          AND (
              v_is_super_admin
              OR w.branch_id = ANY(v_accessible_branch_ids)
          )
        ORDER BY pur.purchase_date DESC, pur.created_at DESC
        LIMIT p_limit
        OFFSET p_offset
    ) purchase_rows;

    RETURN v_result;
END;
$function$;

ALTER FUNCTION public.fn_purchase_list(UUID, UUID, UUID, INTEGER, INTEGER)
OWNER TO nokshighor_purchase_manager;
REVOKE ALL ON FUNCTION public.fn_purchase_list(UUID, UUID, UUID, INTEGER, INTEGER)
FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_purchase_list(UUID, UUID, UUID, INTEGER, INTEGER)
TO nokshighor_app;

CREATE OR REPLACE FUNCTION public.fn_create_purchase_supplier(
    p_actor_user_id UUID,
    p_business_id UUID,
    p_supplier_name TEXT,
    p_phone TEXT DEFAULT NULL,
    p_gstin TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_party_id UUID;
    v_supplier_id UUID;
BEGIN
    IF NOT public.fn_product_catalog_access(
        p_actor_user_id, p_business_id, TRUE
    ) THEN
        RAISE EXCEPTION 'Purchase management access is not allowed'
            USING ERRCODE = '42501';
    END IF;

    IF NULLIF(BTRIM(p_supplier_name), '') IS NULL THEN
        RAISE EXCEPTION 'Supplier name is required'
            USING ERRCODE = 'P0001';
    END IF;

    INSERT INTO public.parties (
        business_id, party_name, party_type, phone, gstin, created_by
    )
    VALUES (
        p_business_id,
        BTRIM(p_supplier_name),
        'business',
        NULLIF(BTRIM(p_phone), ''),
        NULLIF(UPPER(BTRIM(p_gstin)), ''),
        p_actor_user_id
    )
    RETURNING id INTO v_party_id;

    INSERT INTO public.suppliers (business_id, party_id, created_by)
    VALUES (p_business_id, v_party_id, p_actor_user_id)
    RETURNING id INTO v_supplier_id;

    RETURN jsonb_build_object(
        'id', v_supplier_id,
        'supplier_name', BTRIM(p_supplier_name),
        'phone', NULLIF(BTRIM(p_phone), ''),
        'gstin', NULLIF(UPPER(BTRIM(p_gstin)), ''),
        'payment_terms_days', 0
    );
END;
$function$;

ALTER FUNCTION public.fn_create_purchase_supplier(UUID, UUID, TEXT, TEXT, TEXT)
OWNER TO nokshighor_purchase_manager;
REVOKE ALL ON FUNCTION public.fn_create_purchase_supplier(UUID, UUID, TEXT, TEXT, TEXT)
FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_create_purchase_supplier(UUID, UUID, TEXT, TEXT, TEXT)
TO nokshighor_app;

CREATE OR REPLACE FUNCTION public.fn_save_purchase_draft(
    p_actor_user_id UUID,
    p_business_id UUID,
    p_purchase_id UUID,
    p_branch_id UUID,
    p_supplier_id UUID,
    p_warehouse_id UUID,
    p_supplier_invoice_number TEXT,
    p_purchase_date DATE,
    p_due_date DATE,
    p_transport_charge NUMERIC,
    p_other_charges NUMERIC,
    p_notes TEXT,
    p_items JSONB
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_purchase_id UUID := COALESCE(p_purchase_id, gen_random_uuid());
    v_purchase_number TEXT;
    v_shop_name TEXT;
    v_supplier_name TEXT;
    v_supplier_phone TEXT;
    v_supplier_gstin TEXT;
    v_subtotal NUMERIC(14,2) := 0;
    v_discount_total NUMERIC(14,2) := 0;
    v_tax_total NUMERIC(14,2) := 0;
    v_total NUMERIC(14,2);
    v_item JSONB;
    v_product RECORD;
    v_quantity NUMERIC(14,3);
    v_unit_cost NUMERIC(14,2);
    v_discount NUMERIC(14,2);
    v_tax_rate NUMERIC(7,4);
    v_tax NUMERIC(14,2);
    v_line_total NUMERIC(14,2);
    v_gross NUMERIC(14,2);
    v_item_count INTEGER := 0;
BEGIN
    IF NOT public.fn_product_catalog_access(
        p_actor_user_id, p_business_id, TRUE
    ) THEN
        RAISE EXCEPTION 'Purchase management access is not allowed'
            USING ERRCODE = '42501';
    END IF;

    IF p_supplier_id IS NULL OR p_warehouse_id IS NULL
       OR p_purchase_date IS NULL
       OR p_items IS NULL OR jsonb_typeof(p_items) <> 'array'
       OR jsonb_array_length(p_items) = 0 THEN
        RAISE EXCEPTION 'Supplier, warehouse, purchase date and items are required'
            USING ERRCODE = 'P0001';
    END IF;

    IF p_due_date IS NOT NULL AND p_due_date < p_purchase_date THEN
        RAISE EXCEPTION 'Due date cannot be before purchase date'
            USING ERRCODE = 'P0001';
    END IF;
    IF COALESCE(p_transport_charge, 0) < 0
       OR COALESCE(p_other_charges, 0) < 0 THEN
        RAISE EXCEPTION 'Additional charges cannot be negative'
            USING ERRCODE = 'P0001';
    END IF;

    PERFORM public.fn_purchase_validate_branch(
        p_actor_user_id, p_business_id, p_branch_id, p_warehouse_id
    );

    IF NOT EXISTS (
        SELECT 1
        FROM public.warehouses w
        WHERE w.id = p_warehouse_id
          AND w.business_id = p_business_id
          AND w.is_active
          AND w.deleted_at IS NULL
    ) THEN
        RAISE EXCEPTION 'Active warehouse not found'
            USING ERRCODE = 'P0001';
    END IF;

    SELECT p.party_name, p.phone, p.gstin
    INTO v_supplier_name, v_supplier_phone, v_supplier_gstin
    FROM public.suppliers s
    JOIN public.parties p
      ON p.business_id = s.business_id
     AND p.id = s.party_id
    WHERE s.id = p_supplier_id
      AND s.business_id = p_business_id
      AND s.deleted_at IS NULL
      AND p.is_active
      AND p.deleted_at IS NULL;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Active supplier not found'
            USING ERRCODE = 'P0001';
    END IF;

    SELECT b.business_name
    INTO v_shop_name
    FROM public.businesses b
    WHERE b.id = p_business_id;

    IF p_purchase_id IS NOT NULL THEN
        PERFORM 1
        FROM public.purchases pur
        WHERE pur.id = p_purchase_id
          AND pur.business_id = p_business_id
          AND pur.purchase_status = 'draft'
          AND pur.deleted_at IS NULL
        FOR UPDATE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Only an existing purchase draft can be updated'
                USING ERRCODE = 'P0001';
        END IF;
    ELSE
        v_purchase_number := 'PUR-' || TO_CHAR(p_purchase_date, 'YYYYMMDD')
            || '-' || UPPER(SUBSTRING(REPLACE(v_purchase_id::TEXT, '-', '') FROM 1 FOR 8));
    END IF;

    FOR v_item IN SELECT value FROM jsonb_array_elements(p_items)
    LOOP
        v_quantity := NULLIF(v_item ->> 'quantity', '')::NUMERIC;
        v_unit_cost := NULLIF(v_item ->> 'unit_cost', '')::NUMERIC;
        v_discount := COALESCE(NULLIF(v_item ->> 'discount_amount', '')::NUMERIC, 0);

        IF NULLIF(v_item ->> 'product_id', '') IS NULL
           OR v_quantity IS NULL OR v_quantity <= 0
           OR v_unit_cost IS NULL OR v_unit_cost < 0
           OR v_discount < 0 THEN
            RAISE EXCEPTION 'Purchase item quantity, cost and product are invalid'
                USING ERRCODE = 'P0001';
        END IF;

        SELECT p.id, p.product_name, p.sku, p.hsn_sac_code, p.unit_id, p.tax_rate
        INTO v_product
        FROM public.products p
        JOIN public.business_unit_access bua
          ON bua.business_id = p.business_id
         AND bua.unit_id = p.unit_id
        WHERE p.id = (v_item ->> 'product_id')::UUID
          AND p.business_id = p_business_id
          AND p.product_type = 'goods'
          AND p.track_inventory
          AND p.is_active
          AND p.deleted_at IS NULL;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'An active inventory product was not found'
                USING ERRCODE = 'P0001';
        END IF;

        v_tax_rate := COALESCE(
            NULLIF(v_item ->> 'tax_rate', '')::NUMERIC,
            v_product.tax_rate
        );
        IF v_tax_rate < 0 OR v_tax_rate > 100 THEN
            RAISE EXCEPTION 'Purchase tax rate must be between 0 and 100'
                USING ERRCODE = 'P0001';
        END IF;

        v_gross := ROUND(v_quantity * v_unit_cost, 2);
        IF v_discount > v_gross THEN
            RAISE EXCEPTION 'Item discount cannot exceed its gross amount'
                USING ERRCODE = 'P0001';
        END IF;

        v_tax := ROUND((v_gross - v_discount) * v_tax_rate / 100, 2);
        v_line_total := v_gross - v_discount + v_tax;
        v_subtotal := v_subtotal + v_gross;
        v_discount_total := v_discount_total + v_discount;
        v_tax_total := v_tax_total + v_tax;
        v_item_count := v_item_count + 1;
    END LOOP;

    IF v_item_count <> jsonb_array_length(p_items) THEN
        RAISE EXCEPTION 'Purchase items are invalid'
            USING ERRCODE = 'P0001';
    END IF;

    v_total := v_subtotal - v_discount_total + v_tax_total
        + COALESCE(p_transport_charge, 0) + COALESCE(p_other_charges, 0);

    IF p_purchase_id IS NULL THEN
        INSERT INTO public.purchases (
            id, business_id, supplier_id, warehouse_id, purchase_number,
            supplier_invoice_number, purchase_date, due_date, purchase_status,
            payment_status, subtotal, discount_amount, tax_amount,
            transport_charge, other_charges, total_amount, paid_amount, notes,
            supplier_name_snapshot, supplier_phone_snapshot,
            supplier_gstin_snapshot, shop_name_snapshot, created_by
        )
        VALUES (
            v_purchase_id, p_business_id, p_supplier_id, p_warehouse_id,
            v_purchase_number, NULLIF(BTRIM(p_supplier_invoice_number), ''),
            p_purchase_date, p_due_date, 'draft', 'unpaid', v_subtotal,
            v_discount_total, v_tax_total, COALESCE(p_transport_charge, 0),
            COALESCE(p_other_charges, 0), v_total, 0, NULLIF(BTRIM(p_notes), ''),
            v_supplier_name, v_supplier_phone, v_supplier_gstin, v_shop_name,
            p_actor_user_id
        );
    ELSE
        UPDATE public.purchases
        SET supplier_id = p_supplier_id,
            warehouse_id = p_warehouse_id,
            supplier_invoice_number = NULLIF(BTRIM(p_supplier_invoice_number), ''),
            purchase_date = p_purchase_date,
            due_date = p_due_date,
            subtotal = v_subtotal,
            discount_amount = v_discount_total,
            tax_amount = v_tax_total,
            transport_charge = COALESCE(p_transport_charge, 0),
            other_charges = COALESCE(p_other_charges, 0),
            total_amount = v_total,
            notes = NULLIF(BTRIM(p_notes), ''),
            supplier_name_snapshot = v_supplier_name,
            supplier_phone_snapshot = v_supplier_phone,
            supplier_gstin_snapshot = v_supplier_gstin,
            shop_name_snapshot = v_shop_name,
            updated_at = CURRENT_TIMESTAMP,
            updated_by = p_actor_user_id
        WHERE id = p_purchase_id
          AND business_id = p_business_id;

        UPDATE public.purchase_items
        SET deleted_at = CURRENT_TIMESTAMP,
            updated_at = CURRENT_TIMESTAMP,
            updated_by = p_actor_user_id
        WHERE business_id = p_business_id
          AND purchase_id = p_purchase_id
          AND deleted_at IS NULL;
    END IF;

    FOR v_item IN SELECT value FROM jsonb_array_elements(p_items)
    LOOP
        SELECT p.id, p.product_name, p.sku, p.hsn_sac_code, p.unit_id, p.tax_rate
        INTO v_product
        FROM public.products p
        WHERE p.id = (v_item ->> 'product_id')::UUID
          AND p.business_id = p_business_id;

        v_quantity := (v_item ->> 'quantity')::NUMERIC;
        v_unit_cost := (v_item ->> 'unit_cost')::NUMERIC;
        v_discount := COALESCE(NULLIF(v_item ->> 'discount_amount', '')::NUMERIC, 0);
        v_tax_rate := COALESCE(
            NULLIF(v_item ->> 'tax_rate', '')::NUMERIC,
            v_product.tax_rate
        );
        v_gross := ROUND(v_quantity * v_unit_cost, 2);
        v_tax := ROUND((v_gross - v_discount) * v_tax_rate / 100, 2);
        v_line_total := v_gross - v_discount + v_tax;

        INSERT INTO public.purchase_items (
            business_id, purchase_id, product_id, product_name_snapshot,
            sku_snapshot, hsn_sac_snapshot, quantity, unit_id, unit_cost,
            discount_amount, tax_rate, tax_amount, line_total, created_by
        )
        VALUES (
            p_business_id, v_purchase_id, v_product.id, v_product.product_name,
            v_product.sku, v_product.hsn_sac_code, v_quantity, v_product.unit_id,
            v_unit_cost, v_discount, v_tax_rate, v_tax, v_line_total,
            p_actor_user_id
        );
    END LOOP;

    RETURN v_purchase_id;
END;
$function$;

ALTER FUNCTION public.fn_save_purchase_draft(
    UUID, UUID, UUID, UUID, UUID, UUID, TEXT, DATE, DATE, NUMERIC, NUMERIC, TEXT, JSONB
)
OWNER TO nokshighor_purchase_manager;
REVOKE ALL ON FUNCTION public.fn_save_purchase_draft(
    UUID, UUID, UUID, UUID, UUID, UUID, TEXT, DATE, DATE, NUMERIC, NUMERIC, TEXT, JSONB
)
FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_save_purchase_draft(
    UUID, UUID, UUID, UUID, UUID, UUID, TEXT, DATE, DATE, NUMERIC, NUMERIC, TEXT, JSONB
)
TO nokshighor_app;

CREATE OR REPLACE FUNCTION public.fn_post_purchase(
    p_actor_user_id UUID,
    p_business_id UUID,
    p_purchase_id UUID,
    p_branch_id UUID DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_purchase RECORD;
    v_item RECORD;
    v_product_id UUID;
    v_item_count INTEGER;
BEGIN
    IF NOT public.fn_product_catalog_access(
        p_actor_user_id, p_business_id, TRUE
    ) THEN
        RAISE EXCEPTION 'Purchase management access is not allowed'
            USING ERRCODE = '42501';
    END IF;

    SELECT pur.id, pur.warehouse_id, pur.purchase_number, pur.purchase_status,
           pur.purchase_date
    INTO v_purchase
    FROM public.purchases pur
    WHERE pur.id = p_purchase_id
      AND pur.business_id = p_business_id
      AND pur.deleted_at IS NULL
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Purchase not found'
            USING ERRCODE = 'P0001';
    END IF;
    IF v_purchase.purchase_status <> 'draft' THEN
        RAISE EXCEPTION 'Only draft purchases can be posted'
            USING ERRCODE = 'P0001';
    END IF;

    PERFORM public.fn_purchase_validate_branch(
        p_actor_user_id, p_business_id, p_branch_id, v_purchase.warehouse_id
    );

    SELECT COUNT(*)
    INTO v_item_count
    FROM public.purchase_items pi
    WHERE pi.business_id = p_business_id
      AND pi.purchase_id = p_purchase_id
      AND pi.deleted_at IS NULL;

    IF v_item_count = 0 THEN
        RAISE EXCEPTION 'Cannot post a purchase without items'
            USING ERRCODE = 'P0001';
    END IF;

    FOR v_product_id IN
        SELECT DISTINCT pi.product_id
        FROM public.purchase_items pi
        WHERE pi.business_id = p_business_id
          AND pi.purchase_id = p_purchase_id
          AND pi.deleted_at IS NULL
        ORDER BY pi.product_id
    LOOP
        PERFORM pg_catalog.pg_advisory_xact_lock(
            pg_catalog.hashtextextended(
                p_business_id::TEXT || ':' || v_purchase.warehouse_id::TEXT
                || ':' || v_product_id::TEXT,
                0
            )
        );
    END LOOP;

    FOR v_item IN
        SELECT pi.id, pi.product_id, pi.quantity, pi.unit_id, pi.unit_cost
        FROM public.purchase_items pi
        WHERE pi.business_id = p_business_id
          AND pi.purchase_id = p_purchase_id
          AND pi.deleted_at IS NULL
        ORDER BY pi.product_id, pi.id
    LOOP
        INSERT INTO public.stock_ledger (
            business_id, product_id, warehouse_id, movement_type,
            movement_direction, quantity, unit_id, unit_cost, total_cost,
            purchase_item_id, movement_at, notes, created_by
        )
        VALUES (
            p_business_id, v_item.product_id, v_purchase.warehouse_id,
            'purchase_in', 'IN', v_item.quantity, v_item.unit_id,
            v_item.unit_cost, ROUND(v_item.quantity * v_item.unit_cost, 2),
            v_item.id, (v_purchase.purchase_date::TIMESTAMP AT TIME ZONE 'UTC'),
            'Purchase posting: ' || v_purchase.purchase_number,
            p_actor_user_id
        );
    END LOOP;

    UPDATE public.purchases
    SET purchase_status = 'posted',
        posted_at = CURRENT_TIMESTAMP,
        posted_by = p_actor_user_id,
        updated_at = CURRENT_TIMESTAMP,
        updated_by = p_actor_user_id
    WHERE id = p_purchase_id
      AND business_id = p_business_id
      AND purchase_status = 'draft';

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Purchase posting status update failed'
            USING ERRCODE = 'P0001';
    END IF;

    RETURN p_purchase_id;
END;
$function$;

ALTER FUNCTION public.fn_post_purchase(UUID, UUID, UUID, UUID)
OWNER TO nokshighor_purchase_manager;
REVOKE ALL ON FUNCTION public.fn_post_purchase(UUID, UUID, UUID, UUID)
FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_post_purchase(UUID, UUID, UUID, UUID)
TO nokshighor_app;

REVOKE CREATE ON SCHEMA public FROM nokshighor_purchase_manager;

COMMENT ON FUNCTION public.fn_purchase_list(UUID, UUID, UUID, INTEGER, INTEGER)
IS 'Returns branch-scoped purchase history for authorized product catalog readers.';
COMMENT ON FUNCTION public.fn_post_purchase(UUID, UUID, UUID, UUID)
IS 'Posts a purchase atomically and creates stock receipt ledger entries.';

COMMIT;
