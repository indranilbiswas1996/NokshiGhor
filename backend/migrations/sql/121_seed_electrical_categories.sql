BEGIN;

INSERT INTO public.product_category_master (category_code, category_name)
VALUES
    ('ELE001', 'Electrical Wires & Cables'),
    ('ELE002', 'Switches & Sockets'),
    ('ELE003', 'Lighting Products'),
    ('ELE004', 'Fans & Ventilation'),
    ('ELE005', 'Electrical Protection'),
    ('ELE006', 'Distribution Equipment'),
    ('ELE007', 'Electrical Accessories'),
    ('ELE008', 'Motors & Pumps'),
    ('ELE009', 'Power Backup'),
    ('ELE010', 'Electrical Tools'),
    ('ELE011', 'Industrial Electrical'),
    ('ELE012', 'Earthing & Lightning Protection'),
    ('ELE013', 'Solar Electrical Products')
ON CONFLICT (LOWER(BTRIM(category_code)))
DO UPDATE SET category_name = EXCLUDED.category_name;

INSERT INTO public.product_subcategory_master (
    category_id, subcategory_code, subcategory_name
)
SELECT c.id, seed.subcategory_code, seed.subcategory_name
FROM (
    VALUES
        ('ELE001', 'ELE00101', 'House Wiring'),
        ('ELE001', 'ELE00102', 'Power Cables'),
        ('ELE001', 'ELE00103', 'Flexible Wires'),
        ('ELE001', 'ELE00104', 'Industrial Cables'),
        ('ELE002', 'ELE00201', 'Normal Switches'),
        ('ELE002', 'ELE00202', 'Modular Switches'),
        ('ELE002', 'ELE00203', 'One Way Switches'),
        ('ELE002', 'ELE00204', 'Two Way Switches'),
        ('ELE002', 'ELE00205', 'Bell Push Switches'),
        ('ELE002', 'ELE00206', 'Intermediate Switches'),
        ('ELE002', 'ELE00207', 'Dimmer Switches'),
        ('ELE002', 'ELE00208', 'Fan Regulators'),
        ('ELE002', 'ELE00209', 'Indicator Switches'),
        ('ELE002', 'ELE00210', 'DP Switches'),
        ('ELE002', 'ELE00211', 'Multi Plug Switches'),
        ('ELE003', 'ELE00301', 'LED Bulbs'),
        ('ELE003', 'ELE00302', 'LED Tube Lights'),
        ('ELE003', 'ELE00303', 'Panel Lights'),
        ('ELE003', 'ELE00304', 'Decorative Lights'),
        ('ELE003', 'ELE00305', 'Street Lights'),
        ('ELE004', 'ELE00401', 'Ceiling Fans'),
        ('ELE004', 'ELE00402', 'Exhaust Fans'),
        ('ELE004', 'ELE00403', 'Table Fans'),
        ('ELE004', 'ELE00404', 'Wall Fans'),
        ('ELE005', 'ELE00501', 'MCB'),
        ('ELE005', 'ELE00502', 'RCCB'),
        ('ELE005', 'ELE00503', 'ELCB'),
        ('ELE005', 'ELE00504', 'Fuse'),
        ('ELE005', 'ELE00505', 'Surge Protectors'),
        ('ELE006', 'ELE00601', 'Distribution Boards'),
        ('ELE006', 'ELE00602', 'Changeover Switches'),
        ('ELE006', 'ELE00603', 'Busbars'),
        ('ELE006', 'ELE00604', 'Electrical Panels'),
        ('ELE007', 'ELE00701', 'Cable Ties'),
        ('ELE007', 'ELE00702', 'Cable Clips'),
        ('ELE007', 'ELE00703', 'Junction Boxes'),
        ('ELE007', 'ELE00704', 'Conduit Pipes'),
        ('ELE007', 'ELE00705', 'PVC Accessories'),
        ('ELE008', 'ELE00801', 'Single Phase Motors'),
        ('ELE008', 'ELE00802', 'Three Phase Motors'),
        ('ELE008', 'ELE00803', 'Water Pumps'),
        ('ELE008', 'ELE00804', 'Submersible Pumps'),
        ('ELE009', 'ELE00901', 'Inverters'),
        ('ELE009', 'ELE00902', 'UPS'),
        ('ELE009', 'ELE00903', 'Batteries'),
        ('ELE009', 'ELE00904', 'Battery Chargers'),
        ('ELE010', 'ELE01001', 'Testers'),
        ('ELE010', 'ELE01002', 'Multimeters'),
        ('ELE010', 'ELE01003', 'Pliers'),
        ('ELE010', 'ELE01004', 'Wire Strippers'),
        ('ELE010', 'ELE01005', 'Crimping Tools'),
        ('ELE011', 'ELE01101', 'Contactors'),
        ('ELE011', 'ELE01102', 'Relays'),
        ('ELE011', 'ELE01103', 'Industrial Switches'),
        ('ELE011', 'ELE01104', 'Control Panels'),
        ('ELE011', 'ELE01105', 'Timers'),
        ('ELE012', 'ELE01201', 'Earthing Rods'),
        ('ELE012', 'ELE01202', 'Earthing Wires'),
        ('ELE012', 'ELE01203', 'Lightning Arresters'),
        ('ELE013', 'ELE01301', 'Solar Panels'),
        ('ELE013', 'ELE01302', 'Solar Inverters'),
        ('ELE013', 'ELE01303', 'Solar Batteries'),
        ('ELE013', 'ELE01304', 'Solar Cables')
) AS seed(category_code, subcategory_code, subcategory_name)
JOIN public.product_category_master AS c
  ON c.category_code = seed.category_code
ON CONFLICT (LOWER(BTRIM(subcategory_code)))
DO UPDATE SET
    category_id = EXCLUDED.category_id,
    subcategory_name = EXCLUDED.subcategory_name;

COMMIT;
