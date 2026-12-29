import logging
from datetime import date
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session


logger = logging.getLogger(__name__)


def get_dashboard_summary(
    db: Session,
    user_id: UUID,
    business_id: UUID,
    from_date: date,
    to_date: date,
    branch_id: UUID | None,
):
    try:
        params = {
            "user_id": str(user_id),
            "business_id": str(business_id),
            "from_date": from_date.isoformat(),
            "to_date": to_date.isoformat(),
            "branch_id": str(branch_id) if branch_id else None,
        }
        result = db.execute(
            text("""
                SELECT public.fn_get_dashboard_summary(
                    CAST(:user_id AS UUID),
                    CAST(:business_id AS UUID),
                    CAST(:from_date AS DATE),
                    CAST(:to_date AS DATE),
                    CAST(:branch_id AS UUID)
                )
            """),
            params,
        ).scalar_one()
        result["top_products"] = db.execute(
            text("""
                SELECT public.fn_get_dashboard_top_products(
                    CAST(:user_id AS UUID),
                    CAST(:business_id AS UUID),
                    CAST(:from_date AS DATE),
                    CAST(:to_date AS DATE),
                    CAST(:branch_id AS UUID)
                )
            """),
            params,
        ).scalar_one() or []
        result["low_stock_products"] = db.execute(
            text("""
                SELECT public.fn_get_dashboard_low_stock_products(
                    CAST(:user_id AS UUID),
                    CAST(:business_id AS UUID),
                    CAST(:branch_id AS UUID)
                )
            """),
            {
                "user_id": str(user_id),
                "business_id": str(business_id),
                "branch_id": str(branch_id) if branch_id else None,
            },
        ).scalar_one() or []
        result["payment_methods"] = db.execute(
            text("""
                SELECT public.fn_get_dashboard_payment_methods(
                    CAST(:user_id AS UUID),
                    CAST(:business_id AS UUID),
                    CAST(:from_date AS DATE),
                    CAST(:to_date AS DATE),
                    CAST(:branch_id AS UUID)
                )
            """),
            params,
        ).scalar_one() or []
        return result
    except SQLAlchemyError as exc:
        db.rollback()
        original_error = getattr(exc, "orig", None)
        sqlstate = getattr(original_error, "sqlstate", None)
        if sqlstate == "42501" or (
            branch_id is not None
            and sqlstate == "P0001"
            and "branch" in str(original_error).lower()
        ):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have access to the selected business or branch.",
            ) from exc

        logger.exception("Unable to load dashboard summary")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Unable to load dashboard data",
        ) from exc
