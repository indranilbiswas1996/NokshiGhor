from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session
from sqlalchemy import text

from app.core.database import get_db
from app.core.dependencies import get_current_user, require_permission, require_tax_context
from app.schemas.tax import (
    TaxProfileVersionCreate,
    TaxProfileVersionResponse,
    BusinessTaxProfileVersionAssignmentCreate,
    BusinessTaxProfileVersionAssignmentStatusUpdate,
)
from app.schemas.tax import (
    TaxTypeCreate,
    TaxTypeResponse,
    TaxComponentCreate,
    TaxComponentResponse,
    TaxProfileCreate,
    TaxProfileResponse,
)
from app.services.tax_service import (
    create_tax_profile_version,
    get_tax_profile_version,
)
from app.services.tax_master_service import (
    create_tax_type,
    create_tax_component,
    create_tax_profile,
)
from app.services.tax_configuration_service import (
    list_tax_types,
    list_tax_components,
    list_tax_profiles,
    update_tax_type,
    update_tax_component,
    update_tax_profile,
    get_tax_settings,
    upsert_tax_settings,
    assign_product_tax,
    unassign_product_tax,
    preview_mapping,
    get_audit_history,
    create_schedule,
    cancel_schedule,
    list_schedules,
    get_assignment_history,
    list_product_tax_assignments,
    exclude_product_from_tax_mapping_rule_set,
    remove_tax_mapping_rule,
    get_mapping_history,
    get_tax_report,
    list_tax_mapping_data,
    list_tax_mapping_categories,
    schedule_tax_mapping_rule_set,
    cancel_tax_mapping_schedule,
    list_tax_profile_versions,
    set_tax_profile_version_status,
    list_global_tax_profile_versions,
    list_business_tax_profile_version_assignments,
    create_business_tax_profile_version_assignment,
    set_business_tax_profile_version_assignment_status,
)
from app.schemas.tax import (
    TaxTypeUpdate,
    TaxComponentUpdate,
    TaxProfileUpdate,
    BusinessTaxSettingsUpdate,
    ProductTaxAssignmentCreate,
    TaxMappingPreviewRequest,
    TaxScheduleCreate,
    TaxMappingRuleSetCreate,
    TaxMappingRuleCreate,
    TaxMappingProductRulesCreate,
    TaxMappingScheduleCreate,
    TaxProfileVersionStatusUpdate,
)


router = APIRouter(prefix="/tax", tags=["Tax"])


@router.post(
    "/profiles/{tax_profile_id}/versions",
    response_model=TaxProfileVersionResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_profile_version(
    tax_profile_id: UUID,
    payload: TaxProfileVersionCreate,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(require_tax_context("tax.manage")),
):
    version_data = create_tax_profile_version(
        db=db,
        user_id=current_user["id"],
        business_id=current_business["id"],
        tax_profile_id=tax_profile_id,
        version_number=payload.version_number,
        tax_type_id=payload.tax_type_id,
        calculation_mode=payload.calculation_mode,
        rounding_mode=payload.rounding_mode,
        rounding_precision=payload.rounding_precision,
        effective_from=payload.effective_from,
        effective_to=payload.effective_to,
        version_notes=payload.version_notes,
        inherit_previous_status=payload.inherit_previous_status,
        fresh_profile_code=payload.fresh_profile_code,
        components=[
            item.model_dump(mode="json")
            for item in payload.components
        ],
    )

    return version_data

@router.get(
    "/profiles/{tax_profile_id}/versions/{version_id}",
    response_model=TaxProfileVersionResponse,
    status_code=status.HTTP_200_OK,
)
def get_profile_version(
    tax_profile_id: UUID,
    version_id: UUID,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(require_tax_context("tax.view")),
):
    version_data = get_tax_profile_version(
        db=db,
        user_id=current_user["id"],
        business_id=current_business["id"],
        version_id=version_id,
    )

    if version_data is None:
        from fastapi import HTTPException

        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Tax profile version not found",
        )

    if str(version_data["tax_profile_id"]) != str(tax_profile_id):
        from fastapi import HTTPException

        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Tax profile version not found",
        )

    return version_data

