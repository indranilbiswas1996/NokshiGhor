
from datetime import datetime, timezone
from decimal import Decimal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


# ---------------------------------------------------------
# TAX TYPE
# ---------------------------------------------------------

class TaxTypeCreate(BaseModel):
    tax_code: str = Field(min_length=1, max_length=40)
    tax_name: str = Field(min_length=1, max_length=120)
    description: str | None = None


class TaxTypeResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    tax_code: str
    tax_name: str
    description: str | None
    is_active: bool


# ---------------------------------------------------------
# TAX COMPONENT
# ---------------------------------------------------------

class TaxComponentCreate(BaseModel):
    component_code: str = Field(min_length=1, max_length=40)
    component_name: str = Field(min_length=1, max_length=120)
    jurisdiction_level: str = Field(min_length=1, max_length=30)
    description: str | None = None
    calculation_type: str = "percentage"
    fixed_amount: Decimal = Field(default=Decimal("0"), ge=0)
    display_order: int = Field(default=1, ge=1)
    calculation_dependency_id: UUID | None = None
    conditional_rules: dict = Field(default_factory=dict)

    @field_validator("jurisdiction_level")
    @classmethod
    def validate_jurisdiction(cls, value: str) -> str:
        jurisdiction = value.strip()
        if not jurisdiction:
            raise ValueError("Tax component jurisdiction is required")
        return jurisdiction

    @model_validator(mode="after")
    def validate_component(self):
        if self.calculation_type not in {"percentage", "fixed_amount"}:
            raise ValueError("Invalid tax calculation type")
        return self


class TaxComponentResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    component_code: str
    component_name: str
    jurisdiction_level: str
    description: str | None
    is_active: bool


# ---------------------------------------------------------
# TAX PROFILE
# ---------------------------------------------------------

class TaxProfileCreate(BaseModel):
    tax_type_id: UUID
    profile_code: str = Field(min_length=1, max_length=60)
    description: str | None = None
    total_rate: Decimal = Field(ge=0, max_digits=12, decimal_places=4)

    @field_validator("profile_code")
    @classmethod
    def normalize_profile_code(cls, value: str) -> str:
        profile_code = value.strip()
        if not profile_code:
            raise ValueError("Profile code is required")
        return profile_code


class TaxProfileResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    profile_code: str
    profile_name: str
    description: str | None
    tax_type_id: UUID | None = None
    tax_type_name: str | None = None
    total_rate: Decimal
    is_active: bool


# ---------------------------------------------------------
# TAX PROFILE VERSION COMPONENT
# ---------------------------------------------------------

class TaxProfileComponentCreate(BaseModel):
    tax_component_id: UUID
    tax_rate: Decimal = Field(ge=0, le=100, max_digits=7, decimal_places=4)
    calculation_order: int = Field(default=1, ge=1, le=32767)


class TaxTypeUpdate(BaseModel):
    tax_code: str = Field(min_length=1, max_length=40)
    tax_name: str = Field(min_length=1, max_length=120)
    description: str | None = None
    is_active: bool = True


class TaxComponentUpdate(TaxComponentCreate):
    is_active: bool = True


class TaxProfileUpdate(BaseModel):
    profile_code: str = Field(min_length=1, max_length=60)
    profile_name: str = Field(min_length=1, max_length=150)
    description: str | None = None
    is_active: bool = True


class TaxProfileComponentResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    tax_component_id: UUID
    component_code_snapshot: str
    component_name_snapshot: str
    jurisdiction_snapshot: str
    tax_rate: Decimal
    calculation_order: int


# ---------------------------------------------------------
# TAX PROFILE VERSION
# ---------------------------------------------------------

class TaxProfileVersionCreate(BaseModel):
    version_number: int = Field(ge=1)
    inherit_previous_status: bool = False
    fresh_profile_code: str | None = Field(default=None, min_length=1, max_length=60)
    tax_type_id: UUID
    calculation_mode: str = "exclusive"
    rounding_mode: str = "half_up"
    rounding_precision: int = Field(default=2, ge=0, le=4)
    effective_from: datetime | None = None
    effective_to: datetime | None = None
    version_notes: str | None = None
    components: list[TaxProfileComponentCreate] = Field(min_length=1)

    @model_validator(mode="after")
    def validate_version(self):
        if self.calculation_mode not in {"exclusive", "inclusive"}:
            raise ValueError("Invalid tax calculation mode")

        if self.rounding_mode not in {"half_up", "half_even", "down", "up"}:
            raise ValueError("Invalid rounding mode")

        if (
            self.effective_from is not None
            and self.effective_to is not None
            and self.effective_to <= self.effective_from
        ):
            raise ValueError("effective_to must be later than effective_from")

        component_ids = [item.tax_component_id for item in self.components]
        if len(component_ids) != len(set(component_ids)):
            raise ValueError("Duplicate tax components are not allowed")

        orders = [item.calculation_order for item in self.components]
        if len(orders) != len(set(orders)):
            raise ValueError("Duplicate calculation orders are not allowed")

        return self


class TaxProfileVersionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    tax_profile_id: UUID
    version_number: int
    tax_type_id: UUID
    calculation_mode: str
    rounding_mode: str
    rounding_precision: int
    effective_from: datetime | None
    effective_to: datetime | None
    version_status: str
    version_notes: str | None
    components: list[TaxProfileComponentResponse] = Field(default_factory=list)


class TaxProfileVersionStatusUpdate(BaseModel):
    is_active: bool


class BusinessTaxProfileVersionAssignmentCreate(BaseModel):
    source_business_id: UUID
    tax_profile_version_id: UUID


class BusinessTaxProfileVersionAssignmentStatusUpdate(BaseModel):
    is_active: bool


# ---------------------------------------------------------
# COMMON LIST RESPONSE
# ---------------------------------------------------------

class BusinessTaxSettingsUpdate(BaseModel):
    timezone_name: str = "Asia/Kolkata"
    input_tax_recoverable: bool = False
    show_selling_price_with_tax: bool = False
    country: str | None = None
    state: str | None = None
    region: str | None = None
    tax_registration_number: str | None = None
    registration_type: str | None = None
    default_tax_type_id: UUID | None = None
    default_tax_profile_version_id: UUID | None = None
    tax_jurisdiction: str | None = None
    place_of_supply: str | None = None
    intra_state_enabled: bool = True
    inter_state_enabled: bool = True
    configuration: dict = Field(default_factory=dict)


class ProductTaxAssignmentCreate(BaseModel):
    product_id: UUID
    tax_profile_id: UUID
    tax_profile_version_id: UUID
    effective_from: datetime | None = None
    effective_to: datetime | None = None
    assignment_source: str = "manual"
    tax_mapping_rule_id: UUID | None = None
    is_manual_override: bool = False

    @model_validator(mode="after")
    def validate_assignment(self):
        if self.assignment_source not in {"manual", "automatic", "scheduled"}:
            raise ValueError("Invalid assignment source")
        if self.effective_from and self.effective_to and self.effective_to <= self.effective_from:
            raise ValueError("effective_to must be later than effective_from")
        return self


class TaxMappingPreviewRequest(BaseModel):
    product_id: UUID | None = None
    hsn_sac_code: str | None = None
    category_id: UUID | None = None
    effective_at: datetime | None = None

    @model_validator(mode="after")
    def validate_effective_at(self):
        if self.effective_at is not None and self.effective_at.tzinfo is None:
            raise ValueError("effective_at must include a timezone")
        return self


class TaxMappingScheduleCreate(BaseModel):
    effective_at: datetime

    @model_validator(mode="after")
    def validate_effective_at(self):
        if self.effective_at.tzinfo is None:
            raise ValueError("effective_at must include a timezone")
        if self.effective_at <= datetime.now(timezone.utc):
            raise ValueError("effective_at must be in the future")
        return self


class TaxScheduleCreate(BaseModel):
    schedule_type: str
    profile_version_id: UUID | None = None
    rule_set_id: UUID | None = None
    effective_at: datetime

    @model_validator(mode="after")
    def validate_schedule(self):
        if self.schedule_type not in {"mapping_activation", "profile_activation", "rate_change"}:
            raise ValueError("Invalid tax schedule type")
        if self.schedule_type == "mapping_activation" and self.rule_set_id is None:
            raise ValueError("rule_set_id is required")
        if self.schedule_type in {"profile_activation", "rate_change"} and self.profile_version_id is None:
            raise ValueError("profile_version_id is required")
        return self


class TaxMappingRuleSetCreate(BaseModel):
    rule_set_code: str = Field(min_length=1, max_length=60)
    version_number: int = Field(default=1, ge=1)
    manual_override_allowed: bool = True
    conflict_policy: str = "highest_priority"
    effective_from: datetime | None = None
    effective_to: datetime | None = None


class TaxMappingRuleCreate(BaseModel):
    rule_set_id: UUID
    tax_profile_version_id: UUID
    match_scope: str
    product_id: UUID | None = None
    hsn_sac_code: str | None = None
    category_id: UUID | None = None


class TaxMappingProductRulesCreate(BaseModel):
    rule_set_id: UUID
    tax_profile_version_id: UUID
    product_ids: list[UUID] = Field(min_length=1, max_length=100)

    @model_validator(mode="after")
    def validate_product_ids(self):
        if len(set(self.product_ids)) != len(self.product_ids):
            raise ValueError("product_ids must not contain duplicates")
        return self


class TaxProfileListResponse(BaseModel):
    items: list[TaxProfileResponse]
    total_count: int


class TaxTypeListResponse(BaseModel):
    items: list[TaxTypeResponse]
    total_count: int


class TaxComponentListResponse(BaseModel):
    items: list[TaxComponentResponse]
    total_count: int
