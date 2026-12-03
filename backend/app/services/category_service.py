from fastapi import HTTPException
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session


def _raise_category_error(exc: SQLAlchemyError) -> None:
    original_error = getattr(exc, "orig", None)
    sqlstate = getattr(original_error, "sqlstate", None)
    message = str(original_error or exc).split("\n", 1)[0]

    if sqlstate == "42501":
        raise HTTPException(status_code=403, detail="Category access is not allowed.") from exc
    if sqlstate == "P0002":
        raise HTTPException(status_code=404, detail=message) from exc
    if sqlstate == "23505":
        raise HTTPException(
            status_code=409,
            detail="A category or subcategory with this code or name already exists.",
        ) from exc
    if sqlstate == "P0001":
        raise HTTPException(status_code=400, detail=message) from exc

    raise HTTPException(status_code=503, detail="Category service is unavailable.") from exc


def _fetch_rows(db: Session, statement: str, params: dict) -> list[dict]:
    try:
        result = db.execute(text(statement), params)
        return [dict(row) for row in result.mappings().all()]
    except SQLAlchemyError as exc:
        db.rollback()
        _raise_category_error(exc)


def _execute_json(db: Session, statement: str, params: dict) -> dict:
    try:
        result = db.execute(text(statement), params).scalar_one()
        db.commit()
        return result
    except SQLAlchemyError as exc:
        db.rollback()
        _raise_category_error(exc)


def _to_category_tree(rows: list[dict]) -> list[dict]:
    categories: dict[str, dict] = {}
    for row in rows:
        category_id = str(row["category_id"])
        category = categories.setdefault(
            category_id,
            {
                "id": row["category_id"],
                "category_code": row["category_code"],
                "category_name": row["category_name"],
                "is_active": row["category_is_active"],
                "subcategories": [],
            },
        )
        if row["subcategory_id"] is not None:
            category["subcategories"].append(
                {
                    "id": row["subcategory_id"],
                    "category_id": row["category_id"],
                    "subcategory_code": row["subcategory_code"],
                    "subcategory_name": row["subcategory_name"],
                    "is_active": row["subcategory_is_active"],
                }
            )
    for category in categories.values():
        category["subcategories"].sort(key=lambda item: item["subcategory_code"])
    return sorted(categories.values(), key=lambda category: category["category_code"])


def list_managed_categories(db: Session, actor_user_id: str) -> list[dict]:
    rows = _fetch_rows(
        db,
        """
        SELECT *
        FROM public.fn_super_admin_category_list(CAST(:actor_user_id AS UUID))
        """,
        {"actor_user_id": actor_user_id},
    )
    return _to_category_tree(rows)


def list_active_categories(
    db: Session,
    actor_user_id: str,
    business_id: str,
) -> list[dict]:
    rows = _fetch_rows(
        db,
        """
        SELECT *
        FROM public.fn_business_active_category_list(
            CAST(:actor_user_id AS UUID),
            CAST(:business_id AS UUID)
        )
        """,
        {"actor_user_id": actor_user_id, "business_id": business_id},
    )
    return _to_category_tree(rows)


def list_business_category_assignments(
    db: Session,
    actor_user_id: str,
    business_id: str,
) -> list[dict]:
    categories = _fetch_rows(
        db,
        """
        SELECT *
        FROM public.fn_super_admin_business_category_list(
            CAST(:actor_user_id AS UUID),
            CAST(:business_id AS UUID)
        )
        """,
        {"actor_user_id": actor_user_id, "business_id": business_id},
    )
    return sorted(categories, key=lambda category: category["category_code"])


def create_category(
    db: Session,
    actor_user_id: str,
    category_code: str,
    category_name: str,
) -> dict:
    return _execute_json(
        db,
        """
        SELECT public.fn_super_admin_category_create_with_code(
            CAST(:actor_user_id AS UUID),
            :category_code,
            :category_name
        )
        """,
        {
            "actor_user_id": actor_user_id,
            "category_code": category_code,
            "category_name": category_name,
        },
    )


def update_category(
    db: Session,
    actor_user_id: str,
    category_id: str,
    category_code: str,
    category_name: str,
) -> dict:
    return _execute_json(
        db,
        """
        SELECT public.fn_super_admin_category_update_with_code(
            CAST(:actor_user_id AS UUID),
            CAST(:category_id AS UUID),
            :category_code,
            :category_name
        )
        """,
        {
            "actor_user_id": actor_user_id,
            "category_id": category_id,
            "category_code": category_code,
            "category_name": category_name,
        },
    )


def set_category_active(
    db: Session,
    actor_user_id: str,
    category_id: str,
    is_active: bool,
) -> dict:
    return _execute_json(
        db,
        """
        SELECT public.fn_super_admin_category_set_active(
            CAST(:actor_user_id AS UUID),
            CAST(:category_id AS UUID),
            :is_active
        )
        """,
        {
            "actor_user_id": actor_user_id,
            "category_id": category_id,
            "is_active": is_active,
        },
    )


def create_subcategory(
    db: Session,
    actor_user_id: str,
    category_id: str,
    subcategory_code: str,
    subcategory_name: str,
) -> dict:
    return _execute_json(
        db,
        """
        SELECT public.fn_super_admin_subcategory_create_with_code(
            CAST(:actor_user_id AS UUID),
            CAST(:category_id AS UUID),
            :subcategory_code,
            :subcategory_name
        )
        """,
        {
            "actor_user_id": actor_user_id,
            "category_id": category_id,
            "subcategory_code": subcategory_code,
            "subcategory_name": subcategory_name,
        },
    )


def update_subcategory(
    db: Session,
    actor_user_id: str,
    subcategory_id: str,
    subcategory_code: str,
    subcategory_name: str,
) -> dict:
    return _execute_json(
        db,
        """
        SELECT public.fn_super_admin_subcategory_update_with_code(
            CAST(:actor_user_id AS UUID),
            CAST(:subcategory_id AS UUID),
            :subcategory_code,
            :subcategory_name
        )
        """,
        {
            "actor_user_id": actor_user_id,
            "subcategory_id": subcategory_id,
            "subcategory_code": subcategory_code,
            "subcategory_name": subcategory_name,
        },
    )


def set_subcategory_active(
    db: Session,
    actor_user_id: str,
    subcategory_id: str,
    is_active: bool,
) -> dict:
    return _execute_json(
        db,
        """
        SELECT public.fn_super_admin_subcategory_set_active(
            CAST(:actor_user_id AS UUID),
            CAST(:subcategory_id AS UUID),
            :is_active
        )
        """,
        {
            "actor_user_id": actor_user_id,
            "subcategory_id": subcategory_id,
            "is_active": is_active,
        },
    )


def set_business_category_assignment(
    db: Session,
    actor_user_id: str,
    business_id: str,
    category_id: str,
    is_assigned: bool,
) -> dict:
    return _execute_json(
        db,
        """
        SELECT public.fn_super_admin_business_category_set(
            CAST(:actor_user_id AS UUID),
            CAST(:business_id AS UUID),
            CAST(:category_id AS UUID),
            :is_assigned
        )
        """,
        {
            "actor_user_id": actor_user_id,
            "business_id": business_id,
            "category_id": category_id,
            "is_assigned": is_assigned,
        },
    )
