from pydantic import BaseModel, field_validator


class CustomerNameUpdate(BaseModel):
    customer_name: str

    @field_validator("customer_name")
    @classmethod
    def normalize_customer_name(cls, value: str) -> str:
        name = value.strip()
        if not name:
            raise ValueError("Customer name is required")
        if len(name) > 200:
            raise ValueError("Customer name must not exceed 200 characters")
        return name
