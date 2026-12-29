BEGIN;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_roles
        WHERE rolname = 'nokshighor_sale_payment_writer'
    ) THEN
        CREATE ROLE nokshighor_sale_payment_writer
            NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
            NOREPLICATION NOBYPASSRLS NOINHERIT;
    END IF;
END
$$;

CREATE TABLE public.pos_walk_in_parties (
    business_id UUID PRIMARY KEY REFERENCES public.businesses(id) ON DELETE RESTRICT,
    party_id UUID NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT fk_pos_walk_in_party_same_business
        FOREIGN KEY (business_id, party_id)
        REFERENCES public.parties (business_id, id) ON DELETE RESTRICT
);

GRANT USAGE ON SCHEMA public TO nokshighor_sale_payment_writer;
GRANT SELECT ON public.businesses, public.business_users, public.sales,
    public.customers, public.parties, public.payment_methods,
    public.pos_walk_in_parties TO nokshighor_sale_payment_writer;
GRANT INSERT ON public.parties, public.pos_walk_in_parties,
    public.payments, public.sale_payment_allocations
    TO nokshighor_sale_payment_writer;
GRANT UPDATE (paid_amount, payment_status, updated_at, updated_by)
    ON public.sales TO nokshighor_sale_payment_writer;
GRANT SELECT (business_id, id, customer_id, sale_status, deleted_at),
    UPDATE (customer_name_snapshot, customer_phone_snapshot, updated_at, updated_by)
    ON public.sales TO nokshighor_sales_writer;

CREATE OR REPLACE FUNCTION public.fn_seed_pos_payment_methods()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
BEGIN
    INSERT INTO public.payment_methods (
        business_id, method_code, method_name, is_active, display_order
    ) VALUES
        (NEW.id, 'cash', 'Cash', TRUE, 1),
        (NEW.id, 'upi', 'UPI', TRUE, 2),
        (NEW.id, 'card', 'Card', TRUE, 3),
        (NEW.id, 'bank_transfer', 'Bank transfer', TRUE, 4)
    ON CONFLICT (business_id, method_code) DO NOTHING;
    RETURN NEW;
END;
$function$;

CREATE TRIGGER trg_business_seed_pos_payment_methods
AFTER INSERT ON public.businesses
FOR EACH ROW EXECUTE FUNCTION public.fn_seed_pos_payment_methods();

INSERT INTO public.payment_methods (
    business_id, method_code, method_name, is_active, display_order
)
SELECT b.id, defaults.method_code, defaults.method_name, TRUE, defaults.display_order
FROM public.businesses b
CROSS JOIN (VALUES
    ('cash', 'Cash', 1),
    ('upi', 'UPI', 2),
    ('card', 'Card', 3),
    ('bank_transfer', 'Bank transfer', 4)
) AS defaults(method_code, method_name, display_order)
ON CONFLICT (business_id, method_code) DO NOTHING;

GRANT SELECT ON public.payment_methods TO nokshighor_sales_reference_reader;
GRANT SELECT (credit_limit, credit_days)
    ON public.customers TO nokshighor_sales_reference_reader;
GRANT SELECT (party_type, gstin)
    ON public.parties TO nokshighor_sales_reference_reader;

CREATE OR REPLACE FUNCTION public.fn_get_sales_payment_methods(
    p_user_id UUID,
    p_business_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_result JSONB;
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM public.business_users bu
        JOIN public.businesses b ON b.id = bu.business_id
        WHERE bu.user_id = p_user_id
          AND bu.business_id = p_business_id
          AND bu.status = 'active'
          AND b.status = 'active'
          AND b.deleted_at IS NULL
    ) THEN
        RAISE EXCEPTION 'Active business membership required';
    END IF;

    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', pm.id,
        'method_code', pm.method_code,
        'method_name', pm.method_name
    ) ORDER BY pm.display_order, pm.method_name), '[]'::JSONB)
    INTO v_result
    FROM public.payment_methods pm
    WHERE pm.business_id = p_business_id
      AND pm.is_active = TRUE
      AND pm.deleted_at IS NULL;
    RETURN v_result;
END;
$function$;

ALTER FUNCTION public.fn_get_sales_payment_methods(UUID, UUID)
    OWNER TO nokshighor_sales_reference_reader;
