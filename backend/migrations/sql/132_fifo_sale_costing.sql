BEGIN;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_roles
        WHERE rolname = 'nokshighor_fifo_allocator'
    ) THEN
        CREATE ROLE nokshighor_fifo_allocator
            NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
            NOREPLICATION NOBYPASSRLS NOINHERIT;
    END IF;
END;
$$;

GRANT USAGE ON SCHEMA public TO nokshighor_fifo_allocator;
GRANT CREATE ON SCHEMA public TO nokshighor_fifo_allocator;

GRANT SELECT (
    id, business_id, product_id, warehouse_id, movement_direction,
    quantity, unit_cost, movement_at, created_at
)
ON public.stock_ledger TO nokshighor_fifo_allocator;
GRANT SELECT (id, business_id, sale_id, product_id, cost_price_snapshot)
ON public.sale_items TO nokshighor_fifo_allocator;
GRANT UPDATE (cost_price_snapshot)
ON public.sale_items TO nokshighor_fifo_allocator;

CREATE TABLE public.stock_ledger_fifo_allocations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    business_id UUID NOT NULL,
    outbound_ledger_id UUID NOT NULL,
    inbound_ledger_id UUID NOT NULL,
    quantity NUMERIC(14,3) NOT NULL CHECK (quantity > 0),
    unit_cost NUMERIC(14,2) NOT NULL CHECK (unit_cost >= 0),
    total_cost NUMERIC(14,2) NOT NULL CHECK (total_cost >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_fifo_allocation_outbound
        FOREIGN KEY (business_id, outbound_ledger_id)
        REFERENCES public.stock_ledger (business_id, id)
        ON DELETE RESTRICT,
    CONSTRAINT fk_fifo_allocation_inbound
        FOREIGN KEY (business_id, inbound_ledger_id)
        REFERENCES public.stock_ledger (business_id, id)
        ON DELETE RESTRICT,
    CONSTRAINT uq_fifo_allocation_source
        UNIQUE (business_id, outbound_ledger_id, inbound_ledger_id)
);

CREATE INDEX idx_fifo_allocation_inbound
    ON public.stock_ledger_fifo_allocations (business_id, inbound_ledger_id);

GRANT INSERT (
    business_id, outbound_ledger_id, inbound_ledger_id,
    quantity, unit_cost, total_cost
)
ON public.stock_ledger_fifo_allocations TO nokshighor_fifo_allocator;

