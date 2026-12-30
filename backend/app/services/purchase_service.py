import json
import logging
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.schemas.purchase import (
    PurchaseDraftRequest,
    PurchaseSupplierCreateRequest,
    PurchaseSupplierUpdateRequest,
)

logger = logging.getLogger(__name__)


def _raise_purchase_error(
    exc: SQLAlchemyError,
    operation: str,
    conflict_detail: str,
) -> None:
    original_error = getattr(exc, "orig", exc)
    sqlstate = (
        getattr(original_error, "sqlstate", None)
        or getattr(original_error, "pgcode", None)
    )
    error_text = str(original_error).lower()

    if sqlstate == "42501":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have access to this purchase operation.",
        ) from exc

    if sqlstate == "P0001":
        if "branch" in error_text or "warehouse" in error_text:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have access to the selected branch or warehouse.",
            ) from exc
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=conflict_detail,
        ) from exc

    logger.exception("Purchase %s failed", operation)
    raise HTTPException(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        detail=f"Unable to {operation} purchase data.",
    ) from exc


def get_purchase_references(
    db: Session,
    business_id: UUID,
    user_id: UUID,
    branch_id: UUID | None,
) -> dict:
    try:
        result = db.execute(
            text("""
                SELECT public.fn_purchase_reference_data(
                    CAST(:user_id AS UUID),
                    CAST(:business_id AS UUID),
                    CAST(:branch_id AS UUID)
                )
            """),
            {
                "user_id": str(user_id),
                "business_id": str(business_id),
                "branch_id": str(branch_id) if branch_id else None,
            },
        )
        return result.scalar_one()
    except SQLAlchemyError as exc:
        db.rollback()
        _raise_purchase_error(
            exc,
            "load",
            "Purchase reference data is unavailable for this branch.",
        )


def get_purchase_list(
    db: Session,
    business_id: UUID,
    user_id: UUID,
    branch_id: UUID | None,
    limit: int,
    offset: int,
) -> dict:
    try:
        result = db.execute(
            text("""
                SELECT public.fn_purchase_list(
                    CAST(:user_id AS UUID),
                    CAST(:business_id AS UUID),
                    CAST(:branch_id AS UUID),
                    :limit,
                    :offset
                )
            """),
            {
                "user_id": str(user_id),
                "business_id": str(business_id),
                "branch_id": str(branch_id) if branch_id else None,
                "limit": limit,
                "offset": offset,
            },
        )
        return result.scalar_one()
    except SQLAlchemyError as exc:
        db.rollback()
        _raise_purchase_error(
            exc,
            "retrieve",
            "Unable to retrieve purchases for the selected branch.",
        )


def create_purchase_supplier(
    db: Session,
    business_id: UUID,
    user_id: UUID,
    payload: PurchaseSupplierCreateRequest,
) -> dict:
    try:
        result = db.execute(
            text("""
                SELECT public.fn_create_purchase_supplier(
                    CAST(:user_id AS UUID),
                    CAST(:business_id AS UUID),
                    :supplier_name,
                    :phone,
                    :gstin,
                    :payment_terms_days
                )
            """),
            {
                "user_id": str(user_id),
                "business_id": str(business_id),
                "supplier_name": payload.supplier_name,
                "phone": payload.phone,
                "gstin": payload.gstin,
                "payment_terms_days": payload.payment_terms_days,
            },
        )
        supplier = result.scalar_one()
        db.commit()
        return supplier
    except SQLAlchemyError as exc:
        db.rollback()
        _raise_purchase_error(
            exc,
            "create supplier",
            "Unable to create the supplier. Check the supplied details.",
        )


def update_purchase_supplier(
    db: Session,
    business_id: UUID,
    user_id: UUID,
    supplier_id: UUID,
    payload: PurchaseSupplierUpdateRequest,
) -> dict:
    try:
        result = db.execute(
            text("""
                SELECT public.fn_update_purchase_supplier(
                    CAST(:user_id AS UUID),
                    CAST(:business_id AS UUID),
                    CAST(:supplier_id AS UUID),
                    :supplier_name,
                    :phone,
                    :gstin,
                    :payment_terms_days
                )
            """),
            {
                "user_id": str(user_id),
                "business_id": str(business_id),
                "supplier_id": str(supplier_id),
                "supplier_name": payload.supplier_name,
                "phone": payload.phone,
                "gstin": payload.gstin,
                "payment_terms_days": payload.payment_terms_days,
            },
        )
        supplier = result.scalar_one()
        db.commit()
        return supplier
    except SQLAlchemyError as exc:
        db.rollback()
        _raise_purchase_error(
            exc,
            "update supplier",
            "Unable to update the supplier. Check the supplied details.",
        )


def save_purchase_draft(
    db: Session,
    business_id: UUID,
    user_id: UUID,
    purchase_id: UUID | None,
    payload: PurchaseDraftRequest,
) -> UUID:
    items = [
        {
            "product_id": str(item.product_id),
            "expiry_date": item.expiry_date.isoformat() if item.expiry_date else None,
            "quantity": str(item.quantity),
            "unit_cost": str(item.unit_cost),
            "discount_amount": str(item.discount_amount),
            "tax_rate": str(item.tax_rate) if item.tax_rate is not None else None,
        }
        for item in payload.items
    ]

    try:
        result = db.execute(
            text("""
                SELECT public.fn_save_purchase_draft(
                    CAST(:user_id AS UUID),
                    CAST(:business_id AS UUID),
                    CAST(:purchase_id AS UUID),
                    CAST(:branch_id AS UUID),
                    CAST(:supplier_id AS UUID),
                    CAST(:warehouse_id AS UUID),
                    :supplier_invoice_number,
                    :purchase_date,
                    :due_date,
                    :transport_charge,
                    :other_charges,
                    :notes,
                    CAST(:items AS JSONB)
                )
            """),
            {
                "user_id": str(user_id),
                "business_id": str(business_id),
                "purchase_id": str(purchase_id) if purchase_id else None,
                "branch_id": str(payload.branch_id) if payload.branch_id else None,
                "supplier_id": str(payload.supplier_id),
                "warehouse_id": str(payload.warehouse_id),
                "supplier_invoice_number": payload.supplier_invoice_number,
                "purchase_date": payload.purchase_date,
                "due_date": payload.due_date,
                "transport_charge": payload.transport_charge,
                "other_charges": payload.other_charges,
                "notes": payload.notes,
                "items": json.dumps(items),
            },
        )
        saved_id = result.scalar_one()
        db.commit()
        return saved_id
    except SQLAlchemyError as exc:
        db.rollback()
        _raise_purchase_error(
            exc,
            "save",
            "Purchase draft could not be saved. Check its supplier, warehouse, dates, items and totals.",
        )


def post_purchase(
    db: Session,
    business_id: UUID,
    user_id: UUID,
    purchase_id: UUID,
    branch_id: UUID | None,
) -> UUID:
    try:
        result = db.execute(
            text("""
                SELECT public.fn_post_purchase(
                    CAST(:user_id AS UUID),
                    CAST(:business_id AS UUID),
                    CAST(:purchase_id AS UUID),
                    CAST(:branch_id AS UUID)
                )
            """),
            {
                "user_id": str(user_id),
                "business_id": str(business_id),
                "purchase_id": str(purchase_id),
                "branch_id": str(branch_id) if branch_id else None,
            },
        )
        posted_id = result.scalar_one()
        db.commit()
        return posted_id
    except SQLAlchemyError as exc:
        db.rollback()
        _raise_purchase_error(
            exc,
            "post",
            "Purchase cannot be posted. It may no longer be a draft or may have no items.",
        )
