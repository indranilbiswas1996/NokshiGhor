BEGIN;

INSERT INTO public.product_variant_master (variant_name, is_active)
VALUES
    ('Wire Size', TRUE),
    ('Operating Voltage', TRUE),
    ('Pole Configuration', TRUE),
    ('Plywood Thickness', TRUE),
    ('Plywood Grade', TRUE),
    ('Sheet Size', TRUE),
    ('Surface Finish', TRUE),
    ('Memory (RAM)', TRUE),
    ('Storage Capacity', TRUE),
    ('Screen Size', TRUE),
    ('Processor', TRUE),
    ('Product Color', TRUE)
ON CONFLICT (LOWER(BTRIM(variant_name)))
DO NOTHING;

INSERT INTO public.product_variant_options (variant_id, option_name, is_active)
SELECT v.id, seed.option_name, TRUE
FROM (
    VALUES
        ('Wire Size', '0.75 sq.mm'),
        ('Wire Size', '1.0 sq.mm'),
        ('Wire Size', '1.5 sq.mm'),
        ('Wire Size', '2.5 sq.mm'),
        ('Wire Size', '4 sq.mm'),
        ('Wire Size', '6 sq.mm'),
        ('Operating Voltage', '12 V'),
        ('Operating Voltage', '24 V'),
        ('Operating Voltage', '220-240 V'),
        ('Operating Voltage', '415 V'),
        ('Pole Configuration', '1 Pole'),
        ('Pole Configuration', '2 Pole'),
        ('Pole Configuration', '3 Pole'),
        ('Pole Configuration', '4 Pole'),
        ('Plywood Thickness', '4 mm'),
        ('Plywood Thickness', '6 mm'),
        ('Plywood Thickness', '9 mm'),
        ('Plywood Thickness', '12 mm'),
        ('Plywood Thickness', '16 mm'),
        ('Plywood Thickness', '18 mm'),
        ('Plywood Thickness', '25 mm'),
        ('Plywood Grade', 'MR'),
        ('Plywood Grade', 'BWR'),
        ('Plywood Grade', 'BWP / Marine'),
        ('Plywood Grade', 'Structural'),
        ('Sheet Size', '8 x 4 ft'),
        ('Sheet Size', '7 x 4 ft'),
        ('Sheet Size', '6 x 4 ft'),
        ('Surface Finish', 'Plain'),
        ('Surface Finish', 'Pre-laminated'),
        ('Surface Finish', 'Decorative laminate'),
        ('Surface Finish', 'Veneer'),
        ('Memory (RAM)', '4 GB'),
        ('Memory (RAM)', '8 GB'),
        ('Memory (RAM)', '16 GB'),
        ('Memory (RAM)', '32 GB'),
        ('Storage Capacity', '128 GB'),
        ('Storage Capacity', '256 GB'),
        ('Storage Capacity', '512 GB'),
        ('Storage Capacity', '1 TB'),
        ('Storage Capacity', '2 TB'),
        ('Screen Size', '14 inch'),
        ('Screen Size', '15.6 inch'),
        ('Screen Size', '21.5 inch'),
        ('Screen Size', '24 inch'),
        ('Processor', 'Intel Core i3'),
        ('Processor', 'Intel Core i5'),
        ('Processor', 'Intel Core i7'),
        ('Processor', 'AMD Ryzen 3'),
        ('Processor', 'AMD Ryzen 5'),
        ('Processor', 'AMD Ryzen 7'),
        ('Product Color', 'Black'),
        ('Product Color', 'White'),
        ('Product Color', 'Silver'),
        ('Product Color', 'Grey'),
        ('Product Color', 'Red'),
        ('Product Color', 'Blue')
) AS seed(variant_name, option_name)
JOIN public.product_variant_master AS v
  ON LOWER(BTRIM(v.variant_name)) = LOWER(BTRIM(seed.variant_name))
ON CONFLICT (variant_id, LOWER(BTRIM(option_name)))
DO NOTHING;

INSERT INTO public.business_variant_assignments (
    business_id, variant_id
)
SELECT b.id, v.id
FROM public.businesses AS b
JOIN public.product_variant_master AS v
  ON CASE LOWER(BTRIM(b.business_type))
       WHEN 'electrical' THEN LOWER(BTRIM(v.variant_name)) IN (
           'wire size', 'operating voltage', 'pole configuration', 'product color'
       )
       WHEN 'interior' THEN LOWER(BTRIM(v.variant_name)) IN (
           'plywood thickness', 'plywood grade', 'sheet size', 'surface finish'
       )
       WHEN 'computer' THEN LOWER(BTRIM(v.variant_name)) IN (
           'memory (ram)', 'storage capacity', 'screen size', 'processor', 'product color'
       )
       ELSE FALSE
     END
WHERE b.deleted_at IS NULL
  AND b.status = 'active'
  AND v.is_active
ON CONFLICT (business_id, variant_id) DO NOTHING;

COMMIT;
