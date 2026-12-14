import json
import base64
import binascii
import re

from fastapi import HTTPException
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session


def _raise_product_error(exc: SQLAlchemyError) -> None:
    original_error = getattr(exc, "orig", None)
    sqlstate = getattr(original_error, "sqlstate", None)
    message = str(original_error or exc).split("\n", 1)[0]

    if sqlstate == "42501":
        raise HTTPException(status_code=403, detail="Product catalog access is not allowed.") from exc
    if sqlstate == "P0002":
        raise HTTPException(status_code=404, detail=message) from exc
    if sqlstate == "23505":
        raise HTTPException(
            status_code=409,
            detail="A product with this SKU, barcode, or manufacturer QR already exists.",
        ) from exc
    if sqlstate in ("P0001", "23503", "23514", "22P02", "22003", "22023"):
        raise HTTPException(status_code=400, detail=message) from exc

    raise HTTPException(status_code=503, detail="Product service is unavailable.") from exc


def list_products(db: Session, actor_user_id: str, business_id: str) -> list[dict]:
    try:
        result = db.execute(
            text("""
                SELECT *
                FROM public.fn_business_product_list(
                    CAST(:actor_user_id AS UUID),
                    CAST(:business_id AS UUID)
                )
            """),
            {"actor_user_id": actor_user_id, "business_id": business_id},
        )
        return [dict(row) for row in result.mappings().all()]
    except SQLAlchemyError as exc:
        db.rollback()
        _raise_product_error(exc)


def create_product(
    db: Session,
    actor_user_id: str,
    business_id: str,
    payload: dict,
) -> dict:
    payload["sku"] = "SKU-AUTO"
    try:
        result = db.execute(
            text("""
                SELECT public.fn_business_product_create(
                    CAST(:actor_user_id AS UUID),
                    CAST(:business_id AS UUID),
                    CAST(:product AS JSONB)
                )
            """),
            {
                "actor_user_id": actor_user_id,
                "business_id": business_id,
                "product": json.dumps(payload),
            },
        ).scalar_one()
        product_id = str(result["id"])
        db.execute(
            text("""
                SELECT public.fn_business_product_set_catalog_categories(
                    CAST(:actor_user_id AS UUID),
                    CAST(:business_id AS UUID),
                    CAST(:product_id AS UUID),
                    CAST(:catalog_category_id AS UUID),
                    CAST(:catalog_subcategory_id AS UUID)
                )
            """),
            {
                "actor_user_id": actor_user_id,
                "business_id": business_id,
                "product_id": product_id,
                "catalog_category_id": payload.get("catalog_category_id"),
                "catalog_subcategory_id": payload.get("catalog_subcategory_id"),
            },
        )
        db.execute(
            text("""
                SELECT public.fn_business_product_set_manufacturer_qr(
                    CAST(:actor_user_id AS UUID),
                    CAST(:business_id AS UUID),
                    CAST(:product_id AS UUID),
                    :manufacturer_qr
                )
            """),
            {
                "actor_user_id": actor_user_id,
                "business_id": business_id,
                "product_id": product_id,
                "manufacturer_qr": payload.get("manufacturer_qr"),
            },
        )
        db.commit()
        return next(
            product for product in list_products(db, actor_user_id, business_id)
            if str(product["id"]) == product_id
        )
    except StopIteration as exc:
        raise HTTPException(status_code=404, detail="Product was not found after saving.") from exc
    except HTTPException:
        raise
    except SQLAlchemyError as exc:
        db.rollback()
        _raise_product_error(exc)


def list_units(db: Session, actor_user_id: str, business_id: str) -> list[dict]:
    try:
        result = db.execute(
            text("""
                SELECT *
                FROM public.fn_business_product_unit_list(
                    CAST(:actor_user_id AS UUID),
                    CAST(:business_id AS UUID)
                )
            """),
            {"actor_user_id": actor_user_id, "business_id": business_id},
        )
        return [dict(row) for row in result.mappings().all()]
    except SQLAlchemyError as exc:
        db.rollback()
        _raise_product_error(exc)


