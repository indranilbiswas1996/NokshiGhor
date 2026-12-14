import logging

from fastapi import HTTPException
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

logger = logging.getLogger(__name__)


def list_inventory(
    db: Session,
    actor_user_id: str,
    business_id: str,
    branch_id: str | None,
) -> dict:
    try:
        result = db.execute(
            text("""
                SELECT public.fn_business_inventory_list(
                    CAST(:actor_user_id AS UUID),
                    CAST(:business_id AS UUID),
                    CAST(:branch_id AS UUID)
                )
            """),
            {
                "actor_user_id": actor_user_id,
                "business_id": business_id,
                "branch_id": branch_id,
            },
        )
        return result.scalar_one()
    except SQLAlchemyError as exc:
        db.rollback()
        original_error = getattr(exc, "orig", None)
        sqlstate = getattr(original_error, "sqlstate", None)

        if sqlstate == "42501":
            raise HTTPException(
                status_code=403,
                detail="Inventory access is not allowed.",
            ) from exc
        if sqlstate == "P0001":
            raise HTTPException(
                status_code=403,
                detail="You do not have access to the selected branch.",
            ) from exc

        logger.exception("Unable to retrieve inventory balances")
        raise HTTPException(
            status_code=503,
            detail="Unable to retrieve inventory balances.",
        ) from exc


def list_product_stock_transactions(
    db: Session,
    actor_user_id: str,
    business_id: str,
    product_id: str,
) -> list[dict]:
    try:
        result = db.execute(
            text("""
                SELECT *
                FROM public.fn_business_product_stock_transactions_with_profit(
                    CAST(:actor_user_id AS UUID),
                    CAST(:business_id AS UUID),
                    CAST(:product_id AS UUID)
                )
            """),
            {
                "actor_user_id": actor_user_id,
                "business_id": business_id,
                "product_id": product_id,
            },
        )
        return [dict(row) for row in result.mappings().all()]
    except SQLAlchemyError as exc:
        db.rollback()
        original_error = getattr(exc, "orig", None)
        sqlstate = getattr(original_error, "sqlstate", None)

        if sqlstate == "42501":
            raise HTTPException(
                status_code=403,
                detail="Product stock transaction access is not allowed.",
            ) from exc
        if sqlstate == "P0002":
            raise HTTPException(
                status_code=404,
                detail="Product was not found.",
            ) from exc

        logger.exception("Unable to retrieve product stock transactions")
        raise HTTPException(
            status_code=503,
            detail="Unable to retrieve product stock transactions.",
        ) from exc
