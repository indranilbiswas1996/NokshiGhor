
import json
import logging

from fastapi import HTTPException, status
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.schemas.opening_stock import (
    OpeningStockCreateRequest,
    OpeningStockUpdateRequest,
)

logger = logging.getLogger(__name__)


def list_eligible_opening_stock_products(
    db: Session,
    business_id: str,
    user_id: str,
    warehouse_id: str,
) -> dict:
    try:
        result = db.execute(
            text("""
                SELECT public.fn_opening_stock_eligible_products(
                    CAST(:user_id AS UUID),
                    CAST(:business_id AS UUID),
                    CAST(:warehouse_id AS UUID)
                )
            """),
            {
                "user_id": user_id,
                "business_id": business_id,
                "warehouse_id": warehouse_id,
            },
        )
        return result.scalar_one()
    except SQLAlchemyError as exc:
        db.rollback()
        original_error = getattr(exc, "orig", None)
        sqlstate = getattr(original_error, "sqlstate", None)

        if sqlstate == "42501":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Opening stock access is not allowed.",
            ) from exc
        if sqlstate == "P0001":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have access to the selected warehouse.",
            ) from exc

        logger.exception("Failed to list opening stock products")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Unable to retrieve opening stock products.",
        ) from exc


def create_opening_stock_draft(
    db: Session,
    business_id: str,
    user_id: str,
    payload: OpeningStockCreateRequest,
) -> dict:
    """
    Create an opening stock draft through the secure
    PostgreSQL SECURITY DEFINER function.
    """

    items = [
        {
            "product_id": str(item.product_id),
            "quantity": str(item.quantity),
            "unit_cost": str(item.unit_cost),
            "notes": item.notes,
        }
        for item in payload.items
    ]

    try:
        if payload.branch_id is not None:
            db.execute(
                text("""
                    SELECT public.fn_validate_branch_context(
                        CAST(:business_id AS UUID),
                        CAST(:user_id AS UUID),
                        CAST(:branch_id AS UUID),
                        CAST(:warehouse_id AS UUID)
                    )
                """),
                {
                    "business_id": business_id,
                    "user_id": user_id,
                    "branch_id": str(payload.branch_id),
                    "warehouse_id": str(payload.warehouse_id),
                },
            )

        result = db.execute(
            text("""
                SELECT public.fn_create_opening_stock_draft(
                    CAST(:business_id AS UUID),
                    CAST(:user_id AS UUID),
                    CAST(:warehouse_id AS UUID),
                    :opening_date,
                    :notes,
                    CAST(:items AS JSONB)
                )
            """),
            {
                "business_id": business_id,
                "user_id": user_id,
                "warehouse_id": str(payload.warehouse_id),
                "opening_date": payload.opening_date,
                "notes": payload.notes,
                "items": json.dumps(items),
            },
        )

        document_id = result.scalar_one()

        db.commit()

        return {
            "message": "Opening stock draft created successfully",
            "document_id": document_id,
            "opening_status": "draft",
        }

    except SQLAlchemyError as exc:
        db.rollback()

        original_error = exc.orig
        sqlstate = (
            getattr(
                getattr(original_error, "diag", None),
                "sqlstate",
                None,
            )
            or getattr(original_error, "sqlstate", None)
        )

        if sqlstate == "P0001":
            message = str(original_error)
            branch_error = "branch" in message.lower()
            raise HTTPException(
                status_code=(
                    status.HTTP_403_FORBIDDEN
                    if branch_error
                    else status.HTTP_409_CONFLICT
                ),
                detail=(
                    "You do not have access to the selected branch or warehouse."
                    if branch_error
                    else message
                ),
            ) from exc

        logger.exception("Failed to create opening stock draft")

        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Unable to create opening stock draft",
        ) from exc
def post_opening_stock(
    db: Session,
    business_id: str,
    user_id: str,
    document_id: str,
    branch_id: str | None = None,
) -> dict:
    """
    Post an opening stock document through the secure
    PostgreSQL SECURITY DEFINER function.
    """

    try:
        if branch_id is not None:
            db.execute(
                text("""
                    SELECT public.fn_validate_opening_stock_branch(
                        CAST(:business_id AS UUID),
                        CAST(:user_id AS UUID),
                        CAST(:branch_id AS UUID),
                        CAST(:document_id AS UUID)
                    )
                """),
                {
                    "business_id": business_id,
                    "user_id": user_id,
                    "branch_id": branch_id,
                    "document_id": document_id,
                },
            )

        db.execute(
            text("""
                SELECT public.fn_post_opening_stock(
                    CAST(:business_id AS UUID),
                    CAST(:user_id AS UUID),
                    CAST(:document_id AS UUID)
                )
            """),
            {
                "business_id": business_id,
                "user_id": user_id,
                "document_id": document_id,
            },
        )

        db.commit()

        return {
            "message": "Opening stock posted successfully",
            "document_id": document_id,
            "opening_status": "posted",
        }

    except SQLAlchemyError as exc:
        db.rollback()

        original_error = exc.orig
        sqlstate = (
            getattr(
                getattr(original_error, "diag", None),
                "sqlstate",
                None,
            )
            or getattr(original_error, "sqlstate", None)
        )

        if sqlstate == "P0001":
            message = str(original_error)
            branch_error = "branch" in message.lower()
            raise HTTPException(
                status_code=(
                    status.HTTP_403_FORBIDDEN
                    if branch_error
                    else status.HTTP_409_CONFLICT
                ),
                detail=(
                    "Opening stock document is not available in the selected branch."
                    if branch_error
                    else message
                ),
            ) from exc

        logger.exception("Failed to post opening stock")

        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Unable to post opening stock",
        ) from exc