def update_product(
    db: Session,
    actor_user_id: str,
    business_id: str,
    product_id: str,
    payload: dict,
) -> dict:
    try:
        existing_product = next(
            product for product in list_products(db, actor_user_id, business_id)
            if str(product["id"]) == product_id
        )
        payload["sku"] = existing_product["sku"]
        db.execute(
            text("""
                SELECT public.fn_business_product_update(
                    CAST(:actor_user_id AS UUID),
                    CAST(:business_id AS UUID),
                    CAST(:product_id AS UUID),
                    CAST(:product AS JSONB)
                )
            """),
            {
                "actor_user_id": actor_user_id,
                "business_id": business_id,
                "product_id": product_id,
                "product": json.dumps(payload),
            },
        ).scalar_one()
        db.execute(
            text("""
                SELECT public.fn_business_product_set_catalog_categories(
                    CAST(:actor_user_id AS UUID),
                    CAST(:business_id AS UUID),
                    CAST(:product_id AS UUID),
                    CAST(:catalog_category_id AS UUID),
                    CAST(:catalog_subcategory_id AS UUID)
                )
            """),
            {
                "actor_user_id": actor_user_id,
                "business_id": business_id,
                "product_id": product_id,
                "catalog_category_id": payload.get("catalog_category_id"),
                "catalog_subcategory_id": payload.get("catalog_subcategory_id"),
            },
        )
        db.execute(
            text("""
                SELECT public.fn_business_product_set_manufacturer_qr(
                    CAST(:actor_user_id AS UUID),
                    CAST(:business_id AS UUID),
                    CAST(:product_id AS UUID),
                    :manufacturer_qr
                )
            """),
            {
                "actor_user_id": actor_user_id,
                "business_id": business_id,
                "product_id": product_id,
                "manufacturer_qr": payload.get("manufacturer_qr"),
            },
        )
        db.commit()
        return next(
            product for product in list_products(db, actor_user_id, business_id)
            if str(product["id"]) == product_id
        )
    except StopIteration as exc:
        raise HTTPException(status_code=404, detail="Product was not found after saving.") from exc
    except HTTPException:
        raise
    except SQLAlchemyError as exc:
        db.rollback()
        _raise_product_error(exc)


def set_product_active(
    db: Session,
    actor_user_id: str,
    business_id: str,
    product_id: str,
    is_active: bool,
) -> dict:
    try:
        db.execute(
            text("""
                SELECT public.fn_business_product_set_active(
                    CAST(:actor_user_id AS UUID),
                    CAST(:business_id AS UUID),
                    CAST(:product_id AS UUID),
                    :is_active
                )
            """),
            {
                "actor_user_id": actor_user_id,
                "business_id": business_id,
                "product_id": product_id,
                "is_active": is_active,
            },
        ).scalar_one()
        db.commit()
        return next(
            product for product in list_products(db, actor_user_id, business_id)
            if str(product["id"]) == product_id
        )
    except StopIteration as exc:
        raise HTTPException(status_code=404, detail="Product was not found after saving.") from exc
    except HTTPException:
        raise
    except SQLAlchemyError as exc:
        db.rollback()
        _raise_product_error(exc)


_PRODUCT_IMAGE_PATTERN = re.compile(
    r"^data:image/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$"
)
_PRODUCT_IMAGE_MAX_BYTES = 1024 * 1024


def _validate_product_image(image_url: str) -> int:
    match = _PRODUCT_IMAGE_PATTERN.fullmatch(image_url)
    if match is None:
        raise HTTPException(
            status_code=400,
            detail="Product image must be a JPEG, PNG, or WebP image.",
        )

    image_type, encoded_data = match.groups()
    try:
        image_bytes = base64.b64decode(encoded_data, validate=True)
    except binascii.Error as exc:
        raise HTTPException(status_code=400, detail="Product image data is invalid.") from exc

    if len(image_bytes) > _PRODUCT_IMAGE_MAX_BYTES:
        raise HTTPException(status_code=400, detail="Product images cannot exceed 1 MiB.")

    has_valid_signature = {
        "jpeg": image_bytes.startswith(b"\xff\xd8\xff"),
        "png": image_bytes.startswith(b"\x89PNG\r\n\x1a\n"),
        "webp": image_bytes.startswith(b"RIFF") and image_bytes[8:12] == b"WEBP",
    }[image_type]
    if not has_valid_signature:
        raise HTTPException(
            status_code=400,
            detail="Product image content does not match its format.",
        )

    return len(image_bytes)


