from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import get_current_business, get_current_user
from app.schemas.inventory import (
    InventoryListResponse,
    ProductStockTransactionsResponse,
)
from app.services.inventory_service import (
    list_inventory,
    list_product_stock_transactions,
)

router = APIRouter(prefix="/inventory", tags=["Inventory"])


@router.get("", response_model=InventoryListResponse)
def get_inventory(
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(get_current_business),
    branch_id: UUID | None = None,
):
    return list_inventory(
        db=db,
        actor_user_id=str(current_user["id"]),
        business_id=str(current_business["id"]),
        branch_id=str(branch_id) if branch_id else None,
    )


@router.get(
    "/products/{product_id}/transactions",
    response_model=ProductStockTransactionsResponse,
)
def get_product_stock_transactions(
    product_id: UUID,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(get_current_business),
):
    return {
        "transactions": list_product_stock_transactions(
            db=db,
            actor_user_id=str(current_user["id"]),
            business_id=str(current_business["id"]),
            product_id=str(product_id),
        )
    }
