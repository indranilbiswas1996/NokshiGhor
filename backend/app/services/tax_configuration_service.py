import json
import logging
from decimal import Decimal
from datetime import datetime
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session


logger = logging.getLogger(__name__)


def _execute(db: Session, statement: str, params: dict):
    try:
        return db.execute(text(statement), params)
    except SQLAlchemyError as exc:
        db.rollback()
        sqlstate = getattr(getattr(exc, "orig", None), "sqlstate", None)
        message = str(getattr(getattr(exc, "orig", None), "pgerror", exc))
        if sqlstate == "42501":
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Tax access denied") from exc
        if "only the latest tax profile version can be active" in message.lower():
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Only the latest version can be active") from exc
        if "not found" in message.lower() or "inactive" in message.lower():
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=message) from exc
        if sqlstate == "P0001":
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=message) from exc
        if "duplicate" in message.lower() or "unique" in message.lower():
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="A duplicate tax record already exists") from exc
        logger.exception("Tax configuration database operation failed")
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Tax configuration service unavailable") from exc


def list_tax_types(db: Session, user_id: UUID, business_id: UUID):
    return _execute(db, "SELECT public.fn_list_tax_types(CAST(:u AS UUID), CAST(:b AS UUID))", {"u": str(user_id), "b": str(business_id)}).scalar()


def list_tax_components(db: Session, user_id: UUID, business_id: UUID):
    return _execute(db, "SELECT public.fn_list_tax_components(CAST(:u AS UUID), CAST(:b AS UUID))", {"u": str(user_id), "b": str(business_id)}).scalar()


def list_tax_profiles(db: Session, user_id: UUID, business_id: UUID):
    return _execute(db, "SELECT public.fn_list_tax_profiles(CAST(:u AS UUID), CAST(:b AS UUID))", {"u": str(user_id), "b": str(business_id)}).scalar()


def list_tax_profile_versions(db: Session, user_id: UUID, business_id: UUID):
    return _execute(
        db,
        "SELECT public.fn_list_tax_profile_versions(CAST(:u AS UUID), CAST(:b AS UUID))",
        {"u": str(user_id), "b": str(business_id)},
    ).scalar()


def list_global_tax_profile_versions(db: Session, user_id: UUID):
    return _execute(
        db,
        "SELECT public.fn_list_global_tax_profile_versions(CAST(:u AS UUID))",
        {"u": str(user_id)},
    ).scalar()


def list_business_tax_profile_version_assignments(db: Session, user_id: UUID, business_id: UUID):
    return _execute(
        db,
        """
        SELECT public.fn_list_business_tax_profile_version_assignments(
            CAST(:u AS UUID), CAST(:b AS UUID)
        )
        """,
        {"u": str(user_id), "b": str(business_id)},
    ).scalar()


def create_business_tax_profile_version_assignment(
    db: Session,
    user_id: UUID,
    business_id: UUID,
    source_business_id: UUID,
    tax_profile_version_id: UUID,
):
    result = _execute(
        db,
        """
        SELECT public.fn_create_business_tax_profile_version_assignment(
            CAST(:u AS UUID),
            CAST(:b AS UUID),
            CAST(:source_business_id AS UUID),
            CAST(:version_id AS UUID)
        )
        """,
        {
            "u": str(user_id),
            "b": str(business_id),
            "source_business_id": str(source_business_id),
            "version_id": str(tax_profile_version_id),
        },
    ).scalar_one()
    db.commit()
    return result


def set_business_tax_profile_version_assignment_status(
    db: Session,
    user_id: UUID,
    business_id: UUID,
    assignment_id: UUID,
    is_active: bool,
):
    result = _execute(
        db,
        """
        SELECT public.fn_set_business_tax_profile_version_assignment_status(
            CAST(:u AS UUID),
            CAST(:b AS UUID),
            CAST(:assignment_id AS UUID),
            :active
        )
        """,
        {
            "u": str(user_id),
            "b": str(business_id),
            "assignment_id": str(assignment_id),
            "active": is_active,
        },
    ).scalar_one()
    db.commit()
    return result


