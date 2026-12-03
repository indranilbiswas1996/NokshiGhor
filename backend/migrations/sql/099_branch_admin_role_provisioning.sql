BEGIN;

GRANT SELECT (id, permission_key)
ON public.permissions TO nokshighor_super_admin_manager;
GRANT CREATE ON SCHEMA public TO nokshighor_super_admin_manager;

CREATE OR REPLACE FUNCTION public.fn_provision_branch_admin_role()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_role_id UUID;
    v_assignment_permission_id UUID;
BEGIN
    IF NEW.status <> 'active' OR NEW.deleted_at IS NOT NULL THEN
        RETURN NEW;
    END IF;

    SELECT r.id
    INTO v_role_id
    FROM public.roles r
    WHERE r.business_id = NEW.id
      AND LOWER(BTRIM(r.role_name)) = 'branch admin'
      AND r.is_system = FALSE
    LIMIT 1;

    IF v_role_id IS NULL THEN
        INSERT INTO public.roles (
            business_id,
            role_name,
            description,
            is_system
        )
        VALUES (
            NEW.id,
            'Branch Admin',
            'Manages assigned branch operations and branch-level activities.',
            FALSE
        )
        RETURNING id INTO v_role_id;
    END IF;

    INSERT INTO public.business_role_access (
        business_id,
        role_id,
        role_owner_business_id
    )
    VALUES (NEW.id, v_role_id, NEW.id)
    ON CONFLICT (business_id, role_id) DO NOTHING;

    SELECT p.id
    INTO v_assignment_permission_id
    FROM public.permissions p
    WHERE p.permission_key = 'tax.assignment.view'
    LIMIT 1;

    IF v_assignment_permission_id IS NOT NULL THEN
        INSERT INTO public.role_permissions (role_id, permission_id, created_by)
        VALUES (v_role_id, v_assignment_permission_id, NULL)
        ON CONFLICT (role_id, permission_id) DO NOTHING;
    END IF;

    RETURN NEW;
END;
$function$;

ALTER FUNCTION public.fn_provision_branch_admin_role()
OWNER TO nokshighor_super_admin_manager;
REVOKE ALL ON FUNCTION public.fn_provision_branch_admin_role() FROM PUBLIC;

DROP TRIGGER IF EXISTS trg_business_provision_branch_admin_role
ON public.businesses;

CREATE TRIGGER trg_business_provision_branch_admin_role
AFTER INSERT OR UPDATE OF status, deleted_at
ON public.businesses
FOR EACH ROW
EXECUTE FUNCTION public.fn_provision_branch_admin_role();

INSERT INTO public.roles (
    business_id,
    role_name,
    description,
    is_system
)
SELECT
    b.id,
    'Branch Admin',
    'Manages assigned branch operations and branch-level activities.',
    FALSE
FROM public.businesses b
WHERE b.status = 'active'
  AND b.deleted_at IS NULL
  AND NOT EXISTS (
      SELECT 1
      FROM public.roles r
      WHERE r.business_id = b.id
        AND LOWER(BTRIM(r.role_name)) = 'branch admin'
        AND r.is_system = FALSE
  );

INSERT INTO public.business_role_access (
    business_id,
    role_id,
    role_owner_business_id
)
SELECT b.id, r.id, b.id
FROM public.businesses b
JOIN public.roles r
  ON r.business_id = b.id
 AND LOWER(BTRIM(r.role_name)) = 'branch admin'
 AND r.is_system = FALSE
WHERE b.status = 'active'
  AND b.deleted_at IS NULL
ON CONFLICT (business_id, role_id) DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id, created_by)
SELECT r.id, p.id, NULL
FROM public.roles r
CROSS JOIN public.permissions p
WHERE r.business_id IS NOT NULL
  AND LOWER(BTRIM(r.role_name)) = 'branch admin'
  AND r.is_system = FALSE
  AND p.permission_key = 'tax.assignment.view'
ON CONFLICT (role_id, permission_id) DO NOTHING;

REVOKE CREATE ON SCHEMA public FROM nokshighor_super_admin_manager;

COMMIT;