def update_opening_stock_draft(
    db: Session,
    business_id: str,
    user_id: str,
    document_id: str,
    payload: OpeningStockUpdateRequest,
) -> dict:
    """
    Update an existing opening stock draft through the
    secure PostgreSQL SECURITY DEFINER function.
    """

    items = [
        {
            "product_id": str(item.product_id),
            "quantity": str(item.quantity),
            "unit_cost": str(item.unit_cost),
            "notes": item.notes,
        }
        for item in payload.items
    ]

    try:
        if payload.branch_id is not None:
            db.execute(
                text("""
                    SELECT public.fn_validate_opening_stock_branch(
                        CAST(:business_id AS UUID),
                        CAST(:user_id AS UUID),
                        CAST(:branch_id AS UUID),
                        CAST(:document_id AS UUID)
                    )
                """),
                {
                    "business_id": business_id,
                    "user_id": user_id,
                    "branch_id": str(payload.branch_id),
                    "document_id": document_id,
                },
            )

        if payload.branch_id is not None:
            db.execute(
                text("""
                    SELECT public.fn_validate_branch_context(
                        CAST(:business_id AS UUID),
                        CAST(:user_id AS UUID),
                        CAST(:branch_id AS UUID),
                        CAST(:warehouse_id AS UUID)
                    )
                """),
                {
                    "business_id": business_id,
                    "user_id": user_id,
                    "branch_id": str(payload.branch_id),
                    "warehouse_id": str(payload.warehouse_id),
                },
            )

        result = db.execute(
            text("""
                SELECT public.fn_update_opening_stock_draft(
                    CAST(:business_id AS UUID),
                    CAST(:user_id AS UUID),
                    CAST(:document_id AS UUID),
                    CAST(:warehouse_id AS UUID),
                    :opening_date,
                    :notes,
                    CAST(:items AS JSONB)
                )
            """),
            {
                "business_id": business_id,
                "user_id": user_id,
                "document_id": document_id,
                "warehouse_id": str(payload.warehouse_id),
                "opening_date": payload.opening_date,
                "notes": payload.notes,
                "items": json.dumps(items),
            },
        )

        updated_document_id = result.scalar_one()

        db.commit()

        return {
            "message": "Opening stock draft updated successfully",
            "document_id": updated_document_id,
            "opening_status": "draft",
        }

    except SQLAlchemyError as exc:
        db.rollback()

        original_error = exc.orig
        sqlstate = (
            getattr(
                getattr(original_error, "diag", None),
                "sqlstate",
                None,
            )
            or getattr(original_error, "sqlstate", None)
        )

        if sqlstate == "P0001":
            message = str(original_error)
            branch_error = "branch" in message.lower()
            raise HTTPException(
                status_code=(
                    status.HTTP_403_FORBIDDEN
                    if branch_error
                    else status.HTTP_409_CONFLICT
                ),
                detail=(
                    "You do not have access to the selected branch or warehouse."
                    if branch_error
                    else message
                ),
            ) from exc

        logger.exception("Failed to update opening stock draft")

        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Unable to update opening stock draft",
        ) from exc


def delete_opening_stock_draft(
    db: Session,
    business_id: str,
    user_id: str,
    document_id: str,
    branch_id: str | None = None,
) -> dict:
    try:
        if branch_id is not None:
            db.execute(
                text("""
                    SELECT public.fn_validate_opening_stock_branch(
                        CAST(:business_id AS UUID),
                        CAST(:user_id AS UUID),
                        CAST(:branch_id AS UUID),
                        CAST(:document_id AS UUID)
                    )
                """),
                {
                    "business_id": business_id,
                    "user_id": user_id,
                    "branch_id": branch_id,
                    "document_id": document_id,
                },
            )

        db.execute(
            text("""
                SELECT public.fn_delete_opening_stock_draft(
                    CAST(:business_id AS UUID),
                    CAST(:user_id AS UUID),
                    CAST(:document_id AS UUID)
                )
            """),
            {
                "business_id": business_id,
                "user_id": user_id,
                "document_id": document_id,
            },
        )

        db.commit()
        return {
            "message": "Opening stock draft deleted successfully",
            "document_id": document_id,
            "opening_status": "deleted",
        }

    except SQLAlchemyError as exc:
        db.rollback()
        original_error = exc.orig
        sqlstate = (
            getattr(getattr(original_error, "diag", None), "sqlstate", None)
            or getattr(original_error, "sqlstate", None)
        )

        if sqlstate == "P0001":
            message = str(original_error)
            if "branch" in message.lower() or "access to this business" in message.lower():
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="You do not have access to this opening stock document.",
                ) from exc
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=message,
            ) from exc

        logger.exception("Failed to delete opening stock draft")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Unable to delete opening stock draft",
        ) from exc


def list_opening_stock_drafts(
    db: Session,
    business_id: str,
    user_id: str,
    branch_id: str | None = None,
):
    try:
        result = db.execute(
            text("""
                SELECT public.fn_list_opening_stock_drafts(
                    CAST(:business_id AS UUID),
                    CAST(:user_id AS UUID),
                    CAST(:branch_id AS UUID)
                )
            """),
            {
                "business_id": business_id,
                "user_id": user_id,
                "branch_id": branch_id,
            },
        )

        drafts = result.scalar_one()

        return {"drafts": drafts}

    except SQLAlchemyError as exc:
        db.rollback()

        logger.exception("Failed to list opening stock drafts")

        pgcode = getattr(getattr(exc, "orig", None), "sqlstate", None)

        if pgcode == "P0001":
            raise HTTPException(
                status_code=409,
                detail="Unable to access opening stock drafts",
            ) from exc

        raise HTTPException(
            status_code=503,
            detail="Unable to retrieve opening stock drafts",
        ) from exc