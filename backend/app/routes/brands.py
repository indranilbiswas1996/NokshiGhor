from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_user, get_db
from app.schemas.brand import (
    BrandCreateRequest,
    BrandListResponse,
    BrandResponse,
    BrandStatusRequest,
    BrandUpdateRequest,
)
from app.services import brand_service

router = APIRouter(tags=["Brands"])


@router.get(
    "/businesses/{business_id}/brands",
    response_model=BrandListResponse,
)
def get_business_brands(
    business_id: UUID,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
):
    return {
        "brands": brand_service.list_brands(
            db=db,
            actor_user_id=str(current_user["id"]),
            business_id=str(business_id),
        )
    }


@router.post(
    "/businesses/{business_id}/brands",
    response_model=BrandResponse,
    status_code=status.HTTP_201_CREATED,
)
def add_business_brand(
    business_id: UUID,
    payload: BrandCreateRequest,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
):
    return brand_service.create_brand(
        db=db,
        actor_user_id=str(current_user["id"]),
        business_id=str(business_id),
        brand_name=payload.brand_name,
    )


@router.patch(
    "/businesses/{business_id}/brands/{brand_id}",
    response_model=BrandResponse,
)
def edit_business_brand(
    business_id: UUID,
    brand_id: UUID,
    payload: BrandUpdateRequest,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
):
    return brand_service.update_brand(
        db=db,
        actor_user_id=str(current_user["id"]),
        business_id=str(business_id),
        brand_id=str(brand_id),
        brand_name=payload.brand_name,
    )


@router.patch(
    "/businesses/{business_id}/brands/{brand_id}/status",
    response_model=BrandResponse,
)
def update_business_brand_status(
    business_id: UUID,
    brand_id: UUID,
    payload: BrandStatusRequest,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
):
    return brand_service.set_brand_active(
        db=db,
        actor_user_id=str(current_user["id"]),
        business_id=str(business_id),
        brand_id=str(brand_id),
        is_active=payload.is_active,
    )
