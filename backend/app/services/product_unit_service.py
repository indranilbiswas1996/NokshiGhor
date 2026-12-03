from fastapi import HTTPException
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session


def _raise_product_unit_error(exc: SQLAlchemyError) -> None:
    original_error = getattr(exc, "orig", None)
    sqlstate = getattr(original_error, "sqlstate", None)
    message = str(original_error or exc).split("\n", 1)[0]

    if sqlstate == "P0001":
        lowered_message = message.lower()
        if "super admin access" in lowered_message or "membership is required" in lowered_message:
            raise HTTPException(status_code=403, detail=message) from exc
        if "was not found" in lowered_message:
            raise HTTPException(status_code=404, detail=message) from exc
        raise HTTPException(status_code=400, detail=message) from exc

    if sqlstate == "23505":
        raise HTTPException(status_code=409, detail="A product unit with this code already exists.") from exc

    if sqlstate == "23514":
        raise HTTPException(status_code=400, detail=message) from exc

    raise HTTPException(status_code=503, detail="Product unit service is unavailable.") from exc


def list_active_product_units(
    db: Session,
    actor_user_id: str,
    business_id: str,
) -> list[dict]:
    try:
        result = db.execute(
            text("""
                SELECT *
                FROM public.fn_business_active_product_unit_list(
                    CAST(:actor_user_id AS UUID),
                    CAST(:business_id AS UUID)
                )
            """),
            {
                "actor_user_id": actor_user_id,
                "business_id": business_id,
            },
        )
        return [dict(row) for row in result.mappings().all()]
    except SQLAlchemyError as exc:
        db.rollback()
        _raise_product_unit_error(exc)


def list_managed_product_units(
    db: Session,
    actor_user_id: str,
) -> list[dict]:
    try:
        result = db.execute(
            text("""
                SELECT *
                FROM public.fn_super_admin_product_unit_list(
                    CAST(:actor_user_id AS UUID)
                )
            """),
            {"actor_user_id": actor_user_id},
        )
        return [dict(row) for row in result.mappings().all()]
    except SQLAlchemyError as exc:
        db.rollback()
        _raise_product_unit_error(exc)


def create_product_unit(
    db: Session,
    actor_user_id: str,
    unit_code: str,
    unit_name: str,
    unit_symbol: str,
    decimal_places: int,
) -> dict:
    try:
        result = db.execute(
            text("""
                SELECT public.fn_super_admin_product_unit_create(
                    CAST(:actor_user_id AS UUID),
                    :unit_code,
                    :unit_name,
                    :unit_symbol,
                    CAST(:decimal_places AS SMALLINT)
                )
            """),
            {
                "actor_user_id": actor_user_id,
                "unit_code": unit_code,
                "unit_name": unit_name,
                "unit_symbol": unit_symbol,
                "decimal_places": decimal_places,
            },
        ).scalar_one()
        db.commit()
        return result
    except SQLAlchemyError as exc:
        db.rollback()
        _raise_product_unit_error(exc)


def update_product_unit(
    db: Session,
    actor_user_id: str,
    unit_id: str,
    unit_name: str,
    unit_symbol: str,
    decimal_places: int,
) -> dict:
    try:
        result = db.execute(
            text("""
                SELECT public.fn_super_admin_product_unit_update(
                    CAST(:actor_user_id AS UUID),
                    CAST(:unit_id AS UUID),
                    :unit_name,
                    :unit_symbol,
                    CAST(:decimal_places AS SMALLINT)
                )
            """),
            {
                "actor_user_id": actor_user_id,
                "unit_id": unit_id,
                "unit_name": unit_name,
                "unit_symbol": unit_symbol,
                "decimal_places": decimal_places,
            },
        ).scalar_one()
        db.commit()
        return result
    except SQLAlchemyError as exc:
        db.rollback()
        _raise_product_unit_error(exc)


def set_product_unit_active(
    db: Session,
    actor_user_id: str,
    unit_id: str,
    is_active: bool,
) -> dict:
    try:
        result = db.execute(
            text("""
                SELECT public.fn_super_admin_product_unit_set_active(
                    CAST(:actor_user_id AS UUID),
                    CAST(:unit_id AS UUID),
                    :is_active
                )
            """),
            {
                "actor_user_id": actor_user_id,
                "unit_id": unit_id,
                "is_active": is_active,
            },
        ).scalar_one()
        db.commit()
        return result
    except SQLAlchemyError as exc:
        db.rollback()
        _raise_product_unit_error(exc)
