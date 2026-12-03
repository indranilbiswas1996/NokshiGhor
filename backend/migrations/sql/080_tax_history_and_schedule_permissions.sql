BEGIN;

GRANT SELECT, INSERT, UPDATE ON public.tax_schedules TO nokshighor_tax_writer;
GRANT SELECT, INSERT ON public.tax_activation_logs TO nokshighor_tax_writer;
GRANT SELECT, INSERT ON public.tax_mapping_history TO nokshighor_tax_writer;
GRANT SELECT, INSERT, UPDATE ON public.product_tax_assignments TO nokshighor_tax_writer;
GRANT SELECT, INSERT ON public.product_tax_assignment_history TO nokshighor_tax_writer;
GRANT SELECT, INSERT ON public.tax_audit_logs TO nokshighor_tax_writer;
GRANT SELECT, INSERT, UPDATE ON public.tax_mapping_rule_sets TO nokshighor_tax_writer;
GRANT SELECT, INSERT, UPDATE ON public.tax_mapping_rules TO nokshighor_tax_writer;

COMMIT;