REVOKE ALL ON FUNCTION public.fn_get_sales_payment_methods(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_get_sales_payment_methods(UUID, UUID)
    TO nokshighor_app;

CREATE OR REPLACE FUNCTION public.fn_get_sales_customers(
    p_user_id UUID,
    p_business_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_result JSONB;
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM public.business_users bu
        JOIN public.businesses b ON b.id = bu.business_id
        WHERE bu.user_id = p_user_id
          AND bu.business_id = p_business_id
          AND bu.status = 'active'
          AND b.status = 'active'
          AND b.deleted_at IS NULL
    ) THEN
        RAISE EXCEPTION 'Active business membership required';
    END IF;

    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', c.id,
        'customer_name', p.party_name,
        'phone', p.phone,
        'customer_type', p.party_type,
        'gstin', p.gstin,
        'credit_limit', c.credit_limit,
        'credit_days', c.credit_days
    ) ORDER BY p.party_name), '[]'::JSONB)
    INTO v_result
    FROM public.customers c
    JOIN public.parties p ON p.business_id = c.business_id AND p.id = c.party_id
    WHERE c.business_id = p_business_id
      AND c.deleted_at IS NULL
      AND p.deleted_at IS NULL
      AND p.is_active = TRUE;
    RETURN v_result;
END;
$function$;

ALTER FUNCTION public.fn_get_sales_customers(UUID, UUID)
    OWNER TO nokshighor_sales_reference_reader;
