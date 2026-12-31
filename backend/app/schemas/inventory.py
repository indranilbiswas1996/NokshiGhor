from datetime import date, datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field


class InventoryExpiryBatchResponse(BaseModel):
    expiry_date: date
    days_left: int
    available_quantity: Decimal
    expiry_status_id: Literal["expired", "critical", "warning", "attention", "safe"]


class InventoryWarehouseStockResponse(BaseModel):
    warehouse_id: UUID
    warehouse_name: str
    available_quantity: Decimal
    expiry_batches: list[InventoryExpiryBatchResponse] = Field(default_factory=list)


class InventoryItemResponse(BaseModel):
    product_id: UUID
    branch_id: UUID
    branch_name: str
    product_name: str
    primary_image_url: str | None = None
    is_active: bool
    sku: str | None
    barcode: str | None
    manufacturer_qr: str | None = None
    unit_name: str
    unit_symbol: str
    decimal_places: int
    available_quantity: Decimal
    min_stock_level: Decimal
    purchase_price: Decimal
    selling_price: Decimal
    tax_rate: Decimal
    estimated_purchase_value: Decimal
    input_tax_recoverable_quantity: Decimal = Decimal("0")
    input_tax_non_recoverable_quantity: Decimal = Decimal("0")
    unclassified_quantity: Decimal = Decimal("0")
    input_tax_recoverable_value: Decimal = Decimal("0")
    input_tax_non_recoverable_value: Decimal = Decimal("0")
    input_tax_recoverable_tax_amount: Decimal = Decimal("0")
    stock_status: Literal["in_stock", "low_stock", "out_of_stock"]
    warehouse_stock: list[InventoryWarehouseStockResponse] = Field(default_factory=list)


class InventorySummaryResponse(BaseModel):
    tracked_product_count: int
    inventory_row_count: int
    in_stock_count: int
    low_stock_count: int
    out_of_stock_count: int
    estimated_purchase_value: Decimal


class InventoryListResponse(BaseModel):
    items: list[InventoryItemResponse]
    summary: InventorySummaryResponse


class ProductQrLabelBranchResponse(BaseModel):
    id: UUID
    branch_name: str


class ProductQrLabelItemResponse(BaseModel):
    product_id: UUID
    branch_id: UUID
    branch_name: str
    product_name: str
    sku: str | None
    barcode: str | None
    manufacturer_qr: str | None
    stock_status: Literal["in_stock", "low_stock", "out_of_stock"]
    input_tax_recoverable_quantity: Decimal
    input_tax_non_recoverable_quantity: Decimal
    warehouse_names: list[str] = Field(default_factory=list)


class ProductQrLabelListResponse(BaseModel):
    branches: list[ProductQrLabelBranchResponse]
    items: list[ProductQrLabelItemResponse]


class ProductStockTransactionSourceResponse(BaseModel):
    transaction_id: UUID
    movement_type: str
    movement_at: datetime
    quantity: Decimal
    unit_decimal_places: int
    unit_symbol: str


class ProductStockTransactionResponse(BaseModel):
    transaction_id: UUID
    movement_type: Literal["purchase_in", "sale_out", "opening_in"]
    movement_at: datetime
    branch_id: UUID
    branch_name: str
    quantity: Decimal
    unit_decimal_places: int
    unit_symbol: str
    unit_cost: Decimal
    total_cost: Decimal
    available_quantity: Decimal | None
    input_tax_recoverable_amount: Decimal | None
    input_tax_non_recoverable_amount: Decimal | None
    sources: list[ProductStockTransactionSourceResponse]
    profit: Decimal | None


class ProductStockTransactionsResponse(BaseModel):
    transactions: list[ProductStockTransactionResponse]
