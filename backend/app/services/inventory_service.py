import logging

from fastapi import HTTPException, status
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session


logger = logging.getLogger(__name__)


def list_product_qr_labels(
    db: Session,
    actor_user_id: str,
    business_id: str,
    branch_id: str | None,
):
    try:
        result = db.execute(
            text("""
                SELECT public.fn_business_product_qr_labels(
                    CAST(:actor_user_id AS UUID),
                    CAST(:business_id AS UUID),
                    CAST(:branch_id AS UUID)
                )
            """),
            {
                "actor_user_id": actor_user_id,
                "business_id": business_id,
                "branch_id": branch_id,
            },
        ).scalar_one()
        return result
    except SQLAlchemyError as exc:
        db.rollback()
        sqlstate = getattr(getattr(exc, "orig", None), "sqlstate", None)
        if sqlstate in {"42501", "P0001"}:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have access to QR labels for the selected business or branch.",
            ) from exc
        logger.exception("Unable to retrieve product QR labels")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Unable to retrieve product QR labels.",
        ) from exc


def list_inventory(
    db: Session,
    actor_user_id: str,
    business_id: str,
    branch_id: str | None,
):
    params = {
        "actor_user_id": actor_user_id,
        "business_id": business_id,
        "branch_id": branch_id,
    }
    try:
        result = db.execute(
            text("""
                SELECT public.fn_business_inventory_list(
                    CAST(:actor_user_id AS UUID),
                    CAST(:business_id AS UUID),
                    CAST(:branch_id AS UUID)
                )
            """),
            params,
        ).scalar_one()

        product_pricing = db.execute(
            text("""
                SELECT id, selling_price, tax_rate, manufacturer_qr
                FROM public.fn_business_product_list(
                    CAST(:actor_user_id AS UUID),
                    CAST(:business_id AS UUID)
                )
            """),
            {
                "actor_user_id": actor_user_id,
                "business_id": business_id,
            },
        ).mappings().all()
        pricing_by_product = {
            str(row["id"]): row for row in product_pricing
        }

        tax_balances = db.execute(
            text("""
                SELECT *
                FROM public.fn_business_inventory_tax_recovery_balances(
                    CAST(:actor_user_id AS UUID),
                    CAST(:business_id AS UUID),
                    CAST(:branch_id AS UUID)
                )
            """),
            params,
        ).mappings().all()
        balances_by_product_branch = {
            (str(row["product_id"]), str(row["branch_id"])): row
            for row in tax_balances
        }

        image_urls = db.execute(
            text("""
                SELECT public.fn_business_inventory_product_images(
                    CAST(:actor_user_id AS UUID),
                    CAST(:business_id AS UUID)
                )
            """),
            {
                "actor_user_id": actor_user_id,
                "business_id": business_id,
            },
        ).scalar_one() or {}

        warehouse_rows = db.execute(
            text("""
                SELECT public.fn_get_sales_warehouse_stock(
                    CAST(:actor_user_id AS UUID),
                    CAST(:business_id AS UUID),
                    CAST(:branch_id AS UUID)
                )
            """),
            params,
        ).scalar_one() or []
        expiry_rows = db.execute(
            text("""
                SELECT public.fn_business_inventory_expiry_batches(
                    CAST(:actor_user_id AS UUID),
                    CAST(:business_id AS UUID),
                    CAST(:branch_id AS UUID)
                )
            """),
            params,
        ).scalar_one() or []
        expiry_settings = db.execute(
            text("""
                SELECT public.fn_get_expiry_status_settings(
                    CAST(:actor_user_id AS UUID),
                    CAST(:business_id AS UUID)
                )
            """),
            {
                "actor_user_id": actor_user_id,
                "business_id": business_id,
            },
        ).scalar_one()
        expiry_thresholds = {
            entry["id"]: int(entry["expiry_left"])
            for entry in expiry_settings
            if entry["id"] in {"critical", "warning", "attention"}
        }

        warehouse_stock_by_product_branch = {}
        warehouse_stock_by_product_branch_warehouse = {}
        for warehouse in warehouse_rows:
            key = (str(warehouse["product_id"]), str(warehouse["branch_id"]))
            warehouse["expiry_batches"] = []
            warehouse_stock_by_product_branch.setdefault(key, []).append(warehouse)
            warehouse_stock_by_product_branch_warehouse[
                (*key, str(warehouse["warehouse_id"]))
            ] = warehouse

        for batch in expiry_rows:
            days_left = int(batch["days_left"])
            if days_left < 0:
                status_id = "expired"
            elif days_left <= expiry_thresholds["critical"]:
                status_id = "critical"
            elif days_left <= expiry_thresholds["warning"]:
                status_id = "warning"
            elif days_left <= expiry_thresholds["attention"]:
                status_id = "attention"
            else:
                status_id = "safe"

            warehouse = warehouse_stock_by_product_branch_warehouse.get(
                (
                    str(batch["product_id"]),
                    str(batch["branch_id"]),
                    str(batch["warehouse_id"]),
                )
            )
            if warehouse is not None:
                warehouse["expiry_batches"].append({
                    "expiry_date": batch["expiry_date"],
                    "days_left": days_left,
                    "available_quantity": batch["available_quantity"],
                    "expiry_status_id": status_id,
                })

        for item in result["items"]:
            product_price = pricing_by_product.get(str(item["product_id"]))
            if product_price is None:
                logger.error(
                    "Inventory product pricing is missing for product %s",
                    item["product_id"],
                )
                raise HTTPException(
                    status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                    detail="Unable to retrieve inventory product pricing",
                )
            tax_balance = balances_by_product_branch.get(
                (str(item["product_id"]), str(item["branch_id"])),
                {},
            )
            item.update({
                "selling_price": product_price["selling_price"],
                "tax_rate": product_price["tax_rate"] or 0,
                "manufacturer_qr": product_price["manufacturer_qr"],
                "input_tax_recoverable_quantity": tax_balance.get(
                    "input_tax_recoverable_quantity", 0
                ),
                "input_tax_non_recoverable_quantity": tax_balance.get(
                    "input_tax_non_recoverable_quantity", 0
                ),
                "unclassified_quantity": tax_balance.get("unclassified_quantity", 0),
                "input_tax_recoverable_value": tax_balance.get(
                    "input_tax_recoverable_value", 0
                ),
                "input_tax_non_recoverable_value": tax_balance.get(
                    "input_tax_non_recoverable_value", 0
                ),
                "input_tax_recoverable_tax_amount": 0,
                "primary_image_url": image_urls.get(str(item["product_id"])),
                "warehouse_stock": warehouse_stock_by_product_branch.get(
                    (str(item["product_id"]), str(item["branch_id"])),
                    [],
                ),
            })

        return result
    except SQLAlchemyError as exc:
        db.rollback()
        logger.exception("Unable to retrieve inventory")
        sqlstate = getattr(getattr(exc, "orig", None), "sqlstate", None)
        if sqlstate in {"42501", "P0001"}:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have access to the selected business or branch.",
            ) from exc
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Unable to retrieve inventory",
        ) from exc


