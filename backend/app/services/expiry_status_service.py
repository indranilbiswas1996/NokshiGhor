import json
import logging
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session


logger = logging.getLogger(__name__)


def _execute(db: Session, statement: str, params: dict):
    try:
        return db.execute(text(statement), params)
    except SQLAlchemyError as exc:
        db.rollback()
        sqlstate = getattr(getattr(exc, "orig", None), "sqlstate", None)
        if sqlstate == "42501":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Expiry status settings access denied",
            ) from exc
        if sqlstate == "22023":
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Invalid expiry status settings",
            ) from exc
        logger.exception("Expiry status settings database operation failed")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Expiry status settings service unavailable",
        ) from exc


def get_expiry_status_settings(db: Session, user_id: UUID, business_id: UUID):
    return _execute(
        db,
        """
        SELECT public.fn_get_expiry_status_settings(
            CAST(:user_id AS UUID), CAST(:business_id AS UUID)
        )
        """,
        {"user_id": str(user_id), "business_id": str(business_id)},
    ).scalar_one()


def save_expiry_status_settings(
    db: Session,
    user_id: UUID,
    business_id: UUID,
    thresholds,
):
    values = thresholds.model_dump()
    items = [
        {"id": "expired", "expiry_left": "Expired"},
        {"id": "critical", "expiry_left": str(values["critical"])},
        {"id": "warning", "expiry_left": str(values["warning"])},
        {"id": "attention", "expiry_left": str(values["attention"])},
        {
            "id": "safe",
            "expiry_left": f"More than {values['attention']} days",
        },
    ]
    result = _execute(
        db,
        """
        SELECT public.fn_save_expiry_status_settings(
            CAST(:user_id AS UUID),
            CAST(:business_id AS UUID),
            CAST(:items AS JSONB)
        )
        """,
        {
            "user_id": str(user_id),
            "business_id": str(business_id),
            "items": json.dumps(items),
        },
    ).scalar_one()
    db.commit()
    return result
