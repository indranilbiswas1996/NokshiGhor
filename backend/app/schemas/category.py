from uuid import UUID

from pydantic import BaseModel, Field


class SubcategoryResponse(BaseModel):
    id: UUID
    category_id: UUID
    subcategory_code: str
    subcategory_name: str
    is_active: bool


class CategoryResponse(BaseModel):
    id: UUID
    category_code: str
    category_name: str
    is_active: bool
    subcategories: list[SubcategoryResponse]


class CategoryListResponse(BaseModel):
    categories: list[CategoryResponse]


class CategoryAssignmentResponse(BaseModel):
    category_id: UUID
    category_code: str
    category_name: str
    category_is_active: bool
    is_assigned: bool


class CategoryAssignmentListResponse(BaseModel):
    categories: list[CategoryAssignmentResponse]


class CategoryCreateRequest(BaseModel):
    category_code: str = Field(min_length=1, max_length=40)
    category_name: str = Field(min_length=1, max_length=120)


class CategoryUpdateRequest(BaseModel):
    category_code: str = Field(min_length=1, max_length=40)
    category_name: str = Field(min_length=1, max_length=120)


class CategoryStatusRequest(BaseModel):
    is_active: bool


class SubcategoryCreateRequest(BaseModel):
    subcategory_code: str = Field(min_length=1, max_length=40)
    subcategory_name: str = Field(min_length=1, max_length=120)


class SubcategoryUpdateRequest(BaseModel):
    subcategory_code: str = Field(min_length=1, max_length=40)
    subcategory_name: str = Field(min_length=1, max_length=120)


class SubcategoryStatusRequest(BaseModel):
    is_active: bool


class CategoryAssignmentRequest(BaseModel):
    is_assigned: bool
