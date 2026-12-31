
import json
from decimal import Decimal
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.schemas.sales import SaleCheckoutRequest, SaleCreateRequest
import logging

logger = logging.getLogger(__name__)


def _sale_draft_params(business_id: UUID, user_id: UUID, payload: SaleCreateRequest):
    items = [
        {
            "product_id": str(item.product_id),
            "warehouse_id": str(item.warehouse_id or payload.warehouse_id)
            if item.warehouse_id or payload.warehouse_id else None,
            "quantity": str(item.quantity),
            "unit_price": str(item.unit_price) if item.unit_price is not None else None,
            "discount_amount": str(item.discount_amount),
        }
        for item in payload.items
    ]
    return {
        "business_id": str(business_id),
        "user_id": str(user_id),
        "customer_id": str(payload.customer_id) if payload.customer_id else None,
        "warehouse_id": str(payload.warehouse_id) if payload.warehouse_id else None,
        "sale_date": payload.sale_date,
        "due_date": payload.due_date,
        "discount_amount": payload.discount_amount,
        "shipping_charge": payload.shipping_charge,
        "other_charges": payload.other_charges,
        "notes": payload.notes,
        "items": json.dumps(items),
    }


def _assign_sale_line_warehouses(
    db: Session,
    business_id: UUID,
    user_id: UUID,
    sale_id: UUID,
    payload: SaleCreateRequest,
) -> None:
    assignments = json.dumps([
        {
            "product_id": str(item.product_id),
            "warehouse_id": str(item.warehouse_id or payload.warehouse_id)
            if item.warehouse_id or payload.warehouse_id else None,
            "quantity": str(item.quantity),
            "unit_price": str(item.unit_price) if item.unit_price is not None else None,
            "discount_amount": str(item.discount_amount),
        }
        for item in payload.items
    ])
    db.execute(
        text("""
            SELECT public.fn_set_sale_line_warehouses(
                CAST(:business_id AS UUID),
                CAST(:user_id AS UUID),
                CAST(:sale_id AS UUID),
                CAST(:branch_id AS UUID),
                CAST(:items AS JSONB)
            )
        """),
        {
            "business_id": str(business_id),
            "user_id": str(user_id),
            "sale_id": str(sale_id),
            "branch_id": str(payload.branch_id) if payload.branch_id else None,
            "items": assignments,
        },
    )


def _set_walk_in_sale_details(
    db: Session,
    business_id: UUID,
    user_id: UUID,
    sale_id: UUID,
    payload: SaleCreateRequest,
) -> None:
    if payload.customer_id is not None:
        return

    db.execute(
        text("""
            SELECT public.fn_set_walk_in_sale_details(
                CAST(:business_id AS UUID),
                CAST(:user_id AS UUID),
                CAST(:sale_id AS UUID),
                :customer_name,
                :customer_phone
            )
        """),
        {
            "business_id": str(business_id),
            "user_id": str(user_id),
            "sale_id": str(sale_id),
            "customer_name": payload.walk_in_customer_name,
            "customer_phone": payload.walk_in_customer_phone,
        },
    )


def _set_sale_tax_display(
    db: Session,
    business_id: UUID,
    user_id: UUID,
    sale_id: UUID,
    payload: SaleCreateRequest,
) -> None:
    if payload.show_selling_price_with_tax is None:
        return

    db.execute(
        text("""
            SELECT public.fn_set_sale_tax_display(
                CAST(:business_id AS UUID),
                CAST(:user_id AS UUID),
                CAST(:sale_id AS UUID),
                :show_selling_price_with_tax
            )
        """),
        {
            "business_id": str(business_id),
            "user_id": str(user_id),
            "sale_id": str(sale_id),
            "show_selling_price_with_tax": payload.show_selling_price_with_tax,
        },
    )


