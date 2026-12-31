from pydantic import BaseModel, Field, model_validator


class ExpiryStatusThresholds(BaseModel):
    critical: int = Field(gt=0, le=99999)
    warning: int = Field(gt=0, le=99999)
    attention: int = Field(gt=0, le=99999)

    @model_validator(mode="after")
    def validate_order(self):
        if not self.critical < self.warning < self.attention:
            raise ValueError("Expiry thresholds must be in ascending order")
        return self


class ExpiryStatusSettingsUpdate(BaseModel):
    thresholds: ExpiryStatusThresholds
