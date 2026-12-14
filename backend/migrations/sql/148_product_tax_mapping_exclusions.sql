BEGIN;

CREATE TABLE public.tax_mapping_product_exclusions (
    business_id UUID NOT NULL,
    product_id UUID NOT NULL,
    rule_set_id UUID NOT NULL,
    excluded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    excluded_by UUID NOT NULL,
    PRIMARY KEY (business_id, product_id, rule_set_id),
    CONSTRAINT fk_tax_mapping_product_exclusion_product
        FOREIGN KEY (business_id, product_id)
        REFERENCES public.products(business_id, id)
        ON DELETE CASCADE,
    CONSTRAINT fk_tax_mapping_product_exclusion_rule_set
        FOREIGN KEY (business_id, rule_set_id)
        REFERENCES public.tax_mapping_rule_sets(business_id, id)
        ON DELETE CASCADE
);

GRANT SELECT, INSERT ON public.tax_mapping_product_exclusions TO nokshighor_tax_writer;

CREATE OR REPLACE FUNCTION public.fn_exclude_product_from_tax_mapping_rule_set(
    p_user_id UUID,
    p_business_id UUID,
    p_rule_set_id UUID,
    p_product_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_product_category_id UUID;
    v_parent_category_id UUID;
    v_hsn_sac_code VARCHAR(20);
    v_inserted_count INTEGER;
BEGIN
    PERFORM public.fn_tax_assert_manage(p_user_id, p_business_id);

    SELECT product.category_id, category.parent_id, product.hsn_sac_code
    INTO v_product_category_id, v_parent_category_id, v_hsn_sac_code
    FROM public.products product
    LEFT JOIN public.categories category
      ON category.business_id = product.business_id
     AND category.id = product.category_id
    WHERE product.business_id = p_business_id
      AND product.id = p_product_id
      AND product.deleted_at IS NULL;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Product not found';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.tax_mapping_rules rule
        JOIN public.tax_mapping_rule_sets rule_set
          ON rule_set.business_id = rule.business_id
         AND rule_set.id = rule.rule_set_id
        JOIN public.tax_profile_versions version
          ON version.business_id = rule.source_business_id
         AND version.id = rule.tax_profile_version_id
         AND version.version_status IN ('active', 'scheduled')
         AND (version.effective_from IS NULL OR version.effective_from <= now())
         AND (version.effective_to IS NULL OR version.effective_to > now())
        JOIN public.business_tax_profile_version_assignments assignment
          ON assignment.business_id = p_business_id
         AND assignment.source_business_id = rule.source_business_id
         AND assignment.tax_profile_version_id = rule.tax_profile_version_id
         AND assignment.is_active
        LEFT JOIN public.tax_schedules schedule
          ON schedule.business_id = rule_set.business_id
         AND schedule.rule_set_id = rule_set.id
         AND schedule.schedule_type = 'mapping_activation'
         AND schedule.schedule_status IN ('pending', 'activated')
        WHERE rule.business_id = p_business_id
          AND rule.rule_set_id = p_rule_set_id
          AND rule.is_active
          AND rule_set.rule_set_status IN ('active', 'scheduled')
          AND (rule_set.effective_from IS NULL OR rule_set.effective_from <= now())
          AND (rule_set.effective_to IS NULL OR rule_set.effective_to > now())
          AND (
              rule_set.rule_set_status = 'active'
              OR (schedule.effective_at IS NOT NULL AND schedule.effective_at <= now())
          )
          AND (
              (rule.match_scope = 'product' AND rule.product_id = p_product_id)
              OR (
                  rule.match_scope = 'hsn_sac'
                  AND UPPER(rule.hsn_sac_code) = UPPER(COALESCE(v_hsn_sac_code, ''))
              )
              OR (
                  rule.match_scope = 'subcategory'
                  AND rule.category_id = v_product_category_id
                  AND v_parent_category_id IS NOT NULL
              )
              OR (
                  rule.match_scope = 'category'
                  AND rule.category_id = COALESCE(v_parent_category_id, v_product_category_id)
              )
              OR rule.match_scope = 'business_default'
          )
    ) THEN
        RAISE EXCEPTION 'No effective automatic mapping applies to this product in the selected rule set';
    END IF;

    INSERT INTO public.tax_mapping_product_exclusions (
        business_id,
        product_id,
        rule_set_id,
        excluded_by
    )
    VALUES (p_business_id, p_product_id, p_rule_set_id, p_user_id)
    ON CONFLICT (business_id, product_id, rule_set_id) DO NOTHING;

    GET DIAGNOSTICS v_inserted_count = ROW_COUNT;

    IF v_inserted_count > 0 THEN
        INSERT INTO public.tax_audit_logs (
            business_id,
            entity_type,
            entity_id,
            action,
            new_values,
            changed_by,
            actor_user_id
        )
        VALUES (
            p_business_id,
            'tax_mapping_product_exclusion',
            p_product_id,
            'created',
            jsonb_build_object(
                'product_id', p_product_id,
                'rule_set_id', p_rule_set_id
            ),
            p_user_id,
            p_user_id
        );
    END IF;

    RETURN v_inserted_count > 0;