def list_product_images(
    db: Session,
    actor_user_id: str,
    business_id: str,
    product_id: str,
) -> list[dict]:
    try:
        result = db.execute(
            text("""
                SELECT *
                FROM public.fn_business_product_image_list(
                    CAST(:actor_user_id AS UUID),
                    CAST(:business_id AS UUID),
                    CAST(:product_id AS UUID)
                )
            """),
            {
                "actor_user_id": actor_user_id,
                "business_id": business_id,
                "product_id": product_id,
            },
        )
        return [dict(row) for row in result.mappings().all()]
    except SQLAlchemyError as exc:
        db.rollback()
        _raise_product_error(exc)


def add_product_image(
    db: Session,
    actor_user_id: str,
    business_id: str,
    product_id: str,
    image_url: str,
    alt_text: str | None,
) -> dict:
    _validate_product_image(image_url)
    try:
        result = db.execute(
            text("""
                SELECT public.fn_business_product_image_add(
                    CAST(:actor_user_id AS UUID),
                    CAST(:business_id AS UUID),
                    CAST(:product_id AS UUID),
                    :image_url,
                    :alt_text
                )
            """),
            {
                "actor_user_id": actor_user_id,
                "business_id": business_id,
                "product_id": product_id,
                "image_url": image_url,
                "alt_text": alt_text,
            },
        ).scalar_one()
        db.commit()
        image_id = str(result["id"])
        return next(
            image for image in list_product_images(
                db, actor_user_id, business_id, product_id
            )
            if str(image["id"]) == image_id
        )
    except StopIteration as exc:
        raise HTTPException(status_code=404, detail="Product image was not found after saving.") from exc
    except HTTPException:
        raise
    except SQLAlchemyError as exc:
        db.rollback()
        _raise_product_error(exc)


def set_product_image_primary(
    db: Session,
    actor_user_id: str,
    business_id: str,
    product_id: str,
    image_id: str,
) -> dict:
    try:
        db.execute(
            text("""
                SELECT public.fn_business_product_image_set_primary(
                    CAST(:actor_user_id AS UUID),
                    CAST(:business_id AS UUID),
                    CAST(:product_id AS UUID),
                    CAST(:image_id AS UUID)
                )
            """),
            {
                "actor_user_id": actor_user_id,
                "business_id": business_id,
                "product_id": product_id,
                "image_id": image_id,
            },
        ).scalar_one()
        db.commit()
        return next(
            image for image in list_product_images(
                db, actor_user_id, business_id, product_id
            )
            if str(image["id"]) == image_id
        )
    except StopIteration as exc:
        raise HTTPException(status_code=404, detail="Product image was not found after saving.") from exc
    except HTTPException:
        raise
    except SQLAlchemyError as exc:
        db.rollback()
        _raise_product_error(exc)


def delete_product_image(
    db: Session,
    actor_user_id: str,
    business_id: str,
    product_id: str,
    image_id: str,
) -> None:
    try:
        db.execute(
            text("""
                SELECT public.fn_business_product_image_delete(
                    CAST(:actor_user_id AS UUID),
                    CAST(:business_id AS UUID),
                    CAST(:product_id AS UUID),
                    CAST(:image_id AS UUID)
                )
            """),
            {
                "actor_user_id": actor_user_id,
                "business_id": business_id,
                "product_id": product_id,
                "image_id": image_id,
            },
        ).scalar_one()
        db.commit()
    except SQLAlchemyError as exc:
        db.rollback()
        _raise_product_error(exc)
