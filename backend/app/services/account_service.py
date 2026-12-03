import logging
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.schemas.account import AccountCreateRequest


logger = logging.getLogger(__name__)


def _raise_account_error(exc: SQLAlchemyError, operation: str) -> None:
    original_error = getattr(exc, "orig", None)
    sqlstate = getattr(original_error, "sqlstate", None)
    message = (
        getattr(getattr(original_error, "diag", None), "message_primary", None)
        or str(original_error or exc).split("\n", 1)[0]
    )

    if sqlstate == "42501":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=message,
        ) from exc
    if sqlstate == "22023":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=message,
        ) from exc

    logger.exception("Account %s failed", operation)
    raise HTTPException(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        detail=f"Unable to {operation} account data",
    ) from exc


def list_accounts(
    db: Session,
    actor_user_id: UUID,
    actor_business_id: UUID,
    business_id: UUID | None,
    branch_id: UUID | None,
    search: str | None,
    account_status: str | None,
    limit: int,
    offset: int,
):
    try:
        return db.execute(
            text("""
                SELECT public.fn_accounts_list(
                    CAST(:actor_user_id AS UUID),
                    CAST(:actor_business_id AS UUID),
                    CAST(:business_id AS UUID),
                    CAST(:branch_id AS UUID),
                    :search,
                    :account_status,
                    :limit,
                    :offset
                )
            """),
            {
                "actor_user_id": str(actor_user_id),
                "actor_business_id": str(actor_business_id),
                "business_id": str(business_id) if business_id else None,
                "branch_id": str(branch_id) if branch_id else None,
                "search": search,
                "account_status": account_status,
                "limit": limit,
                "offset": offset,
            },
        ).scalar_one()
    except SQLAlchemyError as exc:
        db.rollback()
        _raise_account_error(exc, "list")


def create_account(
    db: Session,
    actor_user_id: UUID,
    actor_business_id: UUID,
    payload: AccountCreateRequest,
):
    password_hash = hash_password(payload.password) if payload.password else None
    try:
        result = db.execute(
            text("""
                SELECT public.fn_accounts_create(
                    CAST(:actor_user_id AS UUID),
                    CAST(:actor_business_id AS UUID),
                    CAST(:business_id AS UUID),
                    :role_name,
                    CAST(:branch_id AS UUID),
                    :full_name,
                    :email,
                    :phone,
                    :password_hash
                )
            """),
            {
                "actor_user_id": str(actor_user_id),
                "actor_business_id": str(actor_business_id),
                "business_id": (
                    str(payload.business_id)
                    if payload.business_id
                    else str(actor_business_id)
                ),
                "role_name": payload.role_name,
                "branch_id": str(payload.branch_id) if payload.branch_id else None,
                "full_name": payload.full_name.strip() if payload.full_name else None,
                "email": payload.email.strip().lower(),
                "phone": payload.phone.strip() if payload.phone else None,
                "password_hash": password_hash,
            },
        ).scalar_one()
        db.commit()
        return result
    except SQLAlchemyError as exc:
        db.rollback()
        _raise_account_error(exc, "create")


def set_account_status(
    db: Session,
    actor_user_id: UUID,
    actor_business_id: UUID,
    membership_id: UUID,
    account_status: str,
):
    try:
        result = db.execute(
            text("""
                SELECT public.fn_accounts_set_status(
                    CAST(:actor_user_id AS UUID),
                    CAST(:actor_business_id AS UUID),
                    CAST(:membership_id AS UUID),
                    :account_status
                )
            """),
            {
                "actor_user_id": str(actor_user_id),
                "actor_business_id": str(actor_business_id),
                "membership_id": str(membership_id),
                "account_status": account_status,
            },
        ).scalar_one()
        db.commit()
        return result
    except SQLAlchemyError as exc:
        db.rollback()
        _raise_account_error(exc, "update")


def update_account_branches(
    db: Session,
    actor_user_id: UUID,
    actor_business_id: UUID,
    membership_id: UUID,
    branch_ids: list[UUID],
):
    try:
        result = db.execute(
            text("""
                SELECT public.fn_accounts_update_branches(
                    CAST(:actor_user_id AS UUID),
                    CAST(:actor_business_id AS UUID),
                    CAST(:membership_id AS UUID),
                    CAST(:branch_ids AS UUID[])
                )
            """),
            {
                "actor_user_id": str(actor_user_id),
                "actor_business_id": str(actor_business_id),
                "membership_id": str(membership_id),
                "branch_ids": [str(branch_id) for branch_id in branch_ids],
            },
        ).scalar_one()
        db.commit()
        return result
    except SQLAlchemyError as exc:
        db.rollback()
        _raise_account_error(exc, "update")
