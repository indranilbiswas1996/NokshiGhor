import logging

from fastapi import HTTPException, status
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

logger = logging.getLogger(__name__)


def _raise_warehouse_error(exc: SQLAlchemyError, operation: str) -> None:
    original = getattr(exc, "orig", None)
    sqlstate = getattr(original, "sqlstate", None)
    detail = str(original or exc).split("\nCONTEXT:", 1)[0]

    if sqlstate == "42501":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Warehouse management requires an active business Owner or Super Admin.",
        ) from exc
    if sqlstate == "P0002":
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=detail) from exc
    if sqlstate == "P0001":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=detail) from exc
    if sqlstate == "23505":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A warehouse with this name or code already exists.",
        ) from exc

    logger.exception("Warehouse %s failed", operation)
    raise HTTPException(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        detail=f"Unable to {operation} warehouse data.",
    ) from exc


def get_warehouses(db: Session, business_id: str, actor_user_id: str) -> list[dict]:
    try:
        result = db.execute(
            text("""
                SELECT *
                FROM public.fn_warehouse_list(
                    CAST(:actor_user_id AS UUID),
                    CAST(:business_id AS UUID)
                )
            """),
            {"actor_user_id": actor_user_id, "business_id": business_id},
        )
        return [dict(row) for row in result.mappings().all()]
    except SQLAlchemyError as exc:
        db.rollback()
        _raise_warehouse_error(exc, "load")


def _run_warehouse_mutation(
    db: Session,
    statement: str,
    params: dict,
    operation: str,
) -> dict:
    try:
        result = db.execute(text(statement), params).scalar_one()
        db.commit()
        return result
    except SQLAlchemyError as exc:
        db.rollback()
        _raise_warehouse_error(exc, operation)


def create_warehouse(
    db: Session,
    business_id: str,
    actor_user_id: str,
    payload,
) -> dict:
    return _run_warehouse_mutation(
        db,
        """
            SELECT public.fn_warehouse_create(
                CAST(:actor_user_id AS UUID),
                CAST(:business_id AS UUID),
                CAST(:branch_id AS UUID),
                :warehouse_name,
                :warehouse_code,
                :address,
                :phone
            )
        """,
        {
            "actor_user_id": actor_user_id,
            "business_id": business_id,
            "branch_id": str(payload.branch_id),
            "warehouse_name": payload.warehouse_name,
            "warehouse_code": payload.warehouse_code,
            "address": payload.address,
            "phone": payload.phone,
        },
        "create",
    )


def update_warehouse(
    db: Session,
    business_id: str,
    actor_user_id: str,
    warehouse_id: str,
    payload,
) -> dict:
    return _run_warehouse_mutation(
        db,
        """
            SELECT public.fn_warehouse_update(
                CAST(:actor_user_id AS UUID),
                CAST(:business_id AS UUID),
                CAST(:warehouse_id AS UUID),
                CAST(:branch_id AS UUID),
                :warehouse_name,
                :warehouse_code,
                :address,
                :phone
            )
        """,
        {
            "actor_user_id": actor_user_id,
            "business_id": business_id,
            "warehouse_id": warehouse_id,
            "branch_id": str(payload.branch_id),
            "warehouse_name": payload.warehouse_name,
            "warehouse_code": payload.warehouse_code,
            "address": payload.address,
            "phone": payload.phone,
        },
        "update",
    )


def set_warehouse_status(
    db: Session,
    business_id: str,
    actor_user_id: str,
    warehouse_id: str,
    is_active: bool,
) -> dict:
    return _run_warehouse_mutation(
        db,
        """
            SELECT public.fn_warehouse_set_status(
                CAST(:actor_user_id AS UUID),
                CAST(:business_id AS UUID),
                CAST(:warehouse_id AS UUID),
                :is_active
            )
        """,
        {
            "actor_user_id": actor_user_id,
            "business_id": business_id,
            "warehouse_id": warehouse_id,
            "is_active": is_active,
        },
        "update status for",
    )


def set_default_warehouse(
    db: Session,
    business_id: str,
    actor_user_id: str,
    warehouse_id: str,
) -> dict:
    return _run_warehouse_mutation(
        db,
        """
            SELECT public.fn_warehouse_set_default(
                CAST(:actor_user_id AS UUID),
                CAST(:business_id AS UUID),
                CAST(:warehouse_id AS UUID)
            )
        """,
        {
            "actor_user_id": actor_user_id,
            "business_id": business_id,
            "warehouse_id": warehouse_id,
        },
        "set default for",
    )
