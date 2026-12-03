from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_business, get_current_user, get_db
from app.schemas.product_unit import (
    ProductUnitCreateRequest,
    ProductUnitListResponse,
    ProductUnitResponse,
    ProductUnitStatusRequest,
    ProductUnitUpdateRequest,
)
from app.services import product_unit_service

router = APIRouter(tags=["Product Units"])


@router.get("/product-units", response_model=ProductUnitListResponse)
def get_active_product_units(
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(get_current_business),
):
    return {
        "units": product_unit_service.list_active_product_units(
            db=db,
            actor_user_id=str(current_user["id"]),
            business_id=str(current_business["id"]),
        )
    }


@router.get(
    "/super-admin/product-units",
    response_model=ProductUnitListResponse,
)
def get_product_units_for_management(
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
):
    return {
        "units": product_unit_service.list_managed_product_units(
            db=db,
            actor_user_id=str(current_user["id"]),
        )
    }


@router.post(
    "/super-admin/product-units",
    response_model=ProductUnitResponse,
    status_code=status.HTTP_201_CREATED,
)
def add_product_unit(
    payload: ProductUnitCreateRequest,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
):
    return product_unit_service.create_product_unit(
        db=db,
        actor_user_id=str(current_user["id"]),
        unit_code=payload.unit_code,
        unit_name=payload.unit_name,
        unit_symbol=payload.unit_symbol,
        decimal_places=payload.decimal_places,
    )


@router.patch(
    "/super-admin/product-units/{unit_id}",
    response_model=ProductUnitResponse,
)
def edit_product_unit(
    unit_id: UUID,
    payload: ProductUnitUpdateRequest,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
):
    return product_unit_service.update_product_unit(
        db=db,
        actor_user_id=str(current_user["id"]),
        unit_id=str(unit_id),
        unit_name=payload.unit_name,
        unit_symbol=payload.unit_symbol,
        decimal_places=payload.decimal_places,
    )


@router.patch(
    "/super-admin/product-units/{unit_id}/status",
    response_model=ProductUnitResponse,
)
def update_product_unit_status(
    unit_id: UUID,
    payload: ProductUnitStatusRequest,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
):
    return product_unit_service.set_product_unit_active(
        db=db,
        actor_user_id=str(current_user["id"]),
        unit_id=str(unit_id),
        is_active=payload.is_active,
    )
