from decimal import Decimal
from uuid import UUID

from pydantic import BaseModel, Field


class ProductResponse(BaseModel):
    id: UUID
    business_id: UUID
    product_name: str
    product_type: str
    sku: str
    barcode: str | None
    manufacturer_qr: str | None
    brand: str | None
    model: str | None
    description: str | None
    hsn_sac_code: str | None
    catalog_category_id: UUID | None
    catalog_subcategory_id: UUID | None
    purchase_price: Decimal
    selling_price: Decimal
    tax_rate: Decimal
    track_inventory: bool
    min_stock_level: Decimal
    unit_id: UUID
    unit_name: str
    unit_symbol: str
    decimal_places: int
    is_active: bool
    primary_image_url: str | None = None


class ProductListResponse(BaseModel):
    products: list[ProductResponse]


class ProductRequest(BaseModel):
    product_name: str = Field(min_length=1, max_length=200)
    product_type: str = Field(default="goods", pattern="^(goods|service)$")
    sku: str | None = Field(default=None, max_length=80)
    barcode: str | None = Field(default=None, max_length=100)
    manufacturer_qr: str | None = Field(default=None, max_length=2048)
    brand: str | None = Field(default=None, max_length=100)
    model: str | None = Field(default=None, max_length=100)
    description: str | None = None
    hsn_sac_code: str | None = Field(default=None, max_length=20)
    catalog_category_id: UUID | None = None
    catalog_subcategory_id: UUID | None = None
    purchase_price: Decimal = Field(default=Decimal("0"), ge=0, max_digits=14, decimal_places=2)
    selling_price: Decimal = Field(default=Decimal("0"), ge=0, max_digits=14, decimal_places=2)
    tax_rate: Decimal = Field(default=Decimal("0"), ge=0, le=100, max_digits=7, decimal_places=4)
    track_inventory: bool = True
    min_stock_level: Decimal = Field(default=Decimal("0"), ge=0, max_digits=14, decimal_places=3)
    unit_id: UUID


class ProductStatusRequest(BaseModel):
    is_active: bool


class ProductImageResponse(BaseModel):
    id: UUID
    business_id: UUID
    product_id: UUID
    image_url: str
    alt_text: str | None
    sort_order: int
    is_primary: bool


class ProductImageListResponse(BaseModel):
    images: list[ProductImageResponse]


class ProductImageCreateRequest(BaseModel):
    image_url: str = Field(min_length=1, max_length=1_400_000)
    alt_text: str | None = Field(default=None, max_length=200)