def set_tax_profile_version_status(db: Session, user_id: UUID, business_id: UUID, version_id: UUID, is_active: bool):
    result = _execute(
        db,
        """
        SELECT public.fn_set_tax_profile_version_status(
            CAST(:u AS UUID), CAST(:b AS UUID), CAST(:id AS UUID), :active
        )
        """,
        {"u": str(user_id), "b": str(business_id), "id": str(version_id), "active": is_active},
    ).scalar()
    db.commit()
    return result


def update_tax_type(db: Session, user_id: UUID, business_id: UUID, record_id: UUID, payload):
    result = _execute(db, """
        SELECT public.fn_update_tax_type(CAST(:u AS UUID), CAST(:b AS UUID), CAST(:id AS UUID), :code, :name, :description, :active)
    """, {"u": str(user_id), "b": str(business_id), "id": str(record_id), "code": payload.tax_code,
          "name": payload.tax_name, "description": payload.description, "active": payload.is_active}).scalar()
    db.commit()
    return result


def update_tax_component(db: Session, user_id: UUID, business_id: UUID, record_id: UUID, payload):
    result = _execute(db, """
        SELECT public.fn_update_tax_component(CAST(:u AS UUID), CAST(:b AS UUID), CAST(:id AS UUID), :code, :name,
            :jurisdiction, :description, :calculation_type, CAST(:fixed_amount AS NUMERIC), :display_order,
            CAST(:dependency_id AS UUID), CAST(:rules AS JSONB), :active)
    """, {"u": str(user_id), "b": str(business_id), "id": str(record_id), "code": payload.component_code,
          "name": payload.component_name, "jurisdiction": payload.jurisdiction_level,
          "description": payload.description, "calculation_type": payload.calculation_type,
          "fixed_amount": str(payload.fixed_amount), "display_order": payload.display_order,
          "dependency_id": str(payload.calculation_dependency_id) if payload.calculation_dependency_id else None,
          "rules": json.dumps(payload.conditional_rules), "active": payload.is_active}).scalar()
    db.commit()
    return result


def update_tax_profile(db: Session, user_id: UUID, business_id: UUID, record_id: UUID, payload):
    result = _execute(db, """
        SELECT public.fn_update_tax_profile(CAST(:u AS UUID), CAST(:b AS UUID), CAST(:id AS UUID), :code, :name, :description, :active)
    """, {"u": str(user_id), "b": str(business_id), "id": str(record_id), "code": payload.profile_code,
          "name": payload.profile_name, "description": payload.description, "active": payload.is_active}).scalar()
    db.commit()
    return result


def get_tax_settings(db: Session, user_id: UUID, business_id: UUID):
    return _execute(db, "SELECT public.fn_get_business_tax_settings(CAST(:u AS UUID), CAST(:b AS UUID))", {"u": str(user_id), "b": str(business_id)}).scalar()


def upsert_tax_settings(db: Session, user_id: UUID, business_id: UUID, payload):
    result = _execute(db, """
        SELECT public.fn_upsert_business_tax_settings(CAST(:u AS UUID), CAST(:b AS UUID), CAST(:settings AS JSONB))
    """, {"u": str(user_id), "b": str(business_id), "settings": json.dumps(payload.model_dump(mode="json", exclude_none=True))}).scalar()
    db.commit()
    return result


def assign_product_tax(db: Session, user_id: UUID, business_id: UUID, payload):
    result = _execute(db, """
        SELECT public.fn_assign_product_tax(CAST(:u AS UUID), CAST(:b AS UUID), CAST(:product_id AS UUID),
            CAST(:profile_id AS UUID), CAST(:version_id AS UUID), CAST(:effective_from AS TIMESTAMPTZ),
            CAST(:effective_to AS TIMESTAMPTZ), :source, CAST(:mapping_rule_id AS UUID), :manual_override)
    """, {"u": str(user_id), "b": str(business_id), "product_id": str(payload.product_id),
          "profile_id": str(payload.tax_profile_id), "version_id": str(payload.tax_profile_version_id),
          "effective_from": payload.effective_from.isoformat() if payload.effective_from else None,
          "effective_to": payload.effective_to.isoformat() if payload.effective_to else None,
          "source": payload.assignment_source, "mapping_rule_id": str(payload.tax_mapping_rule_id) if payload.tax_mapping_rule_id else None,
          "manual_override": payload.is_manual_override}).scalar()
    db.commit()
    return result


