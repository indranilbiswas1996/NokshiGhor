from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_business, get_current_user, get_db
from app.schemas.account import (
    AccountBranchesUpdateRequest,
    AccountCreateRequest,
    AccountStatusUpdateRequest,
)
from app.services.account_service import (
    create_account,
    list_accounts,
    set_account_status,
    update_account_branches,
)


router = APIRouter(prefix="/accounts", tags=["Accounts"])


@router.get("")
def read_accounts(
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(get_current_business),
    business_id: UUID | None = None,
    branch_id: UUID | None = None,
    search: str | None = Query(default=None, max_length=200),
    account_status: Literal["active", "inactive"] | None = None,
    limit: int = Query(default=100, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
):
    return list_accounts(
        db=db,
        actor_user_id=current_user["id"],
        actor_business_id=current_business["id"],
        business_id=business_id,
        branch_id=branch_id,
        search=search,
        account_status=account_status,
        limit=limit,
        offset=offset,
    )


@router.post("", status_code=status.HTTP_201_CREATED)
def add_account(
    payload: AccountCreateRequest,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(get_current_business),
):
    return create_account(
        db=db,
        actor_user_id=current_user["id"],
        actor_business_id=current_business["id"],
        payload=payload,
    )


@router.patch("/{membership_id}/status")
def update_account_status(
    membership_id: UUID,
    payload: AccountStatusUpdateRequest,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(get_current_business),
):
    return set_account_status(
        db=db,
        actor_user_id=current_user["id"],
        actor_business_id=current_business["id"],
        membership_id=membership_id,
        account_status=payload.status,
    )


@router.put("/{membership_id}/branches")
def edit_account_branches(
    membership_id: UUID,
    payload: AccountBranchesUpdateRequest,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(get_current_business),
):
    updated = update_account_branches(
        db=db,
        actor_user_id=current_user["id"],
        actor_business_id=current_business["id"],
        membership_id=membership_id,
        branch_ids=payload.branch_ids,
    )
    if not updated:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Unable to update account branch access",
        )
    return {"updated": True}