CREATE OR REPLACE FUNCTION public.fn_fifo_calculate_sale_allocation(
    p_business_id UUID,
    p_product_id UUID,
    p_warehouse_id UUID,
    p_quantity NUMERIC,
    p_exclude_ledger_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_previous_outflow NUMERIC(14,3);
    v_needed NUMERIC(14,3) := p_quantity;
    v_take NUMERIC(14,3);
    v_layer RECORD;
    v_allocations JSONB := '[]'::JSONB;
    v_layer_cost NUMERIC(14,2);
    v_total_cost NUMERIC(14,2) := 0;
BEGIN
    SELECT COALESCE(SUM(sl.quantity), 0)
    INTO v_previous_outflow
    FROM public.stock_ledger sl
    WHERE sl.business_id = p_business_id
      AND sl.product_id = p_product_id
      AND sl.warehouse_id = p_warehouse_id
      AND sl.movement_direction = 'OUT'
      AND (p_exclude_ledger_id IS NULL OR sl.id <> p_exclude_ledger_id);

    FOR v_layer IN
        WITH inbound_layers AS (
            SELECT
                sl.id,
                sl.quantity,
                sl.unit_cost,
                sl.movement_at,
                sl.created_at,
                COALESCE(
                    SUM(sl.quantity) OVER (
                        ORDER BY sl.movement_at, sl.created_at, sl.id
                        ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
                    ),
                    0
                ) AS quantity_before_layer
            FROM public.stock_ledger sl
            WHERE sl.business_id = p_business_id
              AND sl.product_id = p_product_id
              AND sl.warehouse_id = p_warehouse_id
              AND sl.movement_direction = 'IN'
        )
        SELECT
            il.id,
            il.unit_cost,
            GREATEST(
                0,
                il.quantity
                - GREATEST(0, v_previous_outflow - il.quantity_before_layer)
            )::NUMERIC(14,3) AS available_quantity
        FROM inbound_layers il
        WHERE GREATEST(
            0,
            il.quantity
            - GREATEST(0, v_previous_outflow - il.quantity_before_layer)
        ) > 0
        ORDER BY il.movement_at, il.created_at, il.id
    LOOP
        EXIT WHEN v_needed <= 0;

        v_take := LEAST(v_needed, v_layer.available_quantity);
        v_layer_cost := ROUND(v_take * v_layer.unit_cost, 2);
        v_total_cost := v_total_cost + v_layer_cost;
        v_allocations := v_allocations || jsonb_build_array(
            jsonb_build_object(
                'inbound_ledger_id', v_layer.id,
                'quantity', v_take,
                'unit_cost', v_layer.unit_cost,
                'total_cost', v_layer_cost
            )
        );
        v_needed := v_needed - v_take;
    END LOOP;

    IF v_needed > 0 THEN
        RAISE EXCEPTION 'Insufficient FIFO stock layers for sale'
            USING ERRCODE = 'P0001';
    END IF;

    RETURN jsonb_build_object(
        'allocations', v_allocations,
        'total_cost', v_total_cost
    );
END;
$function$;

ALTER FUNCTION public.fn_fifo_calculate_sale_allocation(
    UUID, UUID, UUID, NUMERIC, UUID
)
OWNER TO nokshighor_fifo_allocator;
REVOKE ALL ON FUNCTION public.fn_fifo_calculate_sale_allocation(
    UUID, UUID, UUID, NUMERIC, UUID
)
FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.fn_fifo_assign_sale_cost()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_result JSONB;
    v_total_cost NUMERIC(14,2);
BEGIN
    IF NEW.movement_type <> 'sale_out' THEN
        RETURN NEW;
    END IF;

    v_result := public.fn_fifo_calculate_sale_allocation(
        NEW.business_id,
        NEW.product_id,
        NEW.warehouse_id,
        NEW.quantity,
        NEW.id
    );
    v_total_cost := (v_result ->> 'total_cost')::NUMERIC(14,2);

    NEW.total_cost := v_total_cost;
    NEW.unit_cost := ROUND(v_total_cost / NEW.quantity, 2);

    UPDATE public.sale_items
    SET cost_price_snapshot = NEW.unit_cost
    WHERE business_id = NEW.business_id
      AND id = NEW.sale_item_id;

    RETURN NEW;
END;
$function$;

ALTER FUNCTION public.fn_fifo_assign_sale_cost()
OWNER TO nokshighor_fifo_allocator;
REVOKE ALL ON FUNCTION public.fn_fifo_assign_sale_cost() FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.fn_fifo_record_sale_allocations()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_result JSONB;
    v_allocation JSONB;
    v_recorded_total NUMERIC(14,2) := 0;
BEGIN
    IF NEW.movement_type <> 'sale_out' THEN
        RETURN NULL;
    END IF;

    v_result := public.fn_fifo_calculate_sale_allocation(
        NEW.business_id,
        NEW.product_id,
        NEW.warehouse_id,
        NEW.quantity,
        NEW.id
    );

    FOR v_allocation IN
        SELECT value FROM jsonb_array_elements(v_result -> 'allocations')
    LOOP
        INSERT INTO public.stock_ledger_fifo_allocations (
            business_id, outbound_ledger_id, inbound_ledger_id,
            quantity, unit_cost, total_cost
        )
        VALUES (
            NEW.business_id,
            NEW.id,
            (v_allocation ->> 'inbound_ledger_id')::UUID,
            (v_allocation ->> 'quantity')::NUMERIC(14,3),
            (v_allocation ->> 'unit_cost')::NUMERIC(14,2),
            (v_allocation ->> 'total_cost')::NUMERIC(14,2)
        );

        v_recorded_total := v_recorded_total
            + (v_allocation ->> 'total_cost')::NUMERIC(14,2);
    END LOOP;

    IF v_recorded_total <> NEW.total_cost THEN
        RAISE EXCEPTION 'FIFO cost allocation did not match the posted sale cost'
            USING ERRCODE = 'P0001';
    END IF;

    RETURN NULL;
END;
$function$;

ALTER FUNCTION public.fn_fifo_record_sale_allocations()
OWNER TO nokshighor_fifo_allocator;
REVOKE ALL ON FUNCTION public.fn_fifo_record_sale_allocations() FROM PUBLIC;

CREATE TRIGGER trg_fifo_assign_sale_cost
BEFORE INSERT ON public.stock_ledger
FOR EACH ROW
WHEN (NEW.movement_type = 'sale_out')
EXECUTE FUNCTION public.fn_fifo_assign_sale_cost();

CREATE TRIGGER trg_fifo_record_sale_allocations
AFTER INSERT ON public.stock_ledger
FOR EACH ROW
WHEN (NEW.movement_type = 'sale_out')
EXECUTE FUNCTION public.fn_fifo_record_sale_allocations();

REVOKE CREATE ON SCHEMA public FROM nokshighor_fifo_allocator;

COMMENT ON TABLE public.stock_ledger_fifo_allocations
IS 'Immutable FIFO source-layer allocation for each posted sale-out stock ledger row.';

COMMIT;