@router.get("/profile-versions")
def read_tax_profile_versions(
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(require_tax_context("tax.view")),
):
    return {
        "items": list_tax_profile_versions(
            db, current_user["id"], current_business["id"]
        )
    }


@router.patch("/profile-versions/{version_id}/status")
def patch_tax_profile_version_status(
    version_id: UUID,
    payload: TaxProfileVersionStatusUpdate,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(require_tax_context("tax.manage")),
):
    return set_tax_profile_version_status(
        db,
        current_user["id"],
        current_business["id"],
        version_id,
        payload.is_active,
    )


@router.get("/profile-version-assignments/catalog")
def read_global_tax_profile_version_catalog(
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
):
    return {"items": list_global_tax_profile_versions(db, current_user["id"])}


@router.get("/profile-version-assignments")
def read_business_tax_profile_version_assignments(
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(require_tax_context("tax.assignment.view")),
):
    return {
        "items": list_business_tax_profile_version_assignments(
            db,
            current_user["id"],
            current_business["id"],
        )
    }


@router.post(
    "/profile-version-assignments",
    status_code=status.HTTP_201_CREATED,
)
def create_business_profile_version_assignment(
    payload: BusinessTaxProfileVersionAssignmentCreate,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(require_tax_context("tax.manage")),
):
    assignment_id = create_business_tax_profile_version_assignment(
        db,
        current_user["id"],
        current_business["id"],
        payload.source_business_id,
        payload.tax_profile_version_id,
    )
    return {"assignment_id": str(assignment_id)}


@router.patch("/profile-version-assignments/{assignment_id}/status")
def patch_business_profile_version_assignment_status(
    assignment_id: UUID,
    payload: BusinessTaxProfileVersionAssignmentStatusUpdate,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(require_tax_context("tax.manage")),
):
    return set_business_tax_profile_version_assignment_status(
        db,
        current_user["id"],
        current_business["id"],
        assignment_id,
        payload.is_active,
    )


