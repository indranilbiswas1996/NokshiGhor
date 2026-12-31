from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, status
from fastapi.encoders import jsonable_encoder
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_user, get_db, require_module_access
from app.schemas.product import (
    ProductListResponse,
    ProductImageCreateRequest,
    ProductImageListResponse,
    ProductImageResponse,
    ProductRequest,
    ProductResponse,
    ProductStatusRequest,
)
from app.services import product_service

router = APIRouter(
    tags=["Products"],
    dependencies=[Depends(require_module_access("products"))],
)


@router.get(
    "/businesses/{business_id}/products",
    response_model=ProductListResponse,
)
def get_business_products(
    business_id: UUID,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
):
    return {
        "products": product_service.list_products(
            db=db,
            actor_user_id=str(current_user["id"]),
            business_id=str(business_id),
        )
    }


@router.get("/businesses/{business_id}/product-units")
def get_business_product_units(
    business_id: UUID,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
):
    return {
        "units": product_service.list_units(
            db=db,
            actor_user_id=str(current_user["id"]),
            business_id=str(business_id),
        )
    }


@router.post(
    "/businesses/{business_id}/products",
    response_model=ProductResponse,
    status_code=status.HTTP_201_CREATED,
)
def add_business_product(
    business_id: UUID,
    payload: ProductRequest,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
):
    return product_service.create_product(
        db=db,
        actor_user_id=str(current_user["id"]),
        business_id=str(business_id),
        payload=jsonable_encoder(payload),
    )


@router.patch(
    "/businesses/{business_id}/products/{product_id}",
    response_model=ProductResponse,
)
def edit_business_product(
    business_id: UUID,
    product_id: UUID,
    payload: ProductRequest,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
):
    return product_service.update_product(
        db=db,
        actor_user_id=str(current_user["id"]),
        business_id=str(business_id),
        product_id=str(product_id),
        payload=jsonable_encoder(payload),
    )


@router.patch(
    "/businesses/{business_id}/products/{product_id}/status",
    response_model=ProductResponse,
)
def update_business_product_status(
    business_id: UUID,
    product_id: UUID,
    payload: ProductStatusRequest,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
):
    return product_service.set_product_active(
        db=db,
        actor_user_id=str(current_user["id"]),
        business_id=str(business_id),
        product_id=str(product_id),
        is_active=payload.is_active,
    )


@router.get(
    "/businesses/{business_id}/products/{product_id}/images",
    response_model=ProductImageListResponse,
)
def get_business_product_images(
    business_id: UUID,
    product_id: UUID,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
):
    return {
        "images": product_service.list_product_images(
            db=db,
            actor_user_id=str(current_user["id"]),
            business_id=str(business_id),
            product_id=str(product_id),
        )
    }


@router.post(
    "/businesses/{business_id}/products/{product_id}/images",
    response_model=ProductImageResponse,
    status_code=status.HTTP_201_CREATED,
)
def add_business_product_image(
    business_id: UUID,
    product_id: UUID,
    payload: ProductImageCreateRequest,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
):
    return product_service.add_product_image(
        db=db,
        actor_user_id=str(current_user["id"]),
        business_id=str(business_id),
        product_id=str(product_id),
        image_url=payload.image_url,
        alt_text=payload.alt_text,
    )


@router.patch(
    "/businesses/{business_id}/products/{product_id}/images/{image_id}/primary",
    response_model=ProductImageResponse,
)
def set_business_product_image_primary(
    business_id: UUID,
    product_id: UUID,
    image_id: UUID,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
):
    return product_service.set_product_image_primary(
        db=db,
        actor_user_id=str(current_user["id"]),
        business_id=str(business_id),
        product_id=str(product_id),
        image_id=str(image_id),
    )


@router.delete(
    "/businesses/{business_id}/products/{product_id}/images/{image_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_business_product_image(
    business_id: UUID,
    product_id: UUID,
    image_id: UUID,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
):
    product_service.delete_product_image(
        db=db,
        actor_user_id=str(current_user["id"]),
        business_id=str(business_id),
        product_id=str(product_id),
        image_id=str(image_id),
    )
