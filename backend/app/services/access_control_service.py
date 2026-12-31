import json
import logging
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import Session

from app.schemas.report_access import ReportPlanId


logger = logging.getLogger(__name__)


_ACCESS_DENIED_MESSAGES = {
    "Business access is not available",
    "You cannot manage access for this business",
    "You cannot edit this role for the selected business",
    "You cannot view access history for this business",
    "You cannot view report access for this business",
    "Only a Super Admin can assign report access for this business",
    "You do not have access to reports for this business",
    "The selected business is not available",
}


def _call_access_control_function(
    db: Session,
    query: str,
    parameters: dict,
    *,
    commit: bool = False,
    forbidden_detail: str = "You do not have access to manage this business's permissions",
    invalid_detail: str = "The submitted permission settings are invalid",
):
    try:
        result = db.execute(text(query), parameters).scalar_one()
        if commit:
            db.commit()
        return result
    except DBAPIError as error:
        db.rollback()
        sqlstate = getattr(error.orig, "sqlstate", None) or getattr(
            error.orig, "pgcode", None
        )
        if sqlstate == "42501":
            database_message = getattr(
                getattr(error.orig, "diag", None), "message_primary", None
            )
            if database_message in _ACCESS_DENIED_MESSAGES:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail=forbidden_detail,
                ) from error
            logger.error(
                "Unexpected access-control database permission failure: %s",
                database_message or "unknown database error",
            )
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Access control storage is not configured correctly",
            ) from error
        if sqlstate == "22023":
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=invalid_detail,
            ) from error
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="The access control service is temporarily unavailable",
        ) from error


def get_my_module_permissions(
    db: Session,
    actor_user_id: UUID,
    business_id: UUID,
):
    return _call_access_control_function(
        db,
        """
        SELECT public.fn_business_user_module_permissions(
            :actor_user_id, :business_id
        )
        """,
        {"actor_user_id": actor_user_id, "business_id": business_id},
    )


def get_access_control_matrix(
    db: Session,
    actor_user_id: UUID,
    business_id: UUID,
):
    return _call_access_control_function(
        db,
        """
        SELECT public.fn_business_access_control_matrix(
            :actor_user_id, :business_id
        )
        """,
        {"actor_user_id": actor_user_id, "business_id": business_id},
    )


def save_access_control_matrix(
    db: Session,
    actor_user_id: UUID,
    business_id: UUID,
    role_name: str,
    permissions: dict,
):
    return _call_access_control_function(
        db,
        """
        SELECT public.fn_save_business_access_control(
            :actor_user_id,
            :business_id,
            :role_name,
            CAST(:permissions AS JSONB)
        )
        """,
        {
            "actor_user_id": actor_user_id,
            "business_id": business_id,
            "role_name": role_name,
            "permissions": json.dumps(permissions),
        },
        commit=True,
    )


def get_access_control_audit(
    db: Session,
    actor_user_id: UUID,
    business_id: UUID,
):
    return _call_access_control_function(
        db,
        """
        SELECT public.fn_business_access_control_audit(
            :actor_user_id, :business_id
        )
        """,
        {"actor_user_id": actor_user_id, "business_id": business_id},
    )


def get_report_access(
    db: Session,
    actor_user_id: UUID,
    business_id: UUID,
):
    return _call_access_control_function(
        db,
        """
        SELECT public.fn_business_report_access(
            :actor_user_id, :business_id
        )
        """,
        {"actor_user_id": actor_user_id, "business_id": business_id},
        forbidden_detail="You do not have access to reports for this business",
    )


def get_report_subscription_for_control(
    db: Session,
    actor_user_id: UUID,
    business_id: UUID,
):
    return _call_access_control_function(
        db,
        """
        SELECT public.fn_business_report_subscription_for_control(
            :actor_user_id, :business_id
        )
        """,
        {"actor_user_id": actor_user_id, "business_id": business_id},
        forbidden_detail="You do not have permission to view report access for this business",
    )


def save_report_subscription(
    db: Session,
    actor_user_id: UUID,
    business_id: UUID,
    plan_id: ReportPlanId,
    subscription_date,
    expiry_date,
):
    return _call_access_control_function(
        db,
        """
        SELECT public.fn_save_business_report_subscription(
            :actor_user_id,
            :business_id,
            :plan_id,
            :subscription_date,
            :expiry_date
        )
        """,
        {
            "actor_user_id": actor_user_id,
            "business_id": business_id,
            "plan_id": plan_id,
            "subscription_date": subscription_date,
            "expiry_date": expiry_date,
        },
        commit=True,
        forbidden_detail="Only a Super Admin can assign report access for this business",
        invalid_detail="The report plan or subscription dates are invalid",
    )
