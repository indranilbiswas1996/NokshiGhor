from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import get_current_business, get_current_user
from app.schemas.expiry_status import ExpiryStatusSettingsUpdate
from app.services.expiry_status_service import (
    get_expiry_status_settings,
    save_expiry_status_settings,
)


router = APIRouter(prefix="/settings/expiry-status", tags=["Settings"])


@router.get("")
def read_expiry_status_settings(
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(get_current_business),
):
    return {
        "items": get_expiry_status_settings(
            db, current_user["id"], current_business["id"]
        )
    }


@router.put("")
def update_expiry_status_settings(
    payload: ExpiryStatusSettingsUpdate,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(get_current_business),
):
    return {
        "items": save_expiry_status_settings(
            db,
            current_user["id"],
            current_business["id"],
            payload.thresholds,
        )
    }
