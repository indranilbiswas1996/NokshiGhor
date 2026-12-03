from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_business, get_current_user, get_db
from app.schemas.category import (
    CategoryAssignmentListResponse,
    CategoryAssignmentRequest,
    CategoryAssignmentResponse,
    CategoryCreateRequest,
    CategoryListResponse,
    CategoryResponse,
    CategoryStatusRequest,
    CategoryUpdateRequest,
    SubcategoryCreateRequest,
    SubcategoryResponse,
    SubcategoryStatusRequest,
    SubcategoryUpdateRequest,
)
from app.services import category_service

router = APIRouter(tags=["Categories"])


@router.get("/categories", response_model=CategoryListResponse)
def get_active_categories(
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(get_current_business),
):
    return {
        "categories": category_service.list_active_categories(
            db=db,
            actor_user_id=str(current_user["id"]),
            business_id=str(current_business["id"]),
        )
    }


@router.get(
    "/super-admin/categories",
    response_model=CategoryListResponse,
)
def get_categories_for_management(
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
):
    return {
        "categories": category_service.list_managed_categories(
            db=db,
            actor_user_id=str(current_user["id"]),
        )
    }


@router.post(
    "/super-admin/categories",
    response_model=CategoryResponse,
    status_code=201,
)
def add_category(
    payload: CategoryCreateRequest,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
):
    result = category_service.create_category(
        db=db,
        actor_user_id=str(current_user["id"]),
        category_code=payload.category_code,
        category_name=payload.category_name,
    )
    return {**result, "subcategories": []}


@router.patch(
    "/super-admin/categories/{category_id}",
    response_model=CategoryResponse,
)
def edit_category(
    category_id: UUID,
    payload: CategoryUpdateRequest,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
):
    result = category_service.update_category(
        db=db,
        actor_user_id=str(current_user["id"]),
        category_id=str(category_id),
        category_code=payload.category_code,
        category_name=payload.category_name,
    )
    return {**result, "subcategories": []}


@router.patch(
    "/super-admin/categories/{category_id}/status",
    response_model=CategoryResponse,
)
def update_category_status(
    category_id: UUID,
    payload: CategoryStatusRequest,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
):
    result = category_service.set_category_active(
        db=db,
        actor_user_id=str(current_user["id"]),
        category_id=str(category_id),
        is_active=payload.is_active,
    )
    return {**result, "subcategories": []}


@router.post(
    "/super-admin/categories/{category_id}/subcategories",
    response_model=SubcategoryResponse,
    status_code=201,
)
def add_subcategory(
    category_id: UUID,
    payload: SubcategoryCreateRequest,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
):
    return category_service.create_subcategory(
        db=db,
        actor_user_id=str(current_user["id"]),
        category_id=str(category_id),
        subcategory_code=payload.subcategory_code,
        subcategory_name=payload.subcategory_name,
    )


@router.patch(
    "/super-admin/subcategories/{subcategory_id}",
    response_model=SubcategoryResponse,
)
def edit_subcategory(
    subcategory_id: UUID,
    payload: SubcategoryUpdateRequest,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
):
    return category_service.update_subcategory(
        db=db,
        actor_user_id=str(current_user["id"]),
        subcategory_id=str(subcategory_id),
        subcategory_code=payload.subcategory_code,
        subcategory_name=payload.subcategory_name,
    )


@router.patch(
    "/super-admin/subcategories/{subcategory_id}/status",
    response_model=SubcategoryResponse,
)
def update_subcategory_status(
    subcategory_id: UUID,
    payload: SubcategoryStatusRequest,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
):
    return category_service.set_subcategory_active(
        db=db,
        actor_user_id=str(current_user["id"]),
        subcategory_id=str(subcategory_id),
        is_active=payload.is_active,
    )


@router.get(
    "/super-admin/categories/business-assignments/{business_id}",
    response_model=CategoryAssignmentListResponse,
)
def get_business_category_assignments(
    business_id: UUID,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
):
    return {
        "categories": category_service.list_business_category_assignments(
            db=db,
            actor_user_id=str(current_user["id"]),
            business_id=str(business_id),
        )
    }


@router.put(
    "/super-admin/categories/business-assignments/{business_id}/{category_id}",
    response_model=CategoryAssignmentResponse,
)
def set_business_category_assignment(
    business_id: UUID,
    category_id: UUID,
    payload: CategoryAssignmentRequest,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
):
    return category_service.set_business_category_assignment(
        db=db,
        actor_user_id=str(current_user["id"]),
        business_id=str(business_id),
        category_id=str(category_id),
        is_assigned=payload.is_assigned,
    )
