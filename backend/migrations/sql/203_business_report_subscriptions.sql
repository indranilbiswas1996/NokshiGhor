BEGIN;

CREATE TABLE public.business_report_subscriptions (
    business_id UUID PRIMARY KEY
        REFERENCES public.businesses(id) ON DELETE RESTRICT,
    plan_id TEXT NOT NULL
        CHECK (plan_id IN ('silver', 'gold', 'platinum', 'diamond')),
    subscription_date DATE NOT NULL,
    expiry_date DATE NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
    CONSTRAINT chk_business_report_subscription_dates
        CHECK (expiry_date >= subscription_date)
);

GRANT SELECT (
    business_id, plan_id, subscription_date, expiry_date, updated_at, updated_by
)
ON public.business_report_subscriptions TO nokshighor_permission_reader;

GRANT INSERT (
    business_id, plan_id, subscription_date, expiry_date, updated_at, updated_by
),
UPDATE (
    plan_id, subscription_date, expiry_date, updated_at, updated_by
)
ON public.business_report_subscriptions TO nokshighor_permission_reader;

CREATE OR REPLACE FUNCTION public.fn_business_report_access(
    p_actor_user_id UUID,
    p_business_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_plan_id TEXT;
    v_subscription_date DATE;
    v_expiry_date DATE;
    v_updated_at TIMESTAMPTZ;
    v_status TEXT;
    v_report_ids TEXT[] := ARRAY[]::TEXT[];
    v_is_super_admin BOOLEAN;
BEGIN
    v_is_super_admin := public.fn_is_super_admin(p_actor_user_id);

    IF NOT EXISTS (
        SELECT 1
        FROM public.businesses b
        WHERE b.id = p_business_id
          AND b.status = 'active'
          AND b.deleted_at IS NULL
    ) OR (
        NOT v_is_super_admin
        AND NOT EXISTS (
            SELECT 1
            FROM public.business_users bu
            WHERE bu.business_id = p_business_id
              AND bu.user_id = p_actor_user_id
              AND bu.status = 'active'
        )
    ) THEN
        RAISE EXCEPTION 'You do not have access to reports for this business'
            USING ERRCODE = '42501';
    END IF;

    SELECT
        s.plan_id,
        s.subscription_date,
        s.expiry_date,
        s.updated_at
    INTO
        v_plan_id,
        v_subscription_date,
        v_expiry_date,
        v_updated_at
    FROM public.business_report_subscriptions s
    WHERE s.business_id = p_business_id;

    IF v_plan_id IS NULL THEN
        v_status := 'unassigned';
    ELSIF CURRENT_DATE < v_subscription_date THEN
        v_status := 'scheduled';
    ELSIF CURRENT_DATE > v_expiry_date THEN
        v_status := 'expired';
    ELSE
        v_status := 'active';
    END IF;

    IF v_status = 'active' THEN
        v_report_ids := CASE v_plan_id
            WHEN 'silver' THEN ARRAY['sales-summary', 'low-stock']::TEXT[]
            WHEN 'gold' THEN ARRAY[
                'sales-summary', 'low-stock', 'product-sales',
                'purchase-summary', 'inventory-valuation'
            ]::TEXT[]
            WHEN 'platinum' THEN ARRAY[
                'sales-summary', 'low-stock', 'product-sales',
                'purchase-summary', 'inventory-valuation',
                'tax-summary', 'customer-balances'
            ]::TEXT[]
            WHEN 'diamond' THEN ARRAY[
                'sales-summary', 'low-stock', 'product-sales',
                'purchase-summary', 'inventory-valuation',
                'tax-summary', 'customer-balances',
                'profit-loss', 'stock-movement'
            ]::TEXT[]
            ELSE ARRAY[]::TEXT[]
        END;
    END IF;

    RETURN jsonb_build_object(
        'business_id', p_business_id,
        'plan_id', v_plan_id,
        'subscription_date', v_subscription_date,
        'expiry_date', v_expiry_date,
        'status', v_status,
        'is_active', v_status = 'active',
        'report_ids', to_jsonb(v_report_ids),
        'updated_at', v_updated_at
    );
END;
$function$;

CREATE OR REPLACE FUNCTION public.fn_business_report_subscription_for_control(
    p_actor_user_id UUID,
    p_business_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
BEGIN
    IF NOT public.fn_business_access_control_can_manage(
        p_actor_user_id, p_business_id
    ) THEN
        RAISE EXCEPTION 'You cannot view report access for this business'
            USING ERRCODE = '42501';
    END IF;

    RETURN public.fn_business_report_access(p_actor_user_id, p_business_id);
END;
$function$;

CREATE OR REPLACE FUNCTION public.fn_save_business_report_subscription(
    p_actor_user_id UUID,
    p_business_id UUID,
    p_plan_id TEXT,
    p_subscription_date DATE,
    p_expiry_date DATE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
BEGIN
    IF NOT public.fn_is_super_admin(p_actor_user_id) THEN
        RAISE EXCEPTION 'Only a Super Admin can assign report access for this business'
            USING ERRCODE = '42501';
    END IF;

    IF p_plan_id IS NULL
       OR p_plan_id NOT IN ('silver', 'gold', 'platinum', 'diamond')
       OR p_subscription_date IS NULL
       OR p_expiry_date IS NULL
       OR p_expiry_date < p_subscription_date THEN
        RAISE EXCEPTION 'The report plan or subscription dates are invalid'
            USING ERRCODE = '22023';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.businesses b
        WHERE b.id = p_business_id
          AND b.status = 'active'
          AND b.deleted_at IS NULL
    ) THEN
        RAISE EXCEPTION 'The selected business is not available'
            USING ERRCODE = '42501';
    END IF;

    INSERT INTO public.business_report_subscriptions (
        business_id,
        plan_id,
        subscription_date,
        expiry_date,
        updated_at,
        updated_by
    )
    VALUES (
        p_business_id,
        p_plan_id,
        p_subscription_date,
        p_expiry_date,
        NOW(),
        p_actor_user_id
    )
    ON CONFLICT (business_id)
    DO UPDATE SET
        plan_id = p_plan_id,
        subscription_date = p_subscription_date,
        expiry_date = p_expiry_date,
        updated_at = NOW(),
        updated_by = p_actor_user_id;

    RETURN public.fn_business_report_subscription_for_control(
        p_actor_user_id, p_business_id
    );
END;
$function$;

ALTER FUNCTION public.fn_business_report_access(UUID, UUID)
    OWNER TO nokshighor_permission_reader;
ALTER FUNCTION public.fn_business_report_subscription_for_control(UUID, UUID)
    OWNER TO nokshighor_permission_reader;
ALTER FUNCTION public.fn_save_business_report_subscription(UUID, UUID, TEXT, DATE, DATE)
    OWNER TO nokshighor_permission_reader;

REVOKE ALL ON FUNCTION public.fn_business_report_access(UUID, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_business_report_subscription_for_control(UUID, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_save_business_report_subscription(UUID, UUID, TEXT, DATE, DATE)
    FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.fn_business_report_access(UUID, UUID)
    TO nokshighor_app;
GRANT EXECUTE ON FUNCTION public.fn_business_report_subscription_for_control(UUID, UUID)
    TO nokshighor_app;
GRANT EXECUTE ON FUNCTION public.fn_save_business_report_subscription(UUID, UUID, TEXT, DATE, DATE)
    TO nokshighor_app;

COMMIT;
