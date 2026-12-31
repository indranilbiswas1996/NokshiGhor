
from typing import Annotated
from uuid import UUID
from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import (
    get_current_business,
    get_current_user,
    require_module_access,
)
from app.schemas.opening_stock import (
    OpeningStockCreateRequest,
    OpeningStockUpdateRequest,
    OpeningStockResponse,
    OpeningStockDraftListResponse,
    OpeningStockEligibleProductListResponse,
)
from app.services.opening_stock_service import (
    create_opening_stock_draft,
    update_opening_stock_draft,
    delete_opening_stock_draft,
    post_opening_stock,
    list_opening_stock_drafts,
    list_eligible_opening_stock_products,
)
router = APIRouter(
    prefix="/opening-stock",
    tags=["Opening Stock"],
    dependencies=[Depends(require_module_access("inventory"))],
)


@router.get(
    "/eligible-products",
    response_model=OpeningStockEligibleProductListResponse,
    dependencies=[Depends(require_module_access("inventory", write=True))],
)
def get_eligible_products(
    warehouse_id: UUID,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(get_current_business),
):
    return list_eligible_opening_stock_products(
        db=db,
        business_id=str(current_business["id"]),
        user_id=str(current_user["id"]),
        warehouse_id=str(warehouse_id),
    )


@router.post(
    "/drafts",
    response_model=OpeningStockResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_draft(
    payload: OpeningStockCreateRequest,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(get_current_business),
):
    return create_opening_stock_draft(
        db=db,
        business_id=current_business["id"],
        user_id=current_user["id"],
        payload=payload,
    )
@router.post("/{document_id}/post")
def post_opening_stock_document(
    document_id: UUID,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(get_current_business),
    branch_id: UUID | None = None,
):
    return post_opening_stock(
        db=db,
        business_id=current_business["id"],
        user_id=current_user["id"],
        document_id=str(document_id),
        branch_id=str(branch_id) if branch_id else None,
    )
@router.put(
    "/{document_id}/draft",
    response_model=OpeningStockResponse,
)
def update_draft(
    document_id: UUID,
    payload: OpeningStockUpdateRequest,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(get_current_business),
):
    return update_opening_stock_draft(
        db=db,
        business_id=current_business["id"],
        user_id=current_user["id"],
        document_id=str(document_id),
        payload=payload,
    )


@router.delete("/{document_id}/draft")
def delete_draft(
    document_id: UUID,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(get_current_business),
    branch_id: UUID | None = None,
):
    return delete_opening_stock_draft(
        db=db,
        business_id=current_business["id"],
        user_id=current_user["id"],
        document_id=str(document_id),
        branch_id=str(branch_id) if branch_id else None,
    )


@router.get(
    "/drafts",
    response_model=OpeningStockDraftListResponse,
)
def get_opening_stock_drafts(
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(get_current_business),
    branch_id: UUID | None = None,
):
    return list_opening_stock_drafts(
        db=db,
        business_id=current_business["id"],
        user_id=current_user["id"],
        branch_id=str(branch_id) if branch_id else None,
    )