def unassign_product_tax(db: Session, user_id: UUID, business_id: UUID, product_id: UUID):
    result = _execute(
        db,
        """
        SELECT public.fn_unassign_product_tax(
            CAST(:u AS UUID),
            CAST(:b AS UUID),
            CAST(:product_id AS UUID)
        )
        """,
        {"u": str(user_id), "b": str(business_id), "product_id": str(product_id)},
    ).scalar()
    db.commit()
    return result


def list_product_tax_assignments(db: Session, user_id: UUID, business_id: UUID):
    return _execute(
        db,
        """
        SELECT public.fn_list_product_tax_assignments(
            CAST(:u AS UUID),
            CAST(:b AS UUID)
        )
        """,
        {"u": str(user_id), "b": str(business_id)},
    ).scalar()


def exclude_product_from_tax_mapping_rule_set(
    db: Session,
    user_id: UUID,
    business_id: UUID,
    rule_set_id: UUID,
    product_id: UUID,
):
    result = _execute(
        db,
        """
        SELECT public.fn_exclude_product_from_tax_mapping_rule_set(
            CAST(:u AS UUID),
            CAST(:b AS UUID),
            CAST(:rule_set_id AS UUID),
            CAST(:product_id AS UUID)
        )
        """,
        {
            "u": str(user_id),
            "b": str(business_id),
            "rule_set_id": str(rule_set_id),
            "product_id": str(product_id),
        },
    ).scalar_one()
    db.commit()
    return result


def remove_tax_mapping_rule(
    db: Session,
    user_id: UUID,
    business_id: UUID,
    rule_id: UUID,
):
    result = _execute(
        db,
        """
        SELECT public.fn_remove_tax_mapping_rule(
            CAST(:u AS UUID),
            CAST(:b AS UUID),
            CAST(:rule_id AS UUID)
        )
        """,
        {
            "u": str(user_id),
            "b": str(business_id),
            "rule_id": str(rule_id),
        },
    ).scalar_one()
    db.commit()
    return result


def preview_mapping(db: Session, user_id: UUID, business_id: UUID, payload):
    result = _execute(db, """
        SELECT public.fn_preview_product_tax_mapping_at(
            CAST(:u AS UUID), CAST(:b AS UUID), CAST(:product_id AS UUID),
            :hsn_sac_code, CAST(:category_id AS UUID), CAST(:effective_at AS TIMESTAMPTZ)
        )
    """, {"u": str(user_id), "b": str(business_id), "product_id": str(payload.product_id) if payload.product_id else None,
          "hsn_sac_code": payload.hsn_sac_code, "category_id": str(payload.category_id) if payload.category_id else None,
          "effective_at": payload.effective_at.isoformat() if payload.effective_at else None}).scalar()
    db.commit()
    return result


def list_tax_mapping_data(db: Session, user_id: UUID, business_id: UUID):
    return _execute(
        db,
        "SELECT public.fn_list_tax_mapping_data(CAST(:u AS UUID), CAST(:b AS UUID))",
        {"u": str(user_id), "b": str(business_id)},
    ).scalar()


def list_tax_mapping_categories(db: Session, user_id: UUID, business_id: UUID):
    return _execute(
        db,
        "SELECT public.fn_list_tax_mapping_categories(CAST(:u AS UUID), CAST(:b AS UUID))",
        {"u": str(user_id), "b": str(business_id)},
    ).scalar()


