BEGIN;

GRANT UPDATE (deleted_at)
ON public.opening_stock_documents
TO nokshighor_opening_stock_writer;

CREATE OR REPLACE FUNCTION public.fn_delete_opening_stock_draft(
    p_business_id UUID,
    p_user_id UUID,
    p_document_id UUID
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_document RECORD;
BEGIN
    IF p_business_id IS NULL
       OR p_user_id IS NULL
       OR p_document_id IS NULL THEN
        RAISE EXCEPTION 'Business, user and document are required';
    END IF;

    PERFORM 1
    FROM public.business_users bu
    JOIN public.businesses b
      ON b.id = bu.business_id
    WHERE bu.business_id = p_business_id
      AND bu.user_id = p_user_id
      AND bu.status = 'active'
      AND b.status = 'active'
      AND b.deleted_at IS NULL;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'User has no active access to this business';
    END IF;

    SELECT d.opening_status, d.deleted_at
    INTO v_document
    FROM public.opening_stock_documents d
    WHERE d.business_id = p_business_id
      AND d.id = p_document_id
    FOR UPDATE;

    IF NOT FOUND OR v_document.deleted_at IS NOT NULL THEN
        RAISE EXCEPTION 'Opening stock draft is unavailable';
    END IF;

    IF v_document.opening_status <> 'draft' THEN
        RAISE EXCEPTION 'Only draft opening stock documents can be deleted';
    END IF;

    UPDATE public.opening_stock_documents
    SET
        deleted_at = CURRENT_TIMESTAMP,
        updated_at = CURRENT_TIMESTAMP,
        updated_by = p_user_id
    WHERE business_id = p_business_id
      AND id = p_document_id;

    RETURN p_document_id;
END;
$function$;

GRANT CREATE ON SCHEMA public
TO nokshighor_opening_stock_writer;

ALTER FUNCTION public.fn_delete_opening_stock_draft(UUID, UUID, UUID)
OWNER TO nokshighor_opening_stock_writer;

REVOKE CREATE ON SCHEMA public
FROM nokshighor_opening_stock_writer;

REVOKE ALL
ON FUNCTION public.fn_delete_opening_stock_draft(UUID, UUID, UUID)
FROM PUBLIC;

GRANT EXECUTE
ON FUNCTION public.fn_delete_opening_stock_draft(UUID, UUID, UUID)
TO nokshighor_app;

COMMENT ON FUNCTION public.fn_delete_opening_stock_draft(UUID, UUID, UUID)
IS 'Soft-deletes an active opening stock draft after validating business membership and draft status.';

COMMIT;
