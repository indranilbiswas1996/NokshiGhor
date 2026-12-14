from datetime import datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel


class InventoryItemResponse(BaseModel):
    product_id: UUID
    branch_id: UUID
    branch_name: str
    product_name: str
    is_active: bool
    sku: str | None
    barcode: str | None
    unit_name: str
    unit_symbol: str
    decimal_places: int
    available_quantity: Decimal
    min_stock_level: Decimal
    purchase_price: Decimal
    estimated_purchase_value: Decimal
    stock_status: Literal["in_stock", "low_stock", "out_of_stock"]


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


class ProductStockTransactionSourceResponse(BaseModel):
    transaction_id: UUID
    movement_type: str
    movement_at: datetime
    quantity: Decimal
    unit_decimal_places: int
    unit_symbol: str


class ProductStockTransactionResponse(BaseModel):
    transaction_id: UUID
    movement_type: Literal["purchase_in", "sale_out"]
    movement_at: datetime
    branch_id: UUID
    branch_name: str
    quantity: Decimal
    unit_decimal_places: int
    unit_symbol: str
    unit_cost: Decimal
    total_cost: Decimal
    available_quantity: Decimal | None
    sources: list[ProductStockTransactionSourceResponse]
    profit: Decimal | None


class ProductStockTransactionsResponse(BaseModel):
    transactions: list[ProductStockTransactionResponse]
