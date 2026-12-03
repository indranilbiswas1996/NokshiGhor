from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field


class AccountCreateRequest(BaseModel):
    business_id: UUID | None = None
    role_name: Literal["Owner", "Branch Admin"]
    branch_id: UUID | None = None
    full_name: str | None = Field(default=None, max_length=150)
    email: str = Field(min_length=3, max_length=255)
    phone: str | None = Field(default=None, max_length=30)
    password: str | None = Field(default=None, min_length=8, max_length=128)


class AccountStatusUpdateRequest(BaseModel):
    status: Literal["active", "inactive"]


class AccountBranchesUpdateRequest(BaseModel):
    branch_ids: list[UUID] = Field(min_length=1)
