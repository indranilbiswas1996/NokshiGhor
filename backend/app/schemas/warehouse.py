from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class WarehouseResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    business_id: UUID
    branch_id: UUID
    branch_name: str
    warehouse_name: str
    warehouse_code: str | None = None
    address: str | None = None
    phone: str | None = None
    is_default: bool
    is_active: bool
    created_at: datetime
    updated_at: datetime | None = None


class WarehouseListResponse(BaseModel):
    warehouses: list[WarehouseResponse]


class WarehouseMutationResponse(BaseModel):
    warehouse: WarehouseResponse


class WarehouseCreateRequest(BaseModel):
    branch_id: UUID
    warehouse_name: str = Field(min_length=1, max_length=150)
    warehouse_code: str | None = Field(default=None, max_length=50)
    address: str | None = None
    phone: str | None = Field(default=None, max_length=20)


class WarehouseUpdateRequest(WarehouseCreateRequest):
    pass


class WarehouseStatusUpdateRequest(BaseModel):
    is_active: bool
