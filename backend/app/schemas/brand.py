from uuid import UUID

from pydantic import BaseModel, Field


class BrandResponse(BaseModel):
    id: UUID
    business_id: UUID
    brand_name: str
    is_active: bool


class BrandListResponse(BaseModel):
    brands: list[BrandResponse]


class BrandCreateRequest(BaseModel):
    brand_name: str = Field(min_length=1, max_length=100)


class BrandUpdateRequest(BaseModel):
    brand_name: str = Field(min_length=1, max_length=100)


class BrandStatusRequest(BaseModel):
    is_active: bool
