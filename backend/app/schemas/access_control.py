from typing import Literal
from uuid import UUID

from pydantic import BaseModel, model_validator


ModuleName = Literal[
    "dashboard",
    "products",
    "inventory",
    "purchases",
    "sales",
    "customers",
]


class ModuleAccess(BaseModel):
    read: bool
    write: bool

    @model_validator(mode="after")
    def write_requires_read(self):
        if self.write and not self.read:
            raise ValueError("Write access requires read access")
        return self


class AccessControlRole(BaseModel):
    role_name: Literal["Owner", "Branch Admin"]
    can_edit: bool
    modules: dict[ModuleName, ModuleAccess]


class AccessControlMatrix(BaseModel):
    business_id: UUID
    roles: list[AccessControlRole]


class AccessControlUpdate(BaseModel):
    role_name: Literal["Owner", "Branch Admin"]
    permissions: dict[ModuleName, ModuleAccess]

    @model_validator(mode="after")
    def require_all_modules(self):
        expected = {
            "dashboard",
            "products",
            "inventory",
            "purchases",
            "sales",
            "customers",
        }
        if set(self.permissions) != expected:
            raise ValueError("Permissions must be provided for every module")
        return self


class AccessControlAuditEntry(BaseModel):
    role_name: str
    permission_key: str
    old_allowed: bool
    new_allowed: bool
    changed_by: str | None
    created_at: str
