BEGIN;

CREATE OR REPLACE FUNCTION public.fn_unassign_product_tax(
    p_user_id UUID,
    p_business_id UUID,
    p_product_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_assignment_id UUID;
    v_old_assignment JSONB;
BEGIN
    IF NOT public.fn_is_super_admin(p_user_id)
       AND NOT EXISTS (
           SELECT 1
           FROM public.business_users bu
           JOIN public.businesses b ON b.id = bu.business_id
           JOIN public.roles r ON r.id = bu.role_id
           WHERE bu.user_id = p_user_id
             AND bu.business_id = p_business_id
             AND bu.status = 'active'
             AND b.status = 'active'
             AND b.deleted_at IS NULL
             AND LOWER(BTRIM(r.role_name)) = 'owner'
       )
    THEN
        RAISE EXCEPTION 'Super Admin or business Owner access is required'
            USING ERRCODE = '42501';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.products product
        WHERE product.business_id = p_business_id
          AND product.id = p_product_id
          AND product.deleted_at IS NULL
    ) THEN
        RAISE EXCEPTION 'Product not found';
    END IF;

    SELECT assignment.id, to_jsonb(assignment)
    INTO v_assignment_id, v_old_assignment
    FROM public.product_tax_assignments assignment
    WHERE assignment.business_id = p_business_id
      AND assignment.product_id = p_product_id
      AND assignment.assignment_status = 'active'
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Active product tax assignment not found';
    END IF;

    UPDATE public.product_tax_assignments
    SET assignment_status = 'superseded',
        updated_at = now(),
        updated_by = p_user_id
    WHERE business_id = p_business_id
      AND id = v_assignment_id;

    INSERT INTO public.product_tax_assignment_history (
        business_id,
        product_id,
        old_assignment,
        new_assignment,
        changed_by,
        source
    )
    VALUES (
        p_business_id,
        p_product_id,
        v_old_assignment,
        NULL,
        p_user_id,
        'manual'
    );

    RETURN TRUE;
END;
$function$;

ALTER FUNCTION public.fn_unassign_product_tax(UUID, UUID, UUID)
    OWNER TO nokshighor_tax_writer;

REVOKE ALL ON FUNCTION public.fn_unassign_product_tax(UUID, UUID, UUID)
    FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.fn_unassign_product_tax(UUID, UUID, UUID)
    TO nokshighor_app;

COMMIT;
