BEGIN;

INSERT INTO public.permissions (permission_key, description)
VALUES (
    'tax.assignment.view',
    'View profile version assignments for the active business'
)
ON CONFLICT (permission_key) DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id, created_by)
SELECT r.id, p.id, NULL
FROM public.roles r
CROSS JOIN public.permissions p
WHERE (
    r.business_id IS NOT NULL
    OR EXISTS (
        SELECT 1
        FROM public.business_role_access bra
        WHERE bra.role_id = r.id
    )
)
  AND p.permission_key = 'tax.assignment.view'
ON CONFLICT (role_id, permission_id) DO NOTHING;

COMMIT;
