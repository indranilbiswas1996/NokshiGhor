BEGIN;

-- 1. Extend tax components with generic calculation metadata.
ALTER TABLE public.tax_components
    ADD COLUMN IF NOT EXISTS calculation_type VARCHAR(20) NOT NULL DEFAULT 'percentage',
    ADD COLUMN IF NOT EXISTS fixed_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS display_order SMALLINT NOT NULL DEFAULT 1,
    ADD COLUMN IF NOT EXISTS calculation_dependency_id UUID,
    ADD COLUMN IF NOT EXISTS conditional_rules JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.tax_components
    DROP CONSTRAINT IF EXISTS chk_tax_component_calculation_type,
    ADD CONSTRAINT chk_tax_component_calculation_type
        CHECK (calculation_type IN ('percentage', 'fixed_amount')),
    DROP CONSTRAINT IF EXISTS chk_tax_component_fixed_amount,
    ADD CONSTRAINT chk_tax_component_fixed_amount
        CHECK (fixed_amount >= 0),
    DROP CONSTRAINT IF EXISTS chk_tax_component_display_order,
    ADD CONSTRAINT chk_tax_component_display_order
        CHECK (display_order > 0);

ALTER TABLE public.tax_components
    DROP CONSTRAINT IF EXISTS fk_tax_component_dependency,
    ADD CONSTRAINT fk_tax_component_dependency
        FOREIGN KEY (business_id, calculation_dependency_id)
        REFERENCES public.tax_components(business_id, id)
        ON DELETE RESTRICT;

-- 2. Snapshot complete generic component configuration in every version.
ALTER TABLE public.tax_profile_version_components
    ADD COLUMN IF NOT EXISTS calculation_type VARCHAR(20) NOT NULL DEFAULT 'percentage',
    ADD COLUMN IF NOT EXISTS fixed_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS calculation_dependency_component_id UUID,
    ADD COLUMN IF NOT EXISTS conditional_rules_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
    ADD COLUMN IF NOT EXISTS relevant_configuration_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.tax_profile_version_components
    DROP CONSTRAINT IF EXISTS chk_tax_profile_component_calculation_type,
    ADD CONSTRAINT chk_tax_profile_component_calculation_type
        CHECK (calculation_type IN ('percentage', 'fixed_amount')),
    DROP CONSTRAINT IF EXISTS chk_tax_profile_component_fixed_amount,
    ADD CONSTRAINT chk_tax_profile_component_fixed_amount
        CHECK (fixed_amount >= 0);

-- 3. Add complete business tax settings fields.
ALTER TABLE public.business_tax_settings
    ADD COLUMN IF NOT EXISTS country VARCHAR(100),
    ADD COLUMN IF NOT EXISTS state VARCHAR(100),
    ADD COLUMN IF NOT EXISTS region VARCHAR(100),
    ADD COLUMN IF NOT EXISTS tax_registration_number VARCHAR(100),
    ADD COLUMN IF NOT EXISTS registration_type VARCHAR(50),
    ADD COLUMN IF NOT EXISTS default_tax_type_id UUID,
    ADD COLUMN IF NOT EXISTS tax_jurisdiction VARCHAR(100),
    ADD COLUMN IF NOT EXISTS place_of_supply VARCHAR(100),
    ADD COLUMN IF NOT EXISTS intra_state_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS inter_state_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS configuration JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.business_tax_settings
    DROP CONSTRAINT IF EXISTS fk_business_tax_default_type,
    ADD CONSTRAINT fk_business_tax_default_type
        FOREIGN KEY (business_id, default_tax_type_id)
        REFERENCES public.tax_types(business_id, id)
        ON DELETE RESTRICT;

