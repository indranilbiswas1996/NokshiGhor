import logging
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

logger = logging.getLogger(__name__)


def get_customer_directory(
    db: Session,
    business_id: UUID,
    user_id: UUID,
    branch_id: UUID | None,
    search: str | None,
    limit: int,
    offset: int,
):
    try:
        return db.execute(
            text("""
                SELECT public.fn_get_customer_directory(
                    CAST(:user_id AS UUID),
                    CAST(:business_id AS UUID),
                    CAST(:branch_id AS UUID),
                    :search,
                    :limit,
                    :offset
                )
            """),
            {
                "user_id": str(user_id),
                "business_id": str(business_id),
                "branch_id": str(branch_id) if branch_id else None,
                "search": search,
                "limit": limit,
                "offset": offset,
            },
        ).scalar_one()
    except SQLAlchemyError as exc:
        db.rollback()
        logger.exception("Unable to retrieve customer directory")
        if (
            branch_id is not None
            and getattr(getattr(exc, "orig", None), "sqlstate", None) == "P0001"
        ):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have access to the selected branch.",
            ) from exc
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Unable to retrieve customers",
        ) from exc


def get_customer_sales(
    db: Session,
    business_id: UUID,
    user_id: UUID,
    customer_id: UUID,
    branch_id: UUID | None,
    limit: int,
    offset: int,
):
    try:
        return db.execute(
            text("""
                SELECT public.fn_get_customer_sales(
                    CAST(:user_id AS UUID),
                    CAST(:business_id AS UUID),
                    CAST(:customer_id AS UUID),
                    CAST(:branch_id AS UUID),
                    :limit,
                    :offset
                )
            """),
            {
                "user_id": str(user_id),
                "business_id": str(business_id),
                "customer_id": str(customer_id),
                "branch_id": str(branch_id) if branch_id else None,
                "limit": limit,
                "offset": offset,
            },
        ).scalar_one()
    except SQLAlchemyError as exc:
        db.rollback()
        logger.exception("Unable to retrieve customer bills")
        if (
            branch_id is not None
            and getattr(getattr(exc, "orig", None), "sqlstate", None) == "P0001"
        ):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have access to the selected branch.",
            ) from exc
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Unable to retrieve customer bills",
        ) from exc


def update_customer_name(
    db: Session,
    business_id: UUID,
    user_id: UUID,
    customer_id: UUID,
    customer_name: str,
):
    try:
        customer = db.execute(
            text("""
                SELECT public.fn_update_customer_name(
                    CAST(:user_id AS UUID),
                    CAST(:business_id AS UUID),
                    CAST(:customer_id AS UUID),
                    :customer_name
                )
            """),
            {
                "user_id": str(user_id),
                "business_id": str(business_id),
                "customer_id": str(customer_id),
                "customer_name": customer_name,
            },
        ).scalar_one()
        db.commit()
        return customer
    except SQLAlchemyError as exc:
        db.rollback()
        logger.exception("Unable to update customer name")
        sqlstate = getattr(getattr(exc, "orig", None), "sqlstate", None)
        if sqlstate == "22023":
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Customer name must be between 1 and 200 characters",
            ) from exc
        if sqlstate == "42501":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have permission to update customers",
            ) from exc
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Unable to update customer name",
        ) from exc
