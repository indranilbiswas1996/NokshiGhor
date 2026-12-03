from fastapi import HTTPException
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session


def _raise_brand_error(exc: SQLAlchemyError) -> None:
    original_error = getattr(exc, "orig", None)
    sqlstate = getattr(original_error, "sqlstate", None)
    message = str(original_error or exc).split("\n", 1)[0]

    if sqlstate == "42501":
        raise HTTPException(status_code=403, detail="Brand access is not allowed.") from exc
    if sqlstate == "P0002":
        raise HTTPException(status_code=404, detail=message) from exc
    if sqlstate == "23505":
        raise HTTPException(
            status_code=409,
            detail="A brand with this name already exists in this business.",
        ) from exc
    if sqlstate == "P0001":
        raise HTTPException(status_code=400, detail=message) from exc

    raise HTTPException(status_code=503, detail="Brand service is unavailable.") from exc


def list_brands(db: Session, actor_user_id: str, business_id: str) -> list[dict]:
    try:
        result = db.execute(
            text("""
                SELECT *
                FROM public.fn_business_brand_list(
                    CAST(:actor_user_id AS UUID),
                    CAST(:business_id AS UUID)
                )
            """),
            {"actor_user_id": actor_user_id, "business_id": business_id},
        )
        return [dict(row) for row in result.mappings().all()]
    except SQLAlchemyError as exc:
        db.rollback()
        _raise_brand_error(exc)


def _execute_brand_function(db: Session, statement: str, params: dict) -> dict:
    try:
        result = db.execute(text(statement), params).scalar_one()
        db.commit()
        return result
    except SQLAlchemyError as exc:
        db.rollback()
        _raise_brand_error(exc)


def create_brand(
    db: Session,
    actor_user_id: str,
    business_id: str,
    brand_name: str,
) -> dict:
    return _execute_brand_function(
        db,
        """
        SELECT public.fn_business_brand_create(
            CAST(:actor_user_id AS UUID),
            CAST(:business_id AS UUID),
            :brand_name
        )
        """,
        {
            "actor_user_id": actor_user_id,
            "business_id": business_id,
            "brand_name": brand_name,
        },
    )


def update_brand(
    db: Session,
    actor_user_id: str,
    business_id: str,
    brand_id: str,
    brand_name: str,
) -> dict:
    return _execute_brand_function(
        db,
        """
        SELECT public.fn_business_brand_update(
            CAST(:actor_user_id AS UUID),
            CAST(:business_id AS UUID),
            CAST(:brand_id AS UUID),
            :brand_name
        )
        """,
        {
            "actor_user_id": actor_user_id,
            "business_id": business_id,
            "brand_id": brand_id,
            "brand_name": brand_name,
        },
    )


def set_brand_active(
    db: Session,
    actor_user_id: str,
    business_id: str,
    brand_id: str,
    is_active: bool,
) -> dict:
    return _execute_brand_function(
        db,
        """
        SELECT public.fn_business_brand_set_active(
            CAST(:actor_user_id AS UUID),
            CAST(:business_id AS UUID),
            CAST(:brand_id AS UUID),
            :is_active
        )
        """,
        {
            "actor_user_id": actor_user_id,
            "business_id": business_id,
            "brand_id": brand_id,
            "is_active": is_active,
        },
    )