def create_sale_draft(
    db: Session,
    business_id: UUID,
    user_id: UUID,
    payload: SaleCreateRequest,
):
    params = _sale_draft_params(business_id, user_id, payload)

    statement = text("""
        SELECT public.fn_create_sales_draft(
            CAST(:business_id AS UUID),
            CAST(:user_id AS UUID),
            CAST(:customer_id AS UUID),
            CAST(:warehouse_id AS UUID),
            :sale_date,
            :due_date,
            :discount_amount,
            :shipping_charge,
            :other_charges,
            :notes,
            CAST(:items AS JSONB)
        )
    """)

    try:
        if payload.branch_id is not None:
            if payload.warehouse_id is None:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail="A warehouse is required when a branch is selected.",
                )

            db.execute(
                text("""
                    SELECT public.fn_validate_branch_context(
                        CAST(:business_id AS UUID),
                        CAST(:user_id AS UUID),
                        CAST(:branch_id AS UUID),
                        CAST(:warehouse_id AS UUID)
                    )
                """),
                {
                    "business_id": str(business_id),
                    "user_id": str(user_id),
                    "branch_id": str(payload.branch_id),
                    "warehouse_id": str(payload.warehouse_id),
                },
            )

        result = db.execute(statement, params).scalar_one()
        _assign_sale_line_warehouses(
            db, business_id, user_id, result, payload
        )
        _set_walk_in_sale_details(db, business_id, user_id, result, payload)
        _set_sale_tax_display(db, business_id, user_id, result, payload)
        db.execute(
            text("""
                SELECT public.fn_apply_sale_tax_snapshots(
                    CAST(:user_id AS UUID),
                    CAST(:business_id AS UUID),
                    CAST(:sale_id AS UUID)
                )
            """),
            {
                "user_id": str(user_id),
                "business_id": str(business_id),
                "sale_id": str(result),
            },
        )
        db.commit()
        return result

    except HTTPException:
        db.rollback()
        raise
    except SQLAlchemyError as exc:
        db.rollback()
        original_error = getattr(exc, "orig", None)
        sqlstate = getattr(original_error, "sqlstate", None)
        if (
            sqlstate == "P0001"
            and "branch" in str(original_error).lower()
        ):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have access to the selected branch or warehouse.",
            ) from exc
        logger.error(
            "Sales draft creation failed: %s",
            getattr(exc.orig, "pgerror", str(exc.orig)),
        )
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Unable to create sales draft",
        )


