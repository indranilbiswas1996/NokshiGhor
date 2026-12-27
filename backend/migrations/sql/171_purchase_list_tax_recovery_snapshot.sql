BEGIN;

GRANT SELECT (input_tax_recoverable_snapshot)
ON public.purchases TO nokshighor_purchase_manager;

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
            'input_tax_recoverable_snapshot', pur.input_tax_recoverable_snapshot,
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

COMMIT;
