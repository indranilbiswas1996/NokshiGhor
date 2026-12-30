from datetime import date, datetime
from decimal import Decimal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class PurchaseItemInput(BaseModel):
    product_id: UUID
    expiry_date: date | None = None
    quantity: Decimal = Field(gt=0, max_digits=14, decimal_places=3)
    unit_cost: Decimal = Field(ge=0, max_digits=14, decimal_places=2)
    discount_amount: Decimal = Field(
        default=Decimal("0"), ge=0, max_digits=14, decimal_places=2
    )
    tax_rate: Decimal | None = Field(
        default=None, ge=0, le=100, max_digits=7, decimal_places=4
    )


class PurchaseDraftRequest(BaseModel):
    branch_id: UUID | None = None
    supplier_id: UUID
    warehouse_id: UUID
    supplier_invoice_number: str | None = Field(default=None, max_length=100)
    purchase_date: date
    due_date: date | None = None
    transport_charge: Decimal = Field(
        default=Decimal("0"), ge=0, max_digits=14, decimal_places=2
    )
    other_charges: Decimal = Field(
        default=Decimal("0"), ge=0, max_digits=14, decimal_places=2
    )
    notes: str | None = Field(default=None, max_length=2000)
    items: list[PurchaseItemInput] = Field(min_length=1, max_length=200)


class PurchaseSupplierCreateRequest(BaseModel):
    supplier_name: str = Field(min_length=1, max_length=200)
    phone: str | None = Field(default=None, max_length=20)
    gstin: str | None = Field(default=None, max_length=20)
    payment_terms_days: int = Field(default=0, ge=0, le=2147483647)


class PurchaseSupplierUpdateRequest(PurchaseSupplierCreateRequest):
    pass


class PurchaseSupplierResponse(BaseModel):
    id: UUID
    supplier_name: str
    phone: str | None = None
    gstin: str | None = None
    payment_terms_days: int = 0


class PurchaseWarehouseReference(BaseModel):
    id: UUID
    warehouse_name: str
    warehouse_code: str | None = None
    branch_id: UUID
    branch_name: str


class PurchaseProductReference(BaseModel):
    id: UUID
    product_name: str
    sku: str | None = None
    unit_id: UUID
    unit_name: str
    unit_symbol: str
    decimal_places: int
    purchase_price: Decimal
    tax_rate: Decimal


class PurchaseReferenceResponse(BaseModel):
    suppliers: list[PurchaseSupplierResponse]
    warehouses: list[PurchaseWarehouseReference]
    products: list[PurchaseProductReference]


class PurchaseItemResponse(BaseModel):
    id: UUID
    product_id: UUID
    product_name: str
    sku: str | None = None
    expiry_date: date | None = None
    quantity: Decimal
    unit_id: UUID
    unit_cost: Decimal
    discount_amount: Decimal
    tax_rate: Decimal
    tax_amount: Decimal
    line_total: Decimal


class PurchaseListItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    purchase_number: str
    supplier_id: UUID
    supplier_name: str
    supplier_invoice_number: str | None = None
    purchase_date: date
    due_date: date | None = None
    purchase_status: str
    payment_status: str
    input_tax_recoverable_snapshot: bool | None = None
    warehouse_id: UUID
    warehouse_name: str
    branch_id: UUID
    branch_name: str
    subtotal: Decimal
    discount_amount: Decimal
    tax_amount: Decimal
    transport_charge: Decimal
    other_charges: Decimal
    total_amount: Decimal
    notes: str | None = None
    created_at: datetime
    items: list[PurchaseItemResponse]


class PurchaseListResponse(BaseModel):
    purchases: list[PurchaseListItem]


class PurchaseDraftResponse(BaseModel):
    message: str
    purchase_id: UUID
    purchase_status: str