def checkout_sale(
    db: Session,
    business_id: UUID,
    user_id: UUID,
    payload: SaleCheckoutRequest,
):
    params = _sale_draft_params(business_id, user_id, payload)
    try:
        if payload.branch_id is not None:
            if payload.warehouse_id is None:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail="A warehouse is required when a branch is selected.",
                )
            db.execute(
                text("""
                    SELECT public.fn_validate_branch_context(
                        CAST(:business_id AS UUID),
                        CAST(:user_id AS UUID),
                        CAST(:branch_id AS UUID),
                        CAST(:warehouse_id AS UUID)
                    )
                """),
                {
                    "business_id": str(business_id),
                    "user_id": str(user_id),
                    "branch_id": str(payload.branch_id),
                    "warehouse_id": str(payload.warehouse_id),
                },
            )

        sale_id = db.execute(
            text("""
                SELECT public.fn_create_sales_draft(
                    CAST(:business_id AS UUID),
                    CAST(:user_id AS UUID),
                    CAST(:customer_id AS UUID),
                    CAST(:warehouse_id AS UUID),
                    :sale_date,
                    :due_date,
                    :discount_amount,
                    :shipping_charge,
                    :other_charges,
                    :notes,
                    CAST(:items AS JSONB)
                )
            """),
            params,
        ).scalar_one()

        _assign_sale_line_warehouses(
            db, business_id, user_id, sale_id, payload
        )
        _set_walk_in_sale_details(db, business_id, user_id, sale_id, payload)
        _set_sale_tax_display(db, business_id, user_id, sale_id, payload)

        db.execute(
            text("""
                SELECT public.fn_apply_sale_tax_snapshots(
                    CAST(:user_id AS UUID),
                    CAST(:business_id AS UUID),
                    CAST(:sale_id AS UUID)
                )
            """),
            {"user_id": str(user_id), "business_id": str(business_id), "sale_id": str(sale_id)},
        )

        if payload.branch_id is not None:
            db.execute(
                text("""
                    SELECT public.fn_validate_sale_branch(
                        CAST(:business_id AS UUID),
                        CAST(:user_id AS UUID),
                        CAST(:branch_id AS UUID),
                        CAST(:sale_id AS UUID)
                    )
                """),
                {
                    "business_id": str(business_id),
                    "user_id": str(user_id),
                    "branch_id": str(payload.branch_id),
                    "sale_id": str(sale_id),
                },
            )

        db.execute(
            text("""
                SELECT public.fn_post_sale(
                    CAST(:business_id AS UUID),
                    CAST(:user_id AS UUID),
                    CAST(:sale_id AS UUID)
                )
            """),
            {"business_id": str(business_id), "user_id": str(user_id), "sale_id": str(sale_id)},
        )

        db.execute(
            text("""
                SELECT public.fn_record_sale_payment(
                    CAST(:business_id AS UUID),
                    CAST(:user_id AS UUID),
                    CAST(:sale_id AS UUID),
                    CAST(:payment_method_id AS UUID),
                    :amount,
                    :transaction_reference
                )
            """),
            {
                "business_id": str(business_id),
                "user_id": str(user_id),
                "sale_id": str(sale_id),
                "payment_method_id": (
                    str(payload.payment_method_id)
                    if payload.payment_method_id else None
                ),
                "amount": payload.payment_amount,
                "transaction_reference": payload.transaction_reference,
            },
        )

        db.commit()
        return sale_id
    except HTTPException:
        db.rollback()
        raise
    except SQLAlchemyError as exc:
        db.rollback()
        logger.exception("POS checkout failed")
        original_error = getattr(exc, "orig", None)
        if getattr(original_error, "sqlstate", None) == "P0001":
            pg_error = getattr(original_error, "pgerror", None)
            detail = pg_error or "Checkout could not be completed. Check stock, payment amount, and customer eligibility."
            detail = detail.replace("CONTEXT:", "").strip()
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=detail,
            ) from exc
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Unable to complete checkout",
        ) from exc

def get_sale_details(
    db: Session,
    business_id: UUID,
    user_id: UUID,
    sale_id: UUID,
    branch_id: UUID | None = None,
    can_view_profit: bool = False,
):
    statement = text("""
        SELECT public.fn_get_sale_details(
            CAST(:user_id AS UUID),
            CAST(:business_id AS UUID),
            CAST(:sale_id AS UUID)
        )
    """)

    try:
        if branch_id is not None:
            db.execute(
                text("""
                    SELECT public.fn_validate_sale_branch(
                        CAST(:business_id AS UUID),
                        CAST(:user_id AS UUID),
                        CAST(:branch_id AS UUID),
                        CAST(:sale_id AS UUID)
                    )
                """),
                {
                    "business_id": str(business_id),
                    "user_id": str(user_id),
                    "branch_id": str(branch_id),
                    "sale_id": str(sale_id),
                },
            )

        result = db.execute(
            statement,
            {
                "user_id": str(user_id),
                "business_id": str(business_id),
                "sale_id": str(sale_id),
            },
        ).scalar_one_or_none()

        if result is not None and not can_view_profit:
            for item in result.get("items", []):
                item.pop("cost_price_snapshot", None)
                item.pop("fifo_allocations", None)

        return result

    except SQLAlchemyError as exc:
        db.rollback()
        logger.exception("Unable to retrieve sales details")
        if (
            branch_id is not None
            and getattr(getattr(exc, "orig", None), "sqlstate", None) == "P0001"
        ):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Sale is not available in the selected branch.",
            ) from exc
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Unable to retrieve sales details",
        )

