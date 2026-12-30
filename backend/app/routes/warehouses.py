from uuid import UUID

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_business, get_current_user, get_db
from app.schemas.warehouse import (
    WarehouseCreateRequest,
    WarehouseListResponse,
    WarehouseMutationResponse,
    WarehouseStatusUpdateRequest,
    WarehouseUpdateRequest,
)
from app.services import warehouse_service

router = APIRouter(prefix="/warehouses", tags=["Warehouses"])


@router.get("", response_model=WarehouseListResponse)
def list_warehouses(
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
    current_business=Depends(get_current_business),
):
    return {
        "warehouses": warehouse_service.get_warehouses(
            db=db,
            business_id=str(current_business["id"]),
            actor_user_id=str(current_user["id"]),
        )
    }


@router.post(
    "",
    response_model=WarehouseMutationResponse,
    status_code=status.HTTP_201_CREATED,
)
def add_warehouse(
    payload: WarehouseCreateRequest,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
    current_business=Depends(get_current_business),
):
    return {
        "warehouse": warehouse_service.create_warehouse(
            db=db,
            business_id=str(current_business["id"]),
            actor_user_id=str(current_user["id"]),
            payload=payload,
        )
    }


@router.put("/{warehouse_id}", response_model=WarehouseMutationResponse)
def edit_warehouse(
    warehouse_id: UUID,
    payload: WarehouseUpdateRequest,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
    current_business=Depends(get_current_business),
):
    return {
        "warehouse": warehouse_service.update_warehouse(
            db=db,
            business_id=str(current_business["id"]),
            actor_user_id=str(current_user["id"]),
            warehouse_id=str(warehouse_id),
            payload=payload,
        )
    }


@router.patch(
    "/{warehouse_id}/status",
    response_model=WarehouseMutationResponse,
)
def update_warehouse_status(
    warehouse_id: UUID,
    payload: WarehouseStatusUpdateRequest,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
    current_business=Depends(get_current_business),
):
    return {
        "warehouse": warehouse_service.set_warehouse_status(
            db=db,
            business_id=str(current_business["id"]),
            actor_user_id=str(current_user["id"]),
            warehouse_id=str(warehouse_id),
            is_active=payload.is_active,
        )
    }


@router.patch("/{warehouse_id}/default", response_model=WarehouseMutationResponse)
def update_default_warehouse(
    warehouse_id: UUID,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
    current_business=Depends(get_current_business),
):
    return {
        "warehouse": warehouse_service.set_default_warehouse(
            db=db,
            business_id=str(current_business["id"]),
            actor_user_id=str(current_user["id"]),
            warehouse_id=str(warehouse_id),
        )
    }