-- 4. Product tax assignments for future Product integration.
CREATE TABLE IF NOT EXISTS public.product_tax_assignments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    business_id UUID NOT NULL,
    product_id UUID NOT NULL,
    tax_profile_id UUID,
    tax_profile_version_id UUID,
    effective_from TIMESTAMPTZ NOT NULL DEFAULT now(),
    effective_to TIMESTAMPTZ,
    assignment_status VARCHAR(20) NOT NULL DEFAULT 'active',
    assignment_source VARCHAR(30) NOT NULL DEFAULT 'manual',
    tax_mapping_rule_id UUID,
    is_manual_override BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by UUID,
    updated_at TIMESTAMPTZ,
    updated_by UUID,

    CONSTRAINT uq_product_tax_assignment_id UNIQUE (business_id, id),
    CONSTRAINT fk_product_tax_assignment_business
        FOREIGN KEY (business_id) REFERENCES public.businesses(id) ON DELETE RESTRICT,
    CONSTRAINT fk_product_tax_assignment_product
        FOREIGN KEY (business_id, product_id)
        REFERENCES public.products(business_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_product_tax_assignment_profile
        FOREIGN KEY (business_id, tax_profile_id)
        REFERENCES public.tax_profiles(business_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_product_tax_assignment_version
        FOREIGN KEY (business_id, tax_profile_version_id)
        REFERENCES public.tax_profile_versions(business_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_product_tax_assignment_mapping_rule
        FOREIGN KEY (business_id, tax_mapping_rule_id)
        REFERENCES public.tax_mapping_rules(business_id, id) ON DELETE RESTRICT,
    CONSTRAINT chk_product_tax_assignment_status
        CHECK (assignment_status IN ('active', 'inactive', 'superseded')),
    CONSTRAINT chk_product_tax_assignment_source
        CHECK (assignment_source IN ('manual', 'automatic', 'scheduled')),
    CONSTRAINT chk_product_tax_assignment_period
        CHECK (effective_to IS NULL OR effective_to > effective_from),
    CONSTRAINT chk_product_tax_assignment_profile_pair
        CHECK (
            (tax_profile_id IS NULL AND tax_profile_version_id IS NULL)
            OR (tax_profile_id IS NOT NULL AND tax_profile_version_id IS NOT NULL)
        )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_active_product_tax_assignment
ON public.product_tax_assignments (business_id, product_id)
WHERE assignment_status = 'active';

CREATE INDEX IF NOT EXISTS idx_product_tax_assignment_lookup
ON public.product_tax_assignments (business_id, product_id, effective_from, effective_to);

CREATE TABLE IF NOT EXISTS public.product_tax_assignment_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    business_id UUID NOT NULL,
    product_id UUID NOT NULL,
    old_assignment JSONB,
    new_assignment JSONB,
    changed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    changed_by UUID,
    source VARCHAR(30) NOT NULL DEFAULT 'manual',
    tax_mapping_rule_id UUID,
    CONSTRAINT fk_product_tax_assignment_history_business
        FOREIGN KEY (business_id) REFERENCES public.businesses(id) ON DELETE RESTRICT,
    CONSTRAINT fk_product_tax_assignment_history_product
        FOREIGN KEY (business_id, product_id)
        REFERENCES public.products(business_id, id) ON DELETE RESTRICT
);

-- 5. Automatic mapping history and manual override policy.
ALTER TABLE public.tax_mapping_rule_sets
    ADD COLUMN IF NOT EXISTS manual_override_allowed BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS conflict_policy VARCHAR(30) NOT NULL DEFAULT 'highest_priority';

ALTER TABLE public.tax_mapping_rule_sets
    DROP CONSTRAINT IF EXISTS chk_tax_mapping_conflict_policy,
    ADD CONSTRAINT chk_tax_mapping_conflict_policy
        CHECK (conflict_policy IN ('highest_priority', 'manual_review', 'no_assignment'));

CREATE TABLE IF NOT EXISTS public.tax_mapping_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    business_id UUID NOT NULL,
    product_id UUID,
    hsn_sac_code VARCHAR(20),
    category_id UUID,
    tax_profile_id UUID,
    tax_profile_version_id UUID,
    tax_mapping_rule_id UUID,
    resolution_reason TEXT,
    source VARCHAR(30) NOT NULL DEFAULT 'preview',
    resolved_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    resolved_by UUID,
    CONSTRAINT fk_tax_mapping_history_business
        FOREIGN KEY (business_id) REFERENCES public.businesses(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_tax_mapping_history_business_time
ON public.tax_mapping_history (business_id, resolved_at DESC);

-- 6. Schedule profile changes as well as mapping-rule-set changes.
ALTER TABLE public.tax_schedules
    ADD COLUMN IF NOT EXISTS tax_profile_version_id UUID,
    ADD COLUMN IF NOT EXISTS target_entity_type VARCHAR(30),
    ADD COLUMN IF NOT EXISTS target_entity_id UUID,
    ADD COLUMN IF NOT EXISTS schedule_type VARCHAR(30) NOT NULL DEFAULT 'mapping_activation';

ALTER TABLE public.tax_schedules
    ALTER COLUMN rule_set_id DROP NOT NULL;

ALTER TABLE public.tax_schedules
    DROP CONSTRAINT IF EXISTS fk_tax_schedule_profile_version,
    ADD CONSTRAINT fk_tax_schedule_profile_version
        FOREIGN KEY (business_id, tax_profile_version_id)
        REFERENCES public.tax_profile_versions(business_id, id) ON DELETE RESTRICT,
    DROP CONSTRAINT IF EXISTS chk_tax_schedule_type,
    ADD CONSTRAINT chk_tax_schedule_type
        CHECK (schedule_type IN ('mapping_activation', 'profile_activation', 'rate_change'));

-- 7. Extend audit log references and keep audit append-only.
ALTER TABLE public.tax_audit_logs
    ADD COLUMN IF NOT EXISTS tax_profile_id UUID,
    ADD COLUMN IF NOT EXISTS tax_profile_version_id UUID,
    ADD COLUMN IF NOT EXISTS actor_user_id UUID;

ALTER TABLE public.tax_audit_logs
    DROP CONSTRAINT IF EXISTS fk_tax_audit_profile,
    ADD CONSTRAINT fk_tax_audit_profile
        FOREIGN KEY (business_id, tax_profile_id)
        REFERENCES public.tax_profiles(business_id, id) ON DELETE RESTRICT,
    DROP CONSTRAINT IF EXISTS fk_tax_audit_profile_version,
    ADD CONSTRAINT fk_tax_audit_profile_version
        FOREIGN KEY (business_id, tax_profile_version_id)
        REFERENCES public.tax_profile_versions(business_id, id) ON DELETE RESTRICT;

CREATE OR REPLACE FUNCTION public.fn_prevent_tax_audit_mutation()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
    RAISE EXCEPTION 'Tax audit records are append-only';
END;
$$;

DROP TRIGGER IF EXISTS trg_tax_audit_append_only ON public.tax_audit_logs;
CREATE TRIGGER trg_tax_audit_append_only
BEFORE UPDATE OR DELETE ON public.tax_audit_logs
FOR EACH ROW EXECUTE FUNCTION public.fn_prevent_tax_audit_mutation();

-- 8. Correct tax permissions: Owners are view-only.
DELETE FROM public.role_permissions rp
USING public.permissions p, public.roles r
WHERE rp.permission_id = p.id
  AND rp.role_id = r.id
  AND r.role_name = 'Owner'
  AND p.permission_key = 'tax.manage';

INSERT INTO public.role_permissions (role_id, permission_id, created_by)
SELECT r.id, p.id, NULL
FROM public.roles r
CROSS JOIN public.permissions p
WHERE r.role_name = 'Owner'
  AND p.permission_key = 'tax.view'
ON CONFLICT (role_id, permission_id) DO NOTHING;

COMMIT;
