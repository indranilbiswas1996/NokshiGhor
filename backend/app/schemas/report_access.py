from datetime import date
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, model_validator


ReportPlanId = Literal["silver", "gold", "platinum", "diamond"]
ReportAccessStatus = Literal["unassigned", "scheduled", "active", "expired"]


class ReportAccess(BaseModel):
    business_id: UUID
    plan_id: ReportPlanId | None
    subscription_date: date | None
    expiry_date: date | None
    status: ReportAccessStatus
    is_active: bool
    report_ids: list[str]


class ReportAccessUpdate(BaseModel):
    plan_id: ReportPlanId
    subscription_date: date
    expiry_date: date

    @model_validator(mode="after")
    def expiry_must_not_precede_subscription(self):
        if self.expiry_date < self.subscription_date:
            raise ValueError("Expiry date must be on or after the subscription date")
        return self
