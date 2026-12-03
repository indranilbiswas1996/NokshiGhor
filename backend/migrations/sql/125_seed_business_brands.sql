BEGIN;

INSERT INTO public.business_brands (
    business_id,
    brand_name,
    is_active
)
SELECT b.id, seed.brand_name, TRUE
FROM public.businesses AS b
JOIN (
    VALUES
        ('electrical', 'Havells'),
        ('electrical', 'Polycab'),
        ('electrical', 'Finolex'),
        ('electrical', 'RR Kabel'),
        ('electrical', 'KEI'),
        ('electrical', 'Anchor by Panasonic'),
        ('electrical', 'Schneider Electric'),
        ('electrical', 'Legrand'),
        ('electrical', 'Crompton'),
        ('electrical', 'Philips'),
        ('electrical', 'GM Modular'),
        ('interior', 'CenturyPly'),
        ('interior', 'Greenply'),
        ('interior', 'Kitply'),
        ('interior', 'Merino'),
        ('interior', 'Duroply'),
        ('interior', 'Archidply'),
        ('interior', 'Sainik'),
        ('interior', 'Royale Touche'),
        ('interior', 'Action Tesa'),
        ('computer', 'Dell'),
        ('computer', 'HP'),
        ('computer', 'Lenovo'),
        ('computer', 'Acer'),
        ('computer', 'ASUS'),
        ('computer', 'Apple'),
        ('computer', 'MSI'),
        ('computer', 'Samsung'),
        ('computer', 'Logitech'),
        ('computer', 'Canon'),
        ('computer', 'Epson')
) AS seed(business_type, brand_name)
  ON LOWER(BTRIM(seed.business_type)) = LOWER(BTRIM(b.business_type))
WHERE b.deleted_at IS NULL
  AND b.status = 'active'
ON CONFLICT (business_id, LOWER(BTRIM(brand_name)))
DO NOTHING;

COMMIT;
