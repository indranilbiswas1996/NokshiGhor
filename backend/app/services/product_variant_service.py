from fastapi import HTTPException
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session


def _raise_variant_error(exc: SQLAlchemyError) -> None:
    original_error = getattr(exc, "orig", None)
    sqlstate = getattr(original_error, "sqlstate", None)
    message = str(original_error or exc).split("\n", 1)[0]

    if sqlstate == "42501":
        raise HTTPException(status_code=403, detail="Product variant access is not allowed.") from exc
    if sqlstate == "P0002":
        raise HTTPException(status_code=404, detail=message) from exc
    if sqlstate == "23505":
        raise HTTPException(
            status_code=409,
            detail="A variant or option with this name already exists.",
        ) from exc
    if sqlstate == "P0001":
        raise HTTPException(status_code=400, detail=message) from exc

    raise HTTPException(status_code=503, detail="Product variant service is unavailable.") from exc


def _fetch_rows(db: Session, statement: str, params: dict) -> list[dict]:
    try:
        result = db.execute(text(statement), params)
        return [dict(row) for row in result.mappings().all()]
    except SQLAlchemyError as exc:
        db.rollback()
        _raise_variant_error(exc)


def _execute_json(db: Session, statement: str, params: dict) -> dict:
    try:
        result = db.execute(text(statement), params).scalar_one()
        db.commit()
        return result
    except SQLAlchemyError as exc:
        db.rollback()
        _raise_variant_error(exc)


def _to_variant_tree(rows: list[dict]) -> list[dict]:
    variants: dict[str, dict] = {}
    for row in rows:
        variant_id = str(row["variant_id"])
        variant = variants.setdefault(
            variant_id,
            {
                "id": row["variant_id"],
                "variant_name": row["variant_name"],
                "is_active": row["variant_is_active"],
                "options": [],
            },
        )
        if row["option_id"] is not None:
            variant["options"].append(
                {
                    "id": row["option_id"],
                    "variant_id": row["variant_id"],
                    "option_name": row["option_name"],
                    "is_active": row["option_is_active"],
                }
            )
    return list(variants.values())


def list_managed_variants(db: Session, actor_user_id: str) -> list[dict]:
    rows = _fetch_rows(
        db,
        """
        SELECT *
        FROM public.fn_super_admin_product_variant_list(CAST(:actor_user_id AS UUID))
        """,
        {"actor_user_id": actor_user_id},
    )
    return _to_variant_tree(rows)


def list_active_variants(
    db: Session,
    actor_user_id: str,
    business_id: str,
) -> list[dict]:
    rows = _fetch_rows(
        db,
        """
        SELECT *
        FROM public.fn_business_active_product_variant_list(
            CAST(:actor_user_id AS UUID),
            CAST(:business_id AS UUID)
        )
        """,
        {"actor_user_id": actor_user_id, "business_id": business_id},
    )
    return _to_variant_tree(rows)


def list_business_assignments(
    db: Session,
    actor_user_id: str,
    business_id: str,
) -> list[dict]:
    variants = _fetch_rows(
        db,
        """
        SELECT *
        FROM public.fn_super_admin_business_variant_list(
            CAST(:actor_user_id AS UUID),
            CAST(:business_id AS UUID)
        )
        """,
        {"actor_user_id": actor_user_id, "business_id": business_id},
    )
    return sorted(variants, key=lambda variant: variant["variant_name"].casefold())


def create_variant(db: Session, actor_user_id: str, variant_name: str) -> dict:
    return _execute_json(
        db,
        """
        SELECT public.fn_super_admin_product_variant_create(
            CAST(:actor_user_id AS UUID),
            :variant_name
        )
        """,
        {"actor_user_id": actor_user_id, "variant_name": variant_name},
    )


def update_variant(
    db: Session,
    actor_user_id: str,
    variant_id: str,
    variant_name: str,
) -> dict:
    return _execute_json(
        db,
        """
        SELECT public.fn_super_admin_product_variant_update(
            CAST(:actor_user_id AS UUID),
            CAST(:variant_id AS UUID),
            :variant_name
        )
        """,
        {
            "actor_user_id": actor_user_id,
            "variant_id": variant_id,
            "variant_name": variant_name,
        },
    )


def set_variant_active(
    db: Session,
    actor_user_id: str,
    variant_id: str,
    is_active: bool,
) -> dict:
    return _execute_json(
        db,
        """
        SELECT public.fn_super_admin_product_variant_set_active(
            CAST(:actor_user_id AS UUID),
            CAST(:variant_id AS UUID),
            :is_active
        )
        """,
        {
            "actor_user_id": actor_user_id,
            "variant_id": variant_id,
            "is_active": is_active,
        },
    )


def create_option(
    db: Session,
    actor_user_id: str,
    variant_id: str,
    option_name: str,
) -> dict:
    return _execute_json(
        db,
        """
        SELECT public.fn_super_admin_product_variant_option_create(
            CAST(:actor_user_id AS UUID),
            CAST(:variant_id AS UUID),
            :option_name
        )
        """,
        {
            "actor_user_id": actor_user_id,
            "variant_id": variant_id,
            "option_name": option_name,
        },
    )


def update_option(
    db: Session,
    actor_user_id: str,
    option_id: str,
    option_name: str,
) -> dict:
    return _execute_json(
        db,
        """
        SELECT public.fn_super_admin_product_variant_option_update(
            CAST(:actor_user_id AS UUID),
            CAST(:option_id AS UUID),
            :option_name
        )
        """,
        {
            "actor_user_id": actor_user_id,
            "option_id": option_id,
            "option_name": option_name,
        },
    )


def set_option_active(
    db: Session,
    actor_user_id: str,
    option_id: str,
    is_active: bool,
) -> dict:
    return _execute_json(
        db,
        """
        SELECT public.fn_super_admin_product_variant_option_set_active(
            CAST(:actor_user_id AS UUID),
            CAST(:option_id AS UUID),
            :is_active
        )
        """,
        {
            "actor_user_id": actor_user_id,
            "option_id": option_id,
            "is_active": is_active,
        },
    )


def set_business_assignment(
    db: Session,
    actor_user_id: str,
    business_id: str,
    variant_id: str,
    is_assigned: bool,
) -> dict:
    return _execute_json(
        db,
        """
        SELECT public.fn_super_admin_business_variant_set(
            CAST(:actor_user_id AS UUID),
            CAST(:business_id AS UUID),
            CAST(:variant_id AS UUID),
            :is_assigned
        )
        """,
        {
            "actor_user_id": actor_user_id,
            "business_id": business_id,
            "variant_id": variant_id,
            "is_assigned": is_assigned,
        },
    )