def get_sales_list(
    db: Session,
    business_id: UUID,
    user_id: UUID,
    limit: int = 20,
    offset: int = 0,
    sale_status: str | None = None,
    branch_id: UUID | None = None,
):
    statement = text("""
        SELECT public.fn_get_sales_list(
            CAST(:user_id AS UUID),
            CAST(:business_id AS UUID),
            :limit,
            :offset,
            :sale_status,
            CAST(:branch_id AS UUID)
        )
    """)

    try:
        result = db.execute(
            statement,
            {
                "user_id": str(user_id),
                "business_id": str(business_id),
                "limit": limit,
                "offset": offset,
                "sale_status": sale_status,
                "branch_id": str(branch_id) if branch_id else None,
            },
        ).scalar_one_or_none()

        return result

    except SQLAlchemyError as exc:
        db.rollback()
        logger.exception("Unable to retrieve sales list")
        if (
            branch_id is not None
            and getattr(getattr(exc, "orig", None), "sqlstate", None) == "P0001"
        ):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have access to the selected branch.",
            ) from exc
        raise HTTPException(
            status_code=503,
            detail="Unable to retrieve sales list",
        )
def get_sales_products(
    db: Session,
    business_id: UUID,
    user_id: UUID,
):
    statement = text("""
        SELECT public.fn_get_sales_products(
            CAST(:user_id AS UUID),
            CAST(:business_id AS UUID)
        )
    """)

    try:
        return db.execute(
            statement,
            {
                "user_id": str(user_id),
                "business_id": str(business_id),
            },
        ).scalar_one()

    except SQLAlchemyError:
        db.rollback()
        logger.exception("Unable to retrieve sales products")
        raise HTTPException(
            status_code=503,
            detail="Unable to retrieve sales products",
        )


def get_sales_tax_display_setting(
    db: Session,
    business_id: UUID,
    user_id: UUID,
):
    try:
        return db.execute(
            text("""
                SELECT public.fn_get_sales_tax_display_setting(
                    CAST(:user_id AS UUID),
                    CAST(:business_id AS UUID)
                )
            """),
            {
                "user_id": str(user_id),
                "business_id": str(business_id),
            },
        ).scalar_one()
    except SQLAlchemyError as exc:
        db.rollback()
        logger.exception("Unable to retrieve sales tax display setting")
        raise HTTPException(
            status_code=503,
            detail="Unable to retrieve sales tax display setting",
        ) from exc


def get_sales_customers(
    db: Session,
    business_id: UUID,
    user_id: UUID,
):
    statement = text("""
        SELECT public.fn_get_sales_customers(
            CAST(:user_id AS UUID),
            CAST(:business_id AS UUID)
        )
    """)

    try:
        return db.execute(
            statement,
            {
                "user_id": str(user_id),
                "business_id": str(business_id),
            },
        ).scalar_one()

    except SQLAlchemyError:
        db.rollback()
        logger.exception("Unable to retrieve sales customers")
        raise HTTPException(
            status_code=503,
            detail="Unable to retrieve sales customers",
        )


def get_previous_sale_customer_name(
    db: Session,
    business_id: UUID,
    user_id: UUID,
    phone: str,
):
    try:
        return db.execute(
            text("""
                SELECT public.fn_get_previous_sale_customer_name(
                    CAST(:user_id AS UUID),
                    CAST(:business_id AS UUID),
                    :phone
                )
            """),
            {
                "user_id": str(user_id),
                "business_id": str(business_id),
                "phone": phone,
            },
        ).scalar_one_or_none()
    except SQLAlchemyError:
        db.rollback()
        logger.exception("Unable to find a previous sale by customer phone")
        raise HTTPException(
            status_code=503,
            detail="Unable to check previous sales for this mobile number",
        )


