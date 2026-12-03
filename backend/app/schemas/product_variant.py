from uuid import UUID

from pydantic import BaseModel, Field


class ProductVariantOptionResponse(BaseModel):
    id: UUID
    variant_id: UUID
    option_name: str
    is_active: bool


class ProductVariantResponse(BaseModel):
    id: UUID
    variant_name: str
    is_active: bool
    options: list[ProductVariantOptionResponse]


class ProductVariantListResponse(BaseModel):
    variants: list[ProductVariantResponse]


class ProductVariantAssignmentResponse(BaseModel):
    variant_id: UUID
    variant_name: str
    variant_is_active: bool
    is_assigned: bool


class ProductVariantAssignmentListResponse(BaseModel):
    variants: list[ProductVariantAssignmentResponse]


class ProductVariantCreateRequest(BaseModel):
    variant_name: str = Field(min_length=1, max_length=120)


class ProductVariantUpdateRequest(BaseModel):
    variant_name: str = Field(min_length=1, max_length=120)


class ProductVariantStatusRequest(BaseModel):
    is_active: bool


class ProductVariantOptionCreateRequest(BaseModel):
    option_name: str = Field(min_length=1, max_length=120)


class ProductVariantOptionUpdateRequest(BaseModel):
    option_name: str = Field(min_length=1, max_length=120)


class ProductVariantOptionStatusRequest(BaseModel):
    is_active: bool


class ProductVariantAssignmentRequest(BaseModel):
    is_assigned: bool
