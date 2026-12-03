from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_user, get_db
from app.schemas.super_admin import (
    SuperAdminBusinessCreateRequest,
    SuperAdminBusinessListResponse,
    SuperAdminBusinessResponse,
    SuperAdminBusinessStatusRequest,
    SuperAdminBusinessTypeAdminListResponse,
    SuperAdminBusinessTypeAdminResponse,
    SuperAdminBusinessTypeCreateRequest,
    SuperAdminBusinessTypeListResponse,
    SuperAdminBusinessTypeStatusRequest,
    SuperAdminBusinessTypeUpdateRequest,
    SuperAdminOwnerCreateRequest,
    SuperAdminOwnerCreateResponse,
    SuperAdminOwnerEmailLookupRequest,
    SuperAdminOwnerEmailLookupResponse,
)
from app.services import super_admin_service

router = APIRouter(prefix="/super-admin", tags=["Super Admin"])


@router.get("/businesses", response_model=SuperAdminBusinessListResponse)
def get_businesses(
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
):
    return {
        "businesses": super_admin_service.list_businesses(
            db=db,
            actor_user_id=str(current_user["id"]),
        )
    }


@router.get("/business-types", response_model=SuperAdminBusinessTypeListResponse)
def get_business_types(
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
):
    return {
        "business_types": super_admin_service.list_business_types(
            db=db,
            actor_user_id=str(current_user["id"]),
        )
    }


@router.get(
    "/business-types/manage",
    response_model=SuperAdminBusinessTypeAdminListResponse,
)
def get_business_types_for_management(
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
):
    return {
        "business_types": super_admin_service.list_business_types_for_management(
            db=db,
            actor_user_id=str(current_user["id"]),
        )
    }


@router.post(
    "/business-types/manage",
    response_model=SuperAdminBusinessTypeAdminResponse,
    status_code=201,
)
def add_business_type(
    payload: SuperAdminBusinessTypeCreateRequest,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
):
    return super_admin_service.create_business_type(
        db=db,
        actor_user_id=str(current_user["id"]),
        code=payload.code,
        name=payload.name,
    )


@router.patch(
    "/business-types/manage/{code}",
    response_model=SuperAdminBusinessTypeAdminResponse,
)
def edit_business_type(
    code: str,
    payload: SuperAdminBusinessTypeUpdateRequest,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
):
    return super_admin_service.update_business_type(
        db=db,
        actor_user_id=str(current_user["id"]),
        code=code,
        name=payload.name,
    )


@router.patch(
    "/business-types/manage/{code}/status",
    response_model=SuperAdminBusinessTypeAdminResponse,
)
def update_business_type_status(
    code: str,
    payload: SuperAdminBusinessTypeStatusRequest,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
):
    return super_admin_service.set_business_type_active(
        db=db,
        actor_user_id=str(current_user["id"]),
        code=code,
        is_active=payload.is_active,
    )


@router.post("/businesses", response_model=SuperAdminBusinessResponse, status_code=201)
def add_business(
    payload: SuperAdminBusinessCreateRequest,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
):
    return super_admin_service.create_business(
        db=db,
        actor_user_id=str(current_user["id"]),
        business_name=payload.business_name,
        business_type=payload.business_type,
    )


@router.post(
    "/businesses/{business_id}/owners",
    response_model=SuperAdminOwnerCreateResponse,
    status_code=201,
)
def add_business_owner(
    business_id: UUID,
    payload: SuperAdminOwnerCreateRequest,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
):
    return super_admin_service.create_business_owner(
        db=db,
        actor_user_id=str(current_user["id"]),
        business_id=str(business_id),
        payload=payload,
    )


@router.post(
    "/owners/email-lookup",
    response_model=SuperAdminOwnerEmailLookupResponse,
)
def lookup_owner_email(
    payload: SuperAdminOwnerEmailLookupRequest,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
):
    return super_admin_service.lookup_owner_email(
        db=db,
        actor_user_id=str(current_user["id"]),
        email=payload.email,
    )


@router.patch("/businesses/{business_id}/status", response_model=SuperAdminBusinessResponse)
def update_business_status(
    business_id: UUID,
    payload: SuperAdminBusinessStatusRequest,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
):
    return super_admin_service.set_business_status(
        db=db,
        actor_user_id=str(current_user["id"]),
        business_id=str(business_id),
        new_status=payload.status,
    )
