from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_business, get_current_user, get_db
from app.schemas.report_access import ReportAccess
from app.services import access_control_service


router = APIRouter(prefix="/reports", tags=["Reports"])


@router.get("/access", response_model=ReportAccess)
def read_business_report_access(
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(get_current_business),
):
    return access_control_service.get_report_access(
        db=db,
        actor_user_id=current_user["id"],
        business_id=current_business["id"],
    )
