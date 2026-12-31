from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import (
    get_current_business,
    get_current_user,
    require_module_access,
)
from app.schemas.customers import CustomerNameUpdate
from app.services.customers_service import (
    get_customer_directory,
    get_customer_sales,
    update_customer_name,
)

router = APIRouter(
    prefix="/customers",
    tags=["Customers"],
    dependencies=[Depends(require_module_access("customers"))],
)


@router.get("")
def list_customers(
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(get_current_business),
    branch_id: UUID | None = None,
    search: str | None = Query(default=None, max_length=100),
    limit: int = Query(default=100, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
):
    return get_customer_directory(
        db=db,
        business_id=current_business["id"],
        user_id=current_user["id"],
        branch_id=branch_id,
        search=search,
        limit=limit,
        offset=offset,
    )


@router.get(
    "/{customer_id}/sales",
    dependencies=[Depends(require_module_access("sales"))],
)
def list_customer_sales(
    customer_id: UUID,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(get_current_business),
    branch_id: UUID | None = None,
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
):
    return get_customer_sales(
        db=db,
        business_id=current_business["id"],
        user_id=current_user["id"],
        customer_id=customer_id,
        branch_id=branch_id,
        limit=limit,
        offset=offset,
    )


@router.put("/{customer_id}")
def rename_customer(
    customer_id: UUID,
    payload: CustomerNameUpdate,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(get_current_business),
):
    customer = update_customer_name(
        db=db,
        business_id=current_business["id"],
        user_id=current_user["id"],
        customer_id=customer_id,
        customer_name=payload.customer_name,
    )
    if customer is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Customer not found",
        )
    return customer
