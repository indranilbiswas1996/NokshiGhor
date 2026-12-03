BEGIN;

INSERT INTO public.units (
    unit_code,
    unit_name,
    unit_symbol,
    decimal_places,
    is_active,
    business_id
)
VALUES
    ('PCS', 'Pieces', 'pcs', 0, TRUE, NULL),
    ('KG', 'Kilogram', 'kg', 3, TRUE, NULL),
    ('GM', 'Gram', 'g', 3, TRUE, NULL),
    ('MG', 'Milligram', 'mg', 3, TRUE, NULL),
    ('LTR', 'Liter', 'L', 3, TRUE, NULL),
    ('ML', 'Milliliter', 'mL', 3, TRUE, NULL),
    ('MTR', 'Meter', 'm', 3, TRUE, NULL),
    ('CM', 'Centimeter', 'cm', 2, TRUE, NULL),
    ('MM', 'Millimeter', 'mm', 2, TRUE, NULL),
    ('KM', 'Kilometer', 'km', 2, TRUE, NULL),
    ('SQFT', 'Square Feet', 'ft²', 2, TRUE, NULL),
    ('SQM', 'Square Meter', 'm²', 2, TRUE, NULL),
    ('CFT', 'Cubic Feet', 'ft³', 3, TRUE, NULL),
    ('CBM', 'Cubic Meter', 'm³', 3, TRUE, NULL),
    ('BOX', 'Box', 'box', 0, TRUE, NULL),
    ('PKT', 'Packet', 'pkt', 0, TRUE, NULL),
    ('BAG', 'Bag', 'bag', 0, TRUE, NULL),
    ('BTL', 'Bottle', 'btl', 0, TRUE, NULL),
    ('SET', 'Set', 'set', 0, TRUE, NULL),
    ('PR', 'Pair', 'pr', 0, TRUE, NULL),
    ('DOZ', 'Dozen', 'doz', 0, TRUE, NULL),
    ('ROL', 'Roll', 'roll', 0, TRUE, NULL),
    ('BDL', 'Bundle', 'bdl', 0, TRUE, NULL),
    ('CTN', 'Carton', 'ctn', 0, TRUE, NULL),
    ('STR', 'Strip', 'strip', 0, TRUE, NULL),
    ('TAB', 'Tablet', 'tab', 0, TRUE, NULL),
    ('TON', 'Metric Tonne', 't', 3, TRUE, NULL),
    ('QTL', 'Quintal', 'q', 3, TRUE, NULL),
    ('PLT', 'Plate', 'plate', 0, TRUE, NULL),
    ('YD', 'Yard', 'yd', 2, TRUE, NULL)
ON CONFLICT (LOWER(unit_code)) WHERE business_id IS NULL
DO UPDATE SET
    unit_name = EXCLUDED.unit_name,
    unit_symbol = EXCLUDED.unit_symbol,
    decimal_places = EXCLUDED.decimal_places;

COMMIT;