END;
$function$;

DO $migration$
DECLARE
    v_definition TEXT;
    v_updated TEXT;
    v_anchor TEXT;
BEGIN
    v_definition := pg_catalog.pg_get_functiondef(
        'public.fn_list_product_tax_assignments(uuid,uuid)'::REGPROCEDURE
    );
    v_definition := replace(v_definition, E'\r\n', E'\n');
    v_updated := v_definition;

    v_anchor := '                ''effective_rule_set_code'', mapping.rule_set_code,';
    v_updated := replace(
        v_updated,
        v_anchor,
        v_anchor || E'\n' ||
        '                ''effective_rule_set_id'', mapping.rule_set_id,'
    );
    v_anchor := '            rule.id AS mapping_rule_id,';
    v_updated := replace(
        v_updated,
        v_anchor,
        v_anchor || E'\n' ||
        '            rule_set.id AS rule_set_id,'
    );
    v_anchor :=
        '        WHERE rule.business_id = product.business_id' || E'\n' ||
        '          AND rule.is_active' || E'\n' ||
        '          AND rule_set.rule_set_status IN (''active'', ''scheduled'')';
    v_updated := replace(
        v_updated,
        v_anchor,
        '        WHERE rule.business_id = product.business_id' || E'\n' ||
        '          AND rule.is_active' || E'\n' ||
        '          AND NOT EXISTS (' || E'\n' ||
        '              SELECT 1 FROM public.tax_mapping_product_exclusions exclusion' || E'\n' ||
        '              WHERE exclusion.business_id = product.business_id' || E'\n' ||
        '                AND exclusion.product_id = product.id' || E'\n' ||
        '                AND exclusion.rule_set_id = rule_set.id' || E'\n' ||
        '          )' || E'\n' ||
        '          AND rule_set.rule_set_status IN (''active'', ''scheduled'')'
    );

    IF v_updated = v_definition
       OR strpos(v_updated, '''effective_rule_set_id'', mapping.rule_set_id') = 0
       OR strpos(v_updated, 'tax_mapping_product_exclusions exclusion') = 0
    THEN
        RAISE EXCEPTION 'Could not add per-product exclusions to product tax assignments';
    END IF;
    EXECUTE v_updated;

    v_definition := pg_catalog.pg_get_functiondef(
        'public.fn_preview_product_tax_mapping_at(uuid,uuid,uuid,character varying,uuid,timestamp with time zone)'::REGPROCEDURE
    );
    v_definition := replace(v_definition, E'\r\n', E'\n');
    v_updated := replace(
        v_definition,
        '      AND rule.is_active',
        '      AND rule.is_active' || E'\n' ||
        '      AND (' || E'\n' ||
        '          p_product_id IS NULL' || E'\n' ||
        '          OR NOT EXISTS (' || E'\n' ||
        '              SELECT 1 FROM public.tax_mapping_product_exclusions exclusion' || E'\n' ||
        '              WHERE exclusion.business_id = p_business_id' || E'\n' ||
        '                AND exclusion.product_id = p_product_id' || E'\n' ||
        '                AND exclusion.rule_set_id = rule_set.id' || E'\n' ||
        '          )' || E'\n' ||
        '      )'
    );
    IF v_updated = v_definition
       OR strpos(v_updated, 'exclusion.product_id = p_product_id') = 0
    THEN
        RAISE EXCEPTION 'Could not add per-product exclusions to tax mapping preview';
    END IF;
    EXECUTE v_updated;

    v_definition := pg_catalog.pg_get_functiondef(
        'public.fn_apply_sale_tax_snapshots(uuid,uuid,uuid)'::REGPROCEDURE
    );
    v_definition := replace(v_definition, E'\r\n', E'\n');
    v_updated := replace(
        v_definition,
        '              AND r.is_active = TRUE',
        '              AND r.is_active = TRUE' || E'\n' ||
        '              AND NOT EXISTS (' || E'\n' ||
        '                  SELECT 1 FROM public.tax_mapping_product_exclusions exclusion' || E'\n' ||
        '                  WHERE exclusion.business_id = p_business_id' || E'\n' ||
        '                    AND exclusion.product_id = v_item.product_id' || E'\n' ||
        '                    AND exclusion.rule_set_id = rs.id' || E'\n' ||
        '              )'
    );
    IF v_updated = v_definition
       OR strpos(v_updated, 'exclusion.product_id = v_item.product_id') = 0
    THEN
        RAISE EXCEPTION 'Could not add per-product exclusions to sale tax resolution';
    END IF;
    EXECUTE v_updated;
END;
$migration$;

ALTER FUNCTION public.fn_exclude_product_from_tax_mapping_rule_set(UUID, UUID, UUID, UUID)
    OWNER TO nokshighor_tax_writer;

REVOKE ALL ON FUNCTION public.fn_exclude_product_from_tax_mapping_rule_set(UUID, UUID, UUID, UUID)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_exclude_product_from_tax_mapping_rule_set(UUID, UUID, UUID, UUID)
    TO nokshighor_app;

COMMIT;
