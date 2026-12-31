
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import (
    get_current_user,
    require_permission,
    require_module_access,
)
from app.schemas.sales import SaleCheckoutRequest, SaleCreateRequest
from app.services.sales_service import (
    create_sale_draft,
    get_sale_details,
    get_sales_list,
    get_sales_products,
    get_sales_tax_display_setting,
    get_sales_customers,
    get_previous_sale_customer_name,
    get_sales_warehouses,
    get_sales_warehouse_stock,
    get_sales_payment_methods,
    checkout_sale,
    post_sale,
)

router = APIRouter(
    prefix="/sales",
    tags=["Sales"],
    dependencies=[Depends(require_module_access("sales"))],
)


def _can_view_sales_profit(db: Session, user_id, business_role: str) -> bool:
    is_super_admin = db.execute(
        text("SELECT public.fn_is_super_admin(CAST(:user_id AS UUID))"),
        {"user_id": str(user_id)},
    ).scalar_one()
    return bool(is_super_admin) or business_role.strip().lower() == "owner"


@router.post(
    "/drafts",
    status_code=status.HTTP_201_CREATED,
)
def create_draft(
    payload: SaleCreateRequest,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(require_permission("sales.manage")),
):
    try:
        sale_id = create_sale_draft(
            db=db,
            business_id=current_business["id"],
            user_id=current_user["id"],
            payload=payload,
        )

        return {
            "message": "Sales draft created successfully",
            "sale_id": sale_id,
            "sale_status": "draft",
        }

    except HTTPException:
        raise


@router.post("/checkout", status_code=status.HTTP_201_CREATED)
def checkout(
    payload: SaleCheckoutRequest,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(require_permission("sales.manage")),
):
    sale_id = checkout_sale(
        db=db,
        business_id=current_business["id"],
        user_id=current_user["id"],
        payload=payload,
    )
    return {
        "message": "Sale completed successfully",
        "sale_id": sale_id,
        "sale_status": "posted",
    }

@router.get("/reference/products")
def list_sales_products(
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(require_permission("sales.view")),
):
    return get_sales_products(
        db=db,
        business_id=current_business["id"],
        user_id=current_user["id"],
    )


@router.get("/reference/tax-display-setting")
def read_sales_tax_display_setting(
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(require_permission("sales.view")),
):
    return {
        "show_selling_price_with_tax": get_sales_tax_display_setting(
            db=db,
            business_id=current_business["id"],
            user_id=current_user["id"],
        )
    }


@router.get("/reference/customers")
def list_sales_customers(
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(require_permission("sales.view")),
):
    return get_sales_customers(
        db=db,
        business_id=current_business["id"],
        user_id=current_user["id"],
    )


@router.get("/reference/customer-name")
def lookup_previous_sale_customer_name(
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(require_permission("sales.view")),
    phone: str = Query(..., pattern=r"^[6-9][0-9]{9}$"),
):
    return get_previous_sale_customer_name(
        db=db,
        business_id=current_business["id"],
        user_id=current_user["id"],
        phone=phone,
    )


@router.get("/reference/warehouses")
def list_sales_warehouses(
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(require_permission("sales.view")),
):
    return get_sales_warehouses(
        db=db,
        business_id=current_business["id"],
        user_id=current_user["id"],
    )


@router.get("/reference/warehouse-stock")
def list_sales_warehouse_stock(
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(require_permission("sales.view")),
    branch_id: UUID | None = None,
):
    return get_sales_warehouse_stock(
        db=db,
        business_id=current_business["id"],
        user_id=current_user["id"],
        branch_id=branch_id,
    )


@router.get("/reference/payment-methods")
def list_sales_payment_methods(
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(require_permission("sales.view")),
):
    return get_sales_payment_methods(
        db=db,
        business_id=current_business["id"],
        user_id=current_user["id"],
    )

@router.get("/{sale_id}")
def read_sale_details(
    sale_id: UUID,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(require_permission("sales.view")),
    branch_id: UUID | None = None,
):
    can_view_profit = _can_view_sales_profit(
        db=db,
        user_id=current_user["id"],
        business_role=str(current_business.get("role_name", "")),
    )
    sale = get_sale_details(
        db=db,
        business_id=current_business["id"],
        user_id=current_user["id"],
        sale_id=sale_id,
        branch_id=branch_id,
        can_view_profit=can_view_profit,
    )

    if sale is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Sale not found",
        )

    return sale

@router.get("")
def list_sales(
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(require_permission("sales.view")),
    limit: int = 20,
    offset: int = 0,
    sale_status: str | None = None,
    branch_id: UUID | None = None,
):
    if limit < 1 or limit > 100:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Limit must be between 1 and 100",
        )

    if offset < 0:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Offset cannot be negative",
        )

    allowed_statuses = {
        "draft",
        "posted",
        "cancelled",
    }

    if sale_status is not None and sale_status not in allowed_statuses:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Invalid sale status",
        )

    result = get_sales_list(
        db=db,
        business_id=current_business["id"],
        user_id=current_user["id"],
        limit=limit,
        offset=offset,
        sale_status=sale_status,
        branch_id=branch_id,
    )

    return result


@router.post("/{sale_id}/post")
def post_sale_endpoint(
    sale_id: UUID,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(require_permission("sales.manage")),
    branch_id: UUID | None = None,
):
    result = post_sale(
        db=db,
        business_id=current_business["id"],
        user_id=current_user["id"],
        sale_id=sale_id,
        branch_id=branch_id,
    )

    return {
        "success": True,
        "message": "Sale posted successfully",
        "sale_id": str(result),
    }
