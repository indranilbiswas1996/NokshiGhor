from datetime import date
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.dependencies import (
    get_current_business,
    get_current_user,
    get_db,
    require_module_access,
)
from app.services.dashboard_service import get_dashboard_summary


router = APIRouter(
    prefix="/dashboard",
    tags=["Dashboard"],
    dependencies=[Depends(require_module_access("dashboard"))],
)


@router.get("/summary")
def read_dashboard_summary(
    from_date: date,
    to_date: date,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(get_current_business),
    branch_id: UUID | None = None,
):
    if from_date > to_date:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="from_date must be on or before to_date",
        )

    result = get_dashboard_summary(
        db=db,
        user_id=current_user["id"],
        business_id=current_business["id"],
        from_date=from_date,
        to_date=to_date,
        branch_id=branch_id,
    )

    is_super_admin = db.execute(
        text("SELECT public.fn_is_super_admin(CAST(:user_id AS UUID))"),
        {"user_id": str(current_user["id"])},
    ).scalar_one()
    is_business_owner = (
        str(current_business.get("role_name", "")).strip().lower() == "owner"
    )
    if not is_super_admin and not is_business_owner:
        result["summary"]["gross_profit"] = None
        result["summary"]["gross_profit_change_percent"] = None

    return result
