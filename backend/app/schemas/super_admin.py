from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field


class SuperAdminBusinessCreateRequest(BaseModel):
    business_name: str = Field(min_length=1, max_length=200)
    business_type: str = Field(min_length=1, max_length=40)


class SuperAdminBusinessTypeResponse(BaseModel):
    code: str
    name: str


class SuperAdminBusinessTypeListResponse(BaseModel):
    business_types: list[SuperAdminBusinessTypeResponse]


class SuperAdminBusinessTypeAdminResponse(BaseModel):
    code: str
    name: str
    display_order: int
    is_active: bool
    business_count: int


class SuperAdminBusinessTypeAdminListResponse(BaseModel):
    business_types: list[SuperAdminBusinessTypeAdminResponse]


class SuperAdminBusinessTypeCreateRequest(BaseModel):
    code: str = Field(min_length=1, max_length=40)
    name: str = Field(min_length=1, max_length=100)


class SuperAdminBusinessTypeUpdateRequest(BaseModel):
    name: str = Field(min_length=1, max_length=100)


class SuperAdminBusinessTypeStatusRequest(BaseModel):
    is_active: bool


class SuperAdminOwnerCreateRequest(BaseModel):
    full_name: str = Field(default="", max_length=150)
    email: str = Field(min_length=3, max_length=255)
    phone: str | None = Field(default=None, max_length=30)
    password: str | None = Field(default=None, min_length=8, max_length=128)


class SuperAdminOwnerCreateResponse(BaseModel):
    membership_id: UUID
    user_id: UUID
    full_name: str
    email: str
    status: Literal["active"]
    new_user_created: bool


class SuperAdminOwnerEmailLookupRequest(BaseModel):
    email: str = Field(min_length=3, max_length=255)


class SuperAdminOwnerEmailLookupResponse(BaseModel):
    exists: bool
    is_active: bool


class SuperAdminBusinessStatusRequest(BaseModel):
    status: Literal["active", "inactive"]


class SuperAdminBusinessResponse(BaseModel):
    id: UUID
    business_name: str
    business_type: str
    status: str


class SuperAdminBusinessListResponse(BaseModel):
    businesses: list[SuperAdminBusinessResponse]
