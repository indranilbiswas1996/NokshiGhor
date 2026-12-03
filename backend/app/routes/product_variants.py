from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_business, get_current_user, get_db
from app.schemas.product_variant import (
    ProductVariantAssignmentListResponse,
    ProductVariantAssignmentRequest,
    ProductVariantAssignmentResponse,
    ProductVariantCreateRequest,
    ProductVariantListResponse,
    ProductVariantOptionCreateRequest,
    ProductVariantOptionResponse,
    ProductVariantOptionStatusRequest,
    ProductVariantOptionUpdateRequest,
    ProductVariantResponse,
    ProductVariantStatusRequest,
    ProductVariantUpdateRequest,
)
from app.services import product_variant_service

router = APIRouter(tags=["Product Variants"])


@router.get("/product-variants", response_model=ProductVariantListResponse)
def get_active_product_variants(
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(get_current_business),
):
    return {
        "variants": product_variant_service.list_active_variants(
            db=db,
            actor_user_id=str(current_user["id"]),
            business_id=str(current_business["id"]),
        )
    }


@router.get("/super-admin/product-variants", response_model=ProductVariantListResponse)
def get_product_variants_for_management(
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
):
    return {
        "variants": product_variant_service.list_managed_variants(
            db=db,
            actor_user_id=str(current_user["id"]),
        )
    }


@router.post(
    "/super-admin/product-variants",
    response_model=ProductVariantResponse,
    status_code=201,
)
def add_product_variant(
    payload: ProductVariantCreateRequest,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
):
    return {
        **product_variant_service.create_variant(
            db=db,
            actor_user_id=str(current_user["id"]),
            variant_name=payload.variant_name,
        ),
        "options": [],
    }


@router.patch(
    "/super-admin/product-variants/{variant_id}",
    response_model=ProductVariantResponse,
)
def edit_product_variant(
    variant_id: UUID,
    payload: ProductVariantUpdateRequest,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
):
    return {
        **product_variant_service.update_variant(
            db=db,
            actor_user_id=str(current_user["id"]),
            variant_id=str(variant_id),
            variant_name=payload.variant_name,
        ),
        "options": [],
    }


@router.patch(
    "/super-admin/product-variants/{variant_id}/status",
    response_model=ProductVariantResponse,
)
def update_product_variant_status(
    variant_id: UUID,
    payload: ProductVariantStatusRequest,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
):
    return {
        **product_variant_service.set_variant_active(
            db=db,
            actor_user_id=str(current_user["id"]),
            variant_id=str(variant_id),
            is_active=payload.is_active,
        ),
        "options": [],
    }


@router.post(
    "/super-admin/product-variants/{variant_id}/options",
    response_model=ProductVariantOptionResponse,
    status_code=201,
)
def add_product_variant_option(
    variant_id: UUID,
    payload: ProductVariantOptionCreateRequest,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
):
    return product_variant_service.create_option(
        db=db,
        actor_user_id=str(current_user["id"]),
        variant_id=str(variant_id),
        option_name=payload.option_name,
    )


@router.patch(
    "/super-admin/product-variant-options/{option_id}",
    response_model=ProductVariantOptionResponse,
)
def edit_product_variant_option(
    option_id: UUID,
    payload: ProductVariantOptionUpdateRequest,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
):
    return product_variant_service.update_option(
        db=db,
        actor_user_id=str(current_user["id"]),
        option_id=str(option_id),
        option_name=payload.option_name,
    )


@router.patch(
    "/super-admin/product-variant-options/{option_id}/status",
    response_model=ProductVariantOptionResponse,
)
def update_product_variant_option_status(
    option_id: UUID,
    payload: ProductVariantOptionStatusRequest,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
):
    return product_variant_service.set_option_active(
        db=db,
        actor_user_id=str(current_user["id"]),
        option_id=str(option_id),
        is_active=payload.is_active,
    )


@router.get(
    "/super-admin/product-variants/business-assignments/{business_id}",
    response_model=ProductVariantAssignmentListResponse,
)
def get_business_product_variant_assignments(
    business_id: UUID,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
):
    return {
        "variants": product_variant_service.list_business_assignments(
            db=db,
            actor_user_id=str(current_user["id"]),
            business_id=str(business_id),
        )
    }


@router.put(
    "/super-admin/product-variants/business-assignments/{business_id}/{variant_id}",
    response_model=ProductVariantAssignmentResponse,
)
def set_business_product_variant_assignment(
    business_id: UUID,
    variant_id: UUID,
    payload: ProductVariantAssignmentRequest,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
):
    return product_variant_service.set_business_assignment(
        db=db,
        actor_user_id=str(current_user["id"]),
        business_id=str(business_id),
        variant_id=str(variant_id),
        is_assigned=payload.is_assigned,
    )
