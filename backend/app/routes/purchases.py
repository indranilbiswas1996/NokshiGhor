from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import (
    get_current_business,
    get_current_user,
    require_module_access,
)
from app.schemas.purchase import (
    PurchaseDraftRequest,
    PurchaseDraftResponse,
    PurchaseListResponse,
    PurchaseReferenceResponse,
    PurchaseSupplierCreateRequest,
    PurchaseSupplierResponse,
    PurchaseSupplierUpdateRequest,
)
from app.services.purchase_service import (
    create_purchase_supplier,
    get_purchase_list,
    get_purchase_references,
    post_purchase,
    save_purchase_draft,
    update_purchase_supplier,
)

router = APIRouter(
    prefix="/purchases",
    tags=["Purchases"],
    dependencies=[Depends(require_module_access("purchases"))],
)


@router.get("/references", response_model=PurchaseReferenceResponse)
def list_purchase_references(
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(get_current_business),
    branch_id: UUID | None = None,
):
    return get_purchase_references(
        db=db,
        business_id=current_business["id"],
        user_id=current_user["id"],
        branch_id=branch_id,
    )


@router.get("", response_model=PurchaseListResponse)
def list_purchases(
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(get_current_business),
    branch_id: UUID | None = None,
    limit: int = Query(default=100, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
):
    return get_purchase_list(
        db=db,
        business_id=current_business["id"],
        user_id=current_user["id"],
        branch_id=branch_id,
        limit=limit,
        offset=offset,
    )


@router.post(
    "/suppliers",
    response_model=PurchaseSupplierResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_supplier(
    payload: PurchaseSupplierCreateRequest,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(get_current_business),
):
    return create_purchase_supplier(
        db=db,
        business_id=current_business["id"],
        user_id=current_user["id"],
        payload=payload,
    )


@router.patch(
    "/suppliers/{supplier_id}",
    response_model=PurchaseSupplierResponse,
)
def edit_supplier(
    supplier_id: UUID,
    payload: PurchaseSupplierUpdateRequest,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(get_current_business),
):
    return update_purchase_supplier(
        db=db,
        business_id=current_business["id"],
        user_id=current_user["id"],
        supplier_id=supplier_id,
        payload=payload,
    )


@router.post(
    "/drafts",
    response_model=PurchaseDraftResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_draft(
    payload: PurchaseDraftRequest,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(get_current_business),
):
    purchase_id = save_purchase_draft(
        db=db,
        business_id=current_business["id"],
        user_id=current_user["id"],
        purchase_id=None,
        payload=payload,
    )
    return {
        "message": "Purchase draft saved successfully.",
        "purchase_id": purchase_id,
        "purchase_status": "draft",
    }


@router.put(
    "/{purchase_id}/draft",
    response_model=PurchaseDraftResponse,
)
def update_draft(
    purchase_id: UUID,
    payload: PurchaseDraftRequest,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(get_current_business),
):
    saved_id = save_purchase_draft(
        db=db,
        business_id=current_business["id"],
        user_id=current_user["id"],
        purchase_id=purchase_id,
        payload=payload,
    )
    return {
        "message": "Purchase draft updated successfully.",
        "purchase_id": saved_id,
        "purchase_status": "draft",
    }


@router.post("/{purchase_id}/post")
def post_purchase_document(
    purchase_id: UUID,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(get_current_business),
    branch_id: UUID | None = None,
):
    posted_id = post_purchase(
        db=db,
        business_id=current_business["id"],
        user_id=current_user["id"],
        purchase_id=purchase_id,
        branch_id=branch_id,
    )
    return {
        "success": True,
        "message": "Purchase posted successfully.",
        "purchase_id": str(posted_id),
        "purchase_status": "posted",
    }