@router.post(
    "/types",
    response_model=TaxTypeResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_tax_type_route(
    payload: TaxTypeCreate,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(require_tax_context("tax.manage")),
):
    record_id = create_tax_type(
        db=db,
        user_id=current_user["id"],
        business_id=current_business["id"],
        tax_code=payload.tax_code,
        tax_name=payload.tax_name,
        description=payload.description,
    )

    return {
        "id": record_id,
        "tax_code": payload.tax_code,
        "tax_name": payload.tax_name,
        "description": payload.description,
        "is_active": True,
    }


@router.post(
    "/components",
    response_model=TaxComponentResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_tax_component_route(
    payload: TaxComponentCreate,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(require_tax_context("tax.manage")),
):
    record_id = create_tax_component(
        db=db,
        user_id=current_user["id"],
        business_id=current_business["id"],
        component_code=payload.component_code,
        component_name=payload.component_name,
        jurisdiction_level=payload.jurisdiction_level,
        description=payload.description,
    )

    update_tax_component(
        db=db,
        user_id=current_user["id"],
        business_id=current_business["id"],
        record_id=record_id,
        payload=payload.model_copy(update={"is_active": True}),
    )

    return {
        "id": record_id,
        "component_code": payload.component_code,
        "component_name": payload.component_name,
        "jurisdiction_level": payload.jurisdiction_level,
        "description": payload.description,
        "is_active": True,
    }


@router.post(
    "/profiles",
    response_model=TaxProfileResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_tax_profile_route(
    payload: TaxProfileCreate,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(require_tax_context("tax.manage")),
):
    record_id = create_tax_profile(
        db=db,
        user_id=current_user["id"],
        business_id=current_business["id"],
        tax_type_id=payload.tax_type_id,
        profile_code=payload.profile_code,
        description=payload.description,
        total_rate=payload.total_rate,
    )

    return {
        "id": record_id,
        "profile_code": payload.profile_code,
        "profile_name": payload.profile_code,
        "description": payload.description,
        "tax_type_id": payload.tax_type_id,
        "total_rate": payload.total_rate,
        "is_active": True,
    }


@router.get("/types")
def read_tax_types(db: Annotated[Session, Depends(get_db)], current_user=Depends(get_current_user), current_business=Depends(require_tax_context("tax.view"))):
    return {"items": list_tax_types(db, current_user["id"], current_business["id"]), "total_count": None}


@router.get("/components")
def read_tax_components(db: Annotated[Session, Depends(get_db)], current_user=Depends(get_current_user), current_business=Depends(require_tax_context("tax.view"))):
    return {"items": list_tax_components(db, current_user["id"], current_business["id"]), "total_count": None}


@router.get("/profiles")
def read_tax_profiles(db: Annotated[Session, Depends(get_db)], current_user=Depends(get_current_user), current_business=Depends(require_tax_context("tax.view"))):
    return {"items": list_tax_profiles(db, current_user["id"], current_business["id"]), "total_count": None}


@router.patch("/types/{record_id}")
def patch_tax_type(record_id: UUID, payload: TaxTypeUpdate, db: Annotated[Session, Depends(get_db)], current_user=Depends(get_current_user), current_business=Depends(require_tax_context("tax.manage"))):
    return update_tax_type(db, current_user["id"], current_business["id"], record_id, payload)


@router.patch("/components/{record_id}")
def patch_tax_component(record_id: UUID, payload: TaxComponentUpdate, db: Annotated[Session, Depends(get_db)], current_user=Depends(get_current_user), current_business=Depends(require_tax_context("tax.manage"))):
    return update_tax_component(db, current_user["id"], current_business["id"], record_id, payload)


@router.patch("/components/{record_id}/status")
def set_tax_component_status(record_id: UUID, payload: dict, db: Annotated[Session, Depends(get_db)], current_user=Depends(get_current_user), current_business=Depends(require_tax_context("tax.manage"))):
    if "is_active" not in payload or not isinstance(payload["is_active"], bool):
        from fastapi import HTTPException
        raise HTTPException(status_code=422, detail="is_active must be a boolean")

    result = db.execute(
        text("""
            SELECT public.fn_set_tax_component_status(
                CAST(:u AS UUID), CAST(:b AS UUID),
                CAST(:component_id AS UUID), CAST(:is_active AS BOOLEAN)
            )
        """),
        {
            "u": str(current_user["id"]),
            "b": str(current_business["id"]),
            "component_id": str(record_id),
            "is_active": payload["is_active"],
        },
    ).scalar_one()
    db.commit()
    return result


@router.patch("/profiles/{record_id}")
def patch_tax_profile(record_id: UUID, payload: TaxProfileUpdate, db: Annotated[Session, Depends(get_db)], current_user=Depends(get_current_user), current_business=Depends(require_tax_context("tax.manage"))):
    return update_tax_profile(db, current_user["id"], current_business["id"], record_id, payload)


@router.get("/settings")
def read_tax_settings(db: Annotated[Session, Depends(get_db)], current_user=Depends(get_current_user), current_business=Depends(require_tax_context("tax.view"))):
    return get_tax_settings(db, current_user["id"], current_business["id"])


@router.put("/settings")
def save_tax_settings(payload: BusinessTaxSettingsUpdate, db: Annotated[Session, Depends(get_db)], current_user=Depends(get_current_user), current_business=Depends(require_tax_context("tax.manage"))):
    return upsert_tax_settings(db, current_user["id"], current_business["id"], payload)


@router.post("/product-assignments")
def create_product_tax_assignment(payload: ProductTaxAssignmentCreate, db: Annotated[Session, Depends(get_db)], current_user=Depends(get_current_user), current_business=Depends(require_tax_context("tax.assignment.view"))):
    return {"assignment_id": str(assign_product_tax(db, current_user["id"], current_business["id"], payload))}


@router.delete("/product-assignments/{product_id}")
def delete_product_tax_assignment(
    product_id: UUID,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(require_tax_context("tax.assignment.view")),
):
    return {
        "unassigned": unassign_product_tax(
            db,
            current_user["id"],
            current_business["id"],
            product_id,
        )
    }


@router.get("/product-assignments")
def read_product_tax_assignments(
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(require_tax_context("tax.assignment.view")),
):
    return {
        "items": list_product_tax_assignments(
            db,
            current_user["id"],
            current_business["id"],
        )
    }


@router.post("/mapping/rule-sets", status_code=status.HTTP_201_CREATED)
def create_tax_mapping_rule_set(payload: TaxMappingRuleSetCreate, db: Annotated[Session, Depends(get_db)], current_user=Depends(get_current_user), current_business=Depends(require_tax_context("tax.manage"))):
    from sqlalchemy import text
    result = db.execute(text("""
        SELECT public.fn_create_tax_mapping_rule_set(
            CAST(:u AS UUID), CAST(:b AS UUID), :code, :version, :override_allowed,
            :conflict_policy, CAST(:effective_from AS TIMESTAMPTZ), CAST(:effective_to AS TIMESTAMPTZ))
    """), {
        "u": str(current_user["id"]), "b": str(current_business["id"]), "code": payload.rule_set_code,
        "version": payload.version_number, "override_allowed": payload.manual_override_allowed,
        "conflict_policy": payload.conflict_policy,
        "effective_from": payload.effective_from.isoformat() if payload.effective_from else None,
        "effective_to": payload.effective_to.isoformat() if payload.effective_to else None,
    }).scalar_one()
    db.commit()
    return {"rule_set_id": str(result)}


@router.get("/mapping/rule-sets")
def read_tax_mapping_data(
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(require_tax_context("tax.view")),
):
    return list_tax_mapping_data(db, current_user["id"], current_business["id"])


@router.get("/mapping/categories")
def read_tax_mapping_categories(
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(require_tax_context("tax.view")),
):
    return {"items": list_tax_mapping_categories(db, current_user["id"], current_business["id"])}


@router.post("/mapping/rules", status_code=status.HTTP_201_CREATED)
def create_tax_mapping_rule(payload: TaxMappingRuleCreate, db: Annotated[Session, Depends(get_db)], current_user=Depends(get_current_user), current_business=Depends(require_tax_context("tax.manage"))):
    from sqlalchemy import text
    result = db.execute(text("""
        SELECT public.fn_create_tax_mapping_rule(
            CAST(:u AS UUID), CAST(:b AS UUID), CAST(:rule_set_id AS UUID),
            CAST(:profile_version_id AS UUID), :scope, CAST(:product_id AS UUID),
            :hsn_sac_code, CAST(:category_id AS UUID))
    """), {
        "u": str(current_user["id"]), "b": str(current_business["id"]),
        "rule_set_id": str(payload.rule_set_id), "profile_version_id": str(payload.tax_profile_version_id),
        "scope": payload.match_scope, "product_id": str(payload.product_id) if payload.product_id else None,
        "hsn_sac_code": payload.hsn_sac_code, "category_id": str(payload.category_id) if payload.category_id else None,
    }).scalar_one()
    db.commit()
    return {"mapping_rule_id": str(result)}


@router.delete("/mapping/rules/{rule_id}")
def remove_tax_mapping_rule_route(
    rule_id: UUID,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(require_tax_context("tax.manage")),
):
    removed = remove_tax_mapping_rule(
        db,
        current_user["id"],
        current_business["id"],
        rule_id,
    )
    return {"removed": removed}


@router.post("/mapping/rules/products", status_code=status.HTTP_201_CREATED)
def create_tax_mapping_product_rules(
    payload: TaxMappingProductRulesCreate,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(require_tax_context("tax.manage")),
):
    rule_ids = []
    for product_id in payload.product_ids:
        result = db.execute(text("""
            SELECT public.fn_create_tax_mapping_rule(
                CAST(:u AS UUID), CAST(:b AS UUID), CAST(:rule_set_id AS UUID),
                CAST(:profile_version_id AS UUID), 'product', CAST(:product_id AS UUID),
                NULL, NULL)
        """), {
            "u": str(current_user["id"]),
            "b": str(current_business["id"]),
            "rule_set_id": str(payload.rule_set_id),
            "profile_version_id": str(payload.tax_profile_version_id),
            "product_id": str(product_id),
        }).scalar_one()
        rule_ids.append(str(result))
    db.commit()
    return {"mapping_rule_ids": rule_ids}


@router.delete("/mapping/rule-sets/{rule_set_id}/products/{product_id}")
def exclude_product_from_tax_mapping_rule_set_route(
    rule_set_id: UUID,
    product_id: UUID,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(require_tax_context("tax.manage")),
):
    excluded = exclude_product_from_tax_mapping_rule_set(
        db,
        current_user["id"],
        current_business["id"],
        rule_set_id,
        product_id,
    )
    return {"excluded": excluded}


@router.post("/mapping/preview")
def preview_tax_mapping(payload: TaxMappingPreviewRequest, db: Annotated[Session, Depends(get_db)], current_user=Depends(get_current_user), current_business=Depends(require_tax_context("tax.view"))):
    return preview_mapping(db, current_user["id"], current_business["id"], payload)


@router.post("/mapping/rule-sets/{rule_set_id}/schedule", status_code=status.HTTP_201_CREATED)
def schedule_tax_mapping_rule_set_route(
    rule_set_id: UUID,
    payload: TaxMappingScheduleCreate,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(require_tax_context("tax.manage")),
):
    schedule_id = schedule_tax_mapping_rule_set(
        db,
        current_user["id"],
        current_business["id"],
        rule_set_id,
        payload.effective_at,
    )
    return {"schedule_id": str(schedule_id)}


@router.post("/mapping/schedules/{schedule_id}/cancel")
def cancel_tax_mapping_schedule_route(
    schedule_id: UUID,
    db: Annotated[Session, Depends(get_db)],
    current_user=Depends(get_current_user),
    current_business=Depends(require_tax_context("tax.manage")),
):
    return cancel_tax_mapping_schedule(
        db,
        current_user["id"],
        current_business["id"],
        schedule_id,
    )


@router.get("/audit")
def read_tax_audit(limit: int = 100, db: Annotated[Session, Depends(get_db)] = None, current_user=Depends(get_current_user), current_business=Depends(require_tax_context("tax.view"))):
    if limit < 1 or limit > 500:
        from fastapi import HTTPException
        raise HTTPException(status_code=422, detail="Limit must be between 1 and 500")
    return {"items": get_audit_history(db, current_user["id"], current_business["id"], limit)}


@router.post("/schedules", status_code=status.HTTP_201_CREATED)
def create_tax_schedule(payload: TaxScheduleCreate, db: Annotated[Session, Depends(get_db)], current_user=Depends(get_current_user), current_business=Depends(require_tax_context("tax.manage"))):
    return {"schedule_id": str(create_schedule(db, current_user["id"], current_business["id"], payload))}


@router.post("/schedules/{schedule_id}/cancel")
def cancel_tax_schedule(schedule_id: UUID, db: Annotated[Session, Depends(get_db)], current_user=Depends(get_current_user), current_business=Depends(require_tax_context("tax.manage"))):
    return cancel_schedule(db, current_user["id"], current_business["id"], schedule_id)


@router.get("/schedules")
def read_tax_schedules(db: Annotated[Session, Depends(get_db)], current_user=Depends(get_current_user), current_business=Depends(require_tax_context("tax.view"))):
    return {"items": list_schedules(db, current_user["id"], current_business["id"])}


@router.get("/assignment-history")
def read_assignment_history(product_id: UUID | None = None, db: Annotated[Session, Depends(get_db)] = None, current_user=Depends(get_current_user), current_business=Depends(require_tax_context("tax.view"))):
    return {"items": get_assignment_history(db, current_user["id"], current_business["id"], product_id)}


@router.get("/mapping-history")
def read_mapping_history(db: Annotated[Session, Depends(get_db)], current_user=Depends(get_current_user), current_business=Depends(require_tax_context("tax.view"))):
    return {"items": get_mapping_history(db, current_user["id"], current_business["id"])}


@router.get("/reports/sales")
def read_tax_sales_report(branch_id: UUID | None = None, db: Annotated[Session, Depends(get_db)] = None, current_user=Depends(get_current_user), current_business=Depends(require_tax_context("tax.view"))):
    return get_tax_report(db, current_user["id"], current_business["id"], branch_id)