def list_product_stock_transactions(
    db: Session,
    actor_user_id: str,
    business_id: str,
    product_id: str,
):
    params = {
        "actor_user_id": actor_user_id,
        "business_id": business_id,
        "product_id": product_id,
    }
    try:
        transactions = db.execute(
            text("""
                SELECT *
                FROM public.fn_business_product_stock_transactions_with_profit(
                    CAST(:actor_user_id AS UUID),
                    CAST(:business_id AS UUID),
                    CAST(:product_id AS UUID)
                )
            """),
            params,
        ).mappings().all()
        tax_amounts = db.execute(
            text("""
                SELECT *
                FROM public.fn_business_product_stock_transaction_input_tax_amounts(
                    CAST(:actor_user_id AS UUID),
                    CAST(:business_id AS UUID),
                    CAST(:product_id AS UUID)
                )
            """),
            params,
        ).mappings().all()
        tax_by_transaction = {
            str(row["transaction_id"]): row for row in tax_amounts
        }

        results = []
        for transaction in transactions:
            item = dict(transaction)
            tax = tax_by_transaction.get(str(item["transaction_id"]), {})
            item["input_tax_recoverable_amount"] = tax.get(
                "input_tax_recoverable_amount"
            )
            item["input_tax_non_recoverable_amount"] = tax.get(
                "input_tax_non_recoverable_amount"
            )
            results.append(item)
        return results
    except SQLAlchemyError as exc:
        db.rollback()
        logger.exception("Unable to retrieve product stock transactions")
        sqlstate = getattr(getattr(exc, "orig", None), "sqlstate", None)
        if sqlstate == "P0002":
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Product was not found",
            ) from exc
        if sqlstate in {"42501", "P0001"}:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have access to this product or branch.",
            ) from exc
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Unable to retrieve product stock transactions",
        ) from exc