def get_sales_payment_methods(db: Session, business_id: UUID, user_id: UUID):
    try:
        return db.execute(
            text("""
                SELECT public.fn_get_sales_payment_methods(
                    CAST(:user_id AS UUID),
                    CAST(:business_id AS UUID)
                )
            """),
            {"user_id": str(user_id), "business_id": str(business_id)},
        ).scalar_one()
    except SQLAlchemyError:
        db.rollback()
        logger.exception("Unable to retrieve sales payment methods")
        raise HTTPException(status_code=503, detail="Unable to retrieve payment methods")


def get_sales_warehouses(
    db: Session,
    business_id: UUID,
    user_id: UUID,
):
    statement = text("""
        SELECT public.fn_get_sales_warehouses(
            CAST(:user_id AS UUID),
            CAST(:business_id AS UUID)
        )
    """)

    try:
        return db.execute(
            statement,
            {
                "user_id": str(user_id),
                "business_id": str(business_id),
            },
        ).scalar_one()

    except SQLAlchemyError:
        db.rollback()
        logger.exception("Unable to retrieve sales warehouses")
        raise HTTPException(
            status_code=503,
            detail="Unable to retrieve sales warehouses",
        )


def get_sales_warehouse_stock(
    db: Session,
    business_id: UUID,
    user_id: UUID,
    branch_id: UUID | None,
):
    try:
        return db.execute(
            text("""
                SELECT public.fn_get_sales_warehouse_stock(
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
        ).scalar_one()
    except SQLAlchemyError as exc:
        db.rollback()
        logger.exception("Unable to retrieve stock by warehouse")
        sqlstate = getattr(getattr(exc, "orig", None), "sqlstate", None)
        if sqlstate in {"42501", "P0001", "P0002"}:
            raise HTTPException(
                status_code=403,
                detail="You do not have access to stock for the selected branch.",
            ) from exc
        raise HTTPException(
            status_code=503,
            detail="Unable to retrieve stock by warehouse",
        ) from exc

def post_sale(
    db: Session,
    business_id: UUID,
    user_id: UUID,
    sale_id: UUID,
    branch_id: UUID | None = None,
):
    statement = text("""
        SELECT public.fn_post_sale(
            CAST(:business_id AS UUID),
            CAST(:user_id AS UUID),
            CAST(:sale_id AS UUID)
        )
    """)

    try:
        if branch_id is not None:
            db.execute(
                text("""
                    SELECT public.fn_validate_sale_branch(
                        CAST(:business_id AS UUID),
                        CAST(:user_id AS UUID),
                        CAST(:branch_id AS UUID),
                        CAST(:sale_id AS UUID)
                    )
                """),
                {
                    "business_id": str(business_id),
                    "user_id": str(user_id),
                    "branch_id": str(branch_id),
                    "sale_id": str(sale_id),
                },
            )

        db.execute(
            text("""
                SELECT public.fn_apply_sale_tax_snapshots(
                    CAST(:user_id AS UUID),
                    CAST(:business_id AS UUID),
                    CAST(:sale_id AS UUID)
                )
            """),
            {
                "user_id": str(user_id),
                "business_id": str(business_id),
                "sale_id": str(sale_id),
            },
        )

        result = db.execute(
            statement,
            {
                "business_id": str(business_id),
                "user_id": str(user_id),
                "sale_id": str(sale_id),
            },
        ).scalar_one()

        db.commit()
        return result

    except SQLAlchemyError as exc:
        db.rollback()

        original_error = getattr(exc, "orig", exc)
        sqlstate = (
            getattr(original_error, "sqlstate", None)
            or getattr(original_error, "pgcode", None)
        )

        if sqlstate == "P0001":
            logger.warning("Sale posting validation failed")
            if branch_id is not None and "branch" in str(original_error).lower():
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Sale is not available in the selected branch.",
                ) from exc
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Sale cannot be posted. Check sale status and stock availability.",
            )

        logger.exception("Sale posting failed")

        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Unable to post sale",
        )