def schedule_tax_mapping_rule_set(
    db: Session,
    user_id: UUID,
    business_id: UUID,
    rule_set_id: UUID,
    effective_at: datetime,
):
    result = _execute(
        db,
        """
        SELECT public.fn_schedule_tax_mapping_rule_set(
            CAST(:u AS UUID), CAST(:b AS UUID), CAST(:rule_set_id AS UUID),
            CAST(:effective_at AS TIMESTAMPTZ)
        )
        """,
        {
            "u": str(user_id),
            "b": str(business_id),
            "rule_set_id": str(rule_set_id),
            "effective_at": effective_at.isoformat(),
        },
    ).scalar_one()
    db.commit()
    return result


def cancel_tax_mapping_schedule(
    db: Session,
    user_id: UUID,
    business_id: UUID,
    schedule_id: UUID,
):
    result = _execute(
        db,
        """
        SELECT public.fn_cancel_tax_mapping_schedule(
            CAST(:u AS UUID), CAST(:b AS UUID), CAST(:schedule_id AS UUID)
        )
        """,
        {
            "u": str(user_id),
            "b": str(business_id),
            "schedule_id": str(schedule_id),
        },
    ).scalar_one()
    db.commit()
    return result


def get_audit_history(db: Session, user_id: UUID, business_id: UUID, limit: int):
    return _execute(db, "SELECT public.fn_tax_audit_history(CAST(:u AS UUID), CAST(:b AS UUID), :limit)",
                    {"u": str(user_id), "b": str(business_id), "limit": limit}).scalar()


def create_schedule(db: Session, user_id: UUID, business_id: UUID, payload):
    result = _execute(db, """
        SELECT public.fn_create_tax_schedule(CAST(:u AS UUID),CAST(:b AS UUID),:schedule_type,
            CAST(:profile_version_id AS UUID),CAST(:rule_set_id AS UUID),CAST(:effective_at AS TIMESTAMPTZ))
    """, {"u": str(user_id), "b": str(business_id), "schedule_type": payload.schedule_type,
          "profile_version_id": str(payload.profile_version_id) if payload.profile_version_id else None,
          "rule_set_id": str(payload.rule_set_id) if payload.rule_set_id else None,
          "effective_at": payload.effective_at.isoformat()}).scalar()
    db.commit()
    return result


def cancel_schedule(db: Session, user_id: UUID, business_id: UUID, schedule_id: UUID):
    result = _execute(db, "SELECT public.fn_cancel_tax_schedule(CAST(:u AS UUID),CAST(:b AS UUID),CAST(:id AS UUID))",
                      {"u": str(user_id), "b": str(business_id), "id": str(schedule_id)}).scalar()
    db.commit()
    return result


def list_schedules(db: Session, user_id: UUID, business_id: UUID):
    return _execute(db, "SELECT public.fn_list_tax_schedules(CAST(:u AS UUID),CAST(:b AS UUID))",
                    {"u": str(user_id), "b": str(business_id)}).scalar()


def get_assignment_history(db: Session, user_id: UUID, business_id: UUID, product_id: UUID | None):
    return _execute(db, "SELECT public.fn_tax_assignment_history(CAST(:u AS UUID),CAST(:b AS UUID),CAST(:product_id AS UUID))",
                    {"u": str(user_id), "b": str(business_id), "product_id": str(product_id) if product_id else None}).scalar()


def get_mapping_history(db: Session, user_id: UUID, business_id: UUID):
    return _execute(db, "SELECT public.fn_tax_mapping_history(CAST(:u AS UUID),CAST(:b AS UUID))",
                    {"u": str(user_id), "b": str(business_id)}).scalar()


def get_tax_report(db: Session, user_id: UUID, business_id: UUID, branch_id: UUID | None):
    return _execute(db, "SELECT public.fn_tax_sales_report(CAST(:u AS UUID),CAST(:b AS UUID),CAST(:branch_id AS UUID))",
                    {"u": str(user_id), "b": str(business_id), "branch_id": str(branch_id) if branch_id else None}).scalar()
