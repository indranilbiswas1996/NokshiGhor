from fastapi import HTTPException
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.schemas.super_admin import SuperAdminOwnerCreateRequest


def _raise_super_admin_error(exc: SQLAlchemyError) -> None:
    original_error = getattr(exc, "orig", None)
    sqlstate = getattr(original_error, "sqlstate", None)
    message = str(original_error or exc).split("\n", 1)[0]

    if sqlstate == "P0001" and "super admin" in message.lower():
        raise HTTPException(status_code=403, detail="Super Admin access is required.") from exc

    if sqlstate == "P0001":
        raise HTTPException(status_code=400, detail=message) from exc

    raise HTTPException(status_code=503, detail="Super Admin service is unavailable.") from exc


def list_businesses(db: Session, actor_user_id: str) -> list[dict]:
    try:
        result = db.execute(
            text("""
                SELECT *
                FROM public.fn_super_admin_business_list(
                    CAST(:actor_user_id AS UUID)
                )
            """),
            {"actor_user_id": actor_user_id},
        )
        return [dict(row) for row in result.mappings().all()]
    except SQLAlchemyError as exc:
        db.rollback()
        _raise_super_admin_error(exc)


def list_business_types(db: Session, actor_user_id: str) -> list[dict]:
    try:
        result = db.execute(
            text("""
                SELECT *
                FROM public.fn_super_admin_business_type_list(
                    CAST(:actor_user_id AS UUID)
                )
            """),
            {"actor_user_id": actor_user_id},
        )
        return [dict(row) for row in result.mappings().all()]
    except SQLAlchemyError as exc:
        db.rollback()
        _raise_super_admin_error(exc)


def list_business_types_for_management(
    db: Session,
    actor_user_id: str,
) -> list[dict]:
    try:
        result = db.execute(
            text("""
                SELECT *
                FROM public.fn_super_admin_business_type_admin_list(
                    CAST(:actor_user_id AS UUID)
                )
            """),
            {"actor_user_id": actor_user_id},
        )
        return [dict(row) for row in result.mappings().all()]
    except SQLAlchemyError as exc:
        db.rollback()
        _raise_super_admin_error(exc)


def create_business_type(
    db: Session,
    actor_user_id: str,
    code: str,
    name: str,
) -> dict:
    try:
        result = db.execute(
            text("""
                SELECT public.fn_super_admin_business_type_create(
                    CAST(:actor_user_id AS UUID),
                    :code,
                    :name
                )
            """),
            {
                "actor_user_id": actor_user_id,
                "code": code,
                "name": name,
            },
        ).scalar_one()
        db.commit()
        return result
    except SQLAlchemyError as exc:
        db.rollback()
        _raise_super_admin_error(exc)


def update_business_type(
    db: Session,
    actor_user_id: str,
    code: str,
    name: str,
) -> dict:
    try:
        result = db.execute(
            text("""
                SELECT public.fn_super_admin_business_type_update(
                    CAST(:actor_user_id AS UUID),
                    :code,
                    :name
                )
            """),
            {
                "actor_user_id": actor_user_id,
                "code": code,
                "name": name,
            },
        ).scalar_one()
        db.commit()
        return result
    except SQLAlchemyError as exc:
        db.rollback()
        _raise_super_admin_error(exc)


def set_business_type_active(
    db: Session,
    actor_user_id: str,
    code: str,
    is_active: bool,
) -> dict:
    try:
        result = db.execute(
            text("""
                SELECT public.fn_super_admin_business_type_set_active(
                    CAST(:actor_user_id AS UUID),
                    :code,
                    :is_active
                )
            """),
            {
                "actor_user_id": actor_user_id,
                "code": code,
                "is_active": is_active,
            },
        ).scalar_one()
        db.commit()
        return result
    except SQLAlchemyError as exc:
        db.rollback()
        _raise_super_admin_error(exc)


def create_business(
    db: Session,
    actor_user_id: str,
    business_name: str,
    business_type: str,
) -> dict:
    try:
        result = db.execute(
            text("""
                SELECT public.fn_super_admin_business_create(
                    CAST(:actor_user_id AS UUID),
                    :business_name,
                    :business_type
                )
            """),
            {
                "actor_user_id": actor_user_id,
                "business_name": business_name,
                "business_type": business_type,
            },
        ).scalar_one()
        db.commit()
        return result
    except SQLAlchemyError as exc:
        db.rollback()
        _raise_super_admin_error(exc)


def create_business_owner(
    db: Session,
    actor_user_id: str,
    business_id: str,
    payload: SuperAdminOwnerCreateRequest,
) -> dict:
    try:
        password_hash = hash_password(payload.password) if payload.password else None
        result = db.execute(
            text("""
                SELECT public.fn_super_admin_business_owner_add(
                    CAST(:actor_user_id AS UUID),
                    CAST(:business_id AS UUID),
                    :full_name,
                    :email,
                    :phone,
                    :password_hash
                )
            """),
            {
                "actor_user_id": actor_user_id,
                "business_id": business_id,
                "full_name": payload.full_name.strip(),
                "email": payload.email.strip().lower(),
                "phone": payload.phone.strip() if payload.phone else None,
                "password_hash": password_hash,
            },
        )
        owner = result.scalar_one()
        db.commit()
        return owner
    except SQLAlchemyError as exc:
        db.rollback()
        _raise_super_admin_error(exc)


def lookup_owner_email(
    db: Session,
    actor_user_id: str,
    email: str,
) -> dict:
    try:
        db.execute(
            text("""
                SELECT 1
                FROM public.fn_super_admin_business_list(
                    CAST(:actor_user_id AS UUID)
                )
                LIMIT 1
            """),
            {"actor_user_id": actor_user_id},
        )

        result = db.execute(
            text("""
                SELECT account.status
                FROM public.fn_auth_user_by_email(CAST(:email AS TEXT)) AS account
            """),
            {"email": email.strip().lower()},
        )
        status = result.scalar_one_or_none()
        return {
            "exists": status is not None,
            "is_active": status == "active",
        }
    except SQLAlchemyError as exc:
        db.rollback()
        _raise_super_admin_error(exc)


def set_business_status(
    db: Session,
    actor_user_id: str,
    business_id: str,
    new_status: str,
) -> dict:
    try:
        result = db.execute(
            text("""
                SELECT public.fn_super_admin_business_set_status(
                    CAST(:actor_user_id AS UUID),
                    CAST(:business_id AS UUID),
                    :status
                )
            """),
            {
                "actor_user_id": actor_user_id,
                "business_id": business_id,
                "status": new_status,
            },
        ).scalar_one()
        db.commit()
        return result
    except SQLAlchemyError as exc:
        db.rollback()
        _raise_super_admin_error(exc)
