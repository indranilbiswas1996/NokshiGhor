from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_business, get_current_user, get_db
from app.schemas.access_control import (
    AccessControlAuditEntry,
    AccessControlMatrix,
    AccessControlUpdate,
)
from app.schemas.report_access import ReportAccess, ReportAccessUpdate
from app.services import access_control_service


router = APIRouter(prefix="/access-control", tags=["Access Control"])


@router.get("/me")
def read_my_module_permissions(
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(get_current_business),
):
    return access_control_service.get_my_module_permissions(
        db=db,
        actor_user_id=current_user["id"],
        business_id=current_business["id"],
    )


@router.get("/matrix", response_model=AccessControlMatrix)
def read_access_control_matrix(
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(get_current_business),
):
    return access_control_service.get_access_control_matrix(
        db=db,
        actor_user_id=current_user["id"],
        business_id=current_business["id"],
    )


@router.put("/matrix", response_model=AccessControlMatrix)
def update_access_control_matrix(
    payload: AccessControlUpdate,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(get_current_business),
):
    return access_control_service.save_access_control_matrix(
        db=db,
        actor_user_id=current_user["id"],
        business_id=current_business["id"],
        role_name=payload.role_name,
        permissions={
            module: access.model_dump()
            for module, access in payload.permissions.items()
        },
    )


@router.get("/history", response_model=list[AccessControlAuditEntry])
def read_access_control_history(
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(get_current_business),
):
    return access_control_service.get_access_control_audit(
        db=db,
        actor_user_id=current_user["id"],
        business_id=current_business["id"],
    )


@router.get("/report-subscription", response_model=ReportAccess)
def read_report_subscription(
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(get_current_business),
):
    return access_control_service.get_report_subscription_for_control(
        db=db,
        actor_user_id=current_user["id"],
        business_id=current_business["id"],
    )


@router.put("/report-subscription", response_model=ReportAccess)
def update_report_subscription(
    payload: ReportAccessUpdate,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(get_current_business),
):
    return access_control_service.save_report_subscription(
        db=db,
        actor_user_id=current_user["id"],
        business_id=current_business["id"],
        plan_id=payload.plan_id,
        subscription_date=payload.subscription_date,
        expiry_date=payload.expiry_date,
    )