REVOKE ALL ON FUNCTION public.fn_get_sales_customers(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_get_sales_customers(UUID, UUID)
    TO nokshighor_app;

CREATE OR REPLACE FUNCTION public.fn_set_walk_in_sale_details(
    p_business_id UUID,
    p_user_id UUID,
    p_sale_id UUID,
    p_customer_name TEXT,
    p_customer_phone TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM public.business_users
        WHERE business_id = p_business_id AND user_id = p_user_id AND status = 'active'
    ) THEN
        RAISE EXCEPTION 'Active business membership required';
    END IF;

    UPDATE public.sales
    SET customer_name_snapshot = COALESCE(NULLIF(BTRIM(p_customer_name), ''), 'Walk-in Customer'),
        customer_phone_snapshot = NULLIF(BTRIM(p_customer_phone), ''),
        updated_at = CURRENT_TIMESTAMP,
        updated_by = p_user_id
    WHERE business_id = p_business_id
      AND id = p_sale_id
      AND customer_id IS NULL
      AND sale_status = 'draft'
      AND deleted_at IS NULL;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Walk-in draft sale not found';
    END IF;
END;
$function$;

ALTER FUNCTION public.fn_set_walk_in_sale_details(UUID, UUID, UUID, TEXT, TEXT)
    OWNER TO nokshighor_sales_writer;
REVOKE ALL ON FUNCTION public.fn_set_walk_in_sale_details(UUID, UUID, UUID, TEXT, TEXT)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_set_walk_in_sale_details(UUID, UUID, UUID, TEXT, TEXT)
    TO nokshighor_app;

CREATE OR REPLACE FUNCTION public.fn_record_sale_payment(
    p_business_id UUID,
    p_user_id UUID,
    p_sale_id UUID,
    p_payment_method_id UUID,
    p_amount NUMERIC,
    p_transaction_reference VARCHAR(120)
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_sale RECORD;
    v_party_id UUID;
    v_payment_id UUID;
    v_payment_number VARCHAR(50);
    v_remaining NUMERIC(14,2);
    v_credit_limit NUMERIC(14,2);
    v_credit_days INTEGER;
    v_outstanding NUMERIC(14,2);
    v_payment_amount NUMERIC(14,2);
BEGIN
    IF p_amount < 0 THEN
        RAISE EXCEPTION 'Payment amount cannot be negative';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.business_users bu
        JOIN public.businesses b ON b.id = bu.business_id
        WHERE bu.business_id = p_business_id AND bu.user_id = p_user_id
          AND bu.status = 'active' AND b.status = 'active' AND b.deleted_at IS NULL
    ) THEN
        RAISE EXCEPTION 'Active business membership required';
    END IF;

    SELECT id, customer_id, sale_date, due_date, total_amount, paid_amount, sale_status
    INTO v_sale
    FROM public.sales
    WHERE business_id = p_business_id AND id = p_sale_id AND deleted_at IS NULL
    FOR UPDATE;
    IF NOT FOUND OR v_sale.sale_status <> 'posted' THEN
        RAISE EXCEPTION 'A posted sale is required for payment';
    END IF;

    v_remaining := v_sale.total_amount - v_sale.paid_amount;
    v_payment_amount := COALESCE(p_amount, v_remaining);
    IF v_payment_amount > v_remaining THEN
        RAISE EXCEPTION 'Payment cannot exceed the outstanding balance';
    END IF;

    IF v_payment_amount > 0 AND NOT EXISTS (
        SELECT 1 FROM public.payment_methods
        WHERE business_id = p_business_id AND id = p_payment_method_id
          AND is_active = TRUE AND deleted_at IS NULL
    ) THEN
        RAISE EXCEPTION 'Payment method is unavailable';
    END IF;

    IF v_sale.customer_id IS NOT NULL THEN
        SELECT party_id, credit_limit, credit_days
        INTO v_party_id, v_credit_limit, v_credit_days
        FROM public.customers
        WHERE business_id = p_business_id AND id = v_sale.customer_id
          AND deleted_at IS NULL
        FOR UPDATE;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Sale customer is unavailable';
        END IF;

        IF v_payment_amount < v_remaining THEN
            IF v_sale.due_date IS NULL
               OR v_sale.due_date > v_sale.sale_date + v_credit_days THEN
                RAISE EXCEPTION 'A due date within the customer credit terms is required';
            END IF;
            SELECT COALESCE(SUM(total_amount - paid_amount), 0)
            INTO v_outstanding
            FROM public.sales
            WHERE business_id = p_business_id
              AND customer_id = v_sale.customer_id
              AND sale_status IN ('posted', 'partially_returned')
              AND payment_status <> 'paid'
              AND deleted_at IS NULL;
            IF v_credit_limit <= 0 OR v_outstanding - v_payment_amount > v_credit_limit THEN
                RAISE EXCEPTION 'Customer credit limit is insufficient';
            END IF;
        END IF;
    ELSE
        IF v_payment_amount < v_remaining THEN
            RAISE EXCEPTION 'Walk-in sales must be paid in full';
        END IF;
        PERFORM pg_catalog.pg_advisory_xact_lock(
            pg_catalog.hashtextextended('pos-walk-in:' || p_business_id::TEXT, 0)
        );
        SELECT party_id INTO v_party_id
        FROM public.pos_walk_in_parties WHERE business_id = p_business_id;
        IF NOT FOUND THEN
            INSERT INTO public.parties (business_id, party_name, party_type, is_active, created_by)
            VALUES (p_business_id, 'Walk-in Customer (POS)', 'individual', TRUE, p_user_id)
            RETURNING id INTO v_party_id;
            INSERT INTO public.pos_walk_in_parties (business_id, party_id)
            VALUES (p_business_id, v_party_id);
        END IF;
    END IF;

    IF v_payment_amount = 0 THEN
        RETURN NULL;
    END IF;

    v_payment_id := gen_random_uuid();
    v_payment_number := 'POS-' || TO_CHAR(CURRENT_DATE, 'YYYYMMDD') || '-'
        || UPPER(SUBSTRING(REPLACE(v_payment_id::TEXT, '-', ''), 1, 12));

    INSERT INTO public.payments (
        id, business_id, payment_number, party_id, payment_method_id,
        payment_direction, payment_category, payment_status, payment_date,
        amount, transaction_reference, idempotency_key, posted_at, posted_by, created_by
    ) VALUES (
        v_payment_id, p_business_id, v_payment_number, v_party_id, p_payment_method_id,
        'in', 'invoice', 'posted', CURRENT_DATE, v_payment_amount,
        NULLIF(BTRIM(p_transaction_reference), ''), v_payment_id::TEXT,
        CURRENT_TIMESTAMP, p_user_id, p_user_id
    );

    INSERT INTO public.sale_payment_allocations (
        business_id, payment_id, sale_id, allocated_amount, allocation_date, created_by
    ) VALUES (p_business_id, v_payment_id, p_sale_id, v_payment_amount, CURRENT_DATE, p_user_id);

    UPDATE public.sales
    SET paid_amount = paid_amount + v_payment_amount,
        payment_status = CASE
            WHEN paid_amount + v_payment_amount >= total_amount THEN 'paid'
            ELSE 'partially_paid'
        END,
        updated_at = CURRENT_TIMESTAMP,
        updated_by = p_user_id
    WHERE business_id = p_business_id AND id = p_sale_id;

    RETURN v_payment_id;
END;
$function$;

GRANT SELECT ON public.payment_methods, public.sales, public.customers,
    public.parties, public.businesses, public.business_users
    TO nokshighor_sale_payment_writer;
GRANT UPDATE (credit_limit, credit_days)
    ON public.customers TO nokshighor_sale_payment_writer;
GRANT INSERT ON public.payments, public.sale_payment_allocations, public.parties,
    public.pos_walk_in_parties TO nokshighor_sale_payment_writer;
GRANT UPDATE (paid_amount, payment_status, updated_at, updated_by)
    ON public.sales TO nokshighor_sale_payment_writer;

ALTER FUNCTION public.fn_record_sale_payment(UUID, UUID, UUID, UUID, NUMERIC, VARCHAR)
    OWNER TO nokshighor_sale_payment_writer;
REVOKE ALL ON FUNCTION public.fn_record_sale_payment(UUID, UUID, UUID, UUID, NUMERIC, VARCHAR)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_record_sale_payment(UUID, UUID, UUID, UUID, NUMERIC, VARCHAR)
    TO nokshighor_app;

COMMIT;