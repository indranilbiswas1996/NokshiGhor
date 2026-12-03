from uuid import UUID

from pydantic import BaseModel, Field


class ProductUnitResponse(BaseModel):
    id: UUID
    unit_code: str
    unit_name: str
    unit_symbol: str
    decimal_places: int
    is_active: bool


class ProductUnitListResponse(BaseModel):
    units: list[ProductUnitResponse]


class ProductUnitCreateRequest(BaseModel):
    unit_code: str = Field(min_length=1, max_length=30)
    unit_name: str = Field(min_length=1, max_length=80)
    unit_symbol: str = Field(min_length=1, max_length=20)
    decimal_places: int = Field(default=2, ge=0, le=6)


class ProductUnitUpdateRequest(BaseModel):
    unit_name: str = Field(min_length=1, max_length=80)
    unit_symbol: str = Field(min_length=1, max_length=20)
    decimal_places: int = Field(ge=0, le=6)


class ProductUnitStatusRequest(BaseModel):
    is_active: bool
