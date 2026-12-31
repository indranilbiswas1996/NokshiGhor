
from typing import Annotated
from uuid import UUID

import jwt
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.tokens import decode_access_token
from app.services.business_service import get_super_admin_business
from app.services.permission_service import user_has_permission

bearer_scheme = HTTPBearer(auto_error=False)



def get_current_user(
    credentials: Annotated[
        HTTPAuthorizationCredentials | None,
        Depends(bearer_scheme),
    ],
    db: Annotated[Session, Depends(get_db)],
):
    unauthorized = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Invalid or expired authentication token",
        headers={"WWW-Authenticate": "Bearer"},
    )

    if credentials is None:
        raise unauthorized

    try:
        payload = decode_access_token(credentials.credentials)
        user_id = UUID(payload["sub"])
        token_id = UUID(payload["jti"])
    except (jwt.InvalidTokenError, ValueError, KeyError, TypeError):
        raise unauthorized

    try:
        token_revoked = db.execute(
            text("""
                SELECT public.fn_auth_is_token_revoked(:token_id)
            """),
            {"token_id": token_id},
        ).scalar()

        if token_revoked:
            raise unauthorized

    except HTTPException:
        raise
    except Exception:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Authentication service temporarily unavailable",
        )

    statement = text("""
        SELECT id, full_name, email, status, profile_picture
        FROM public.fn_auth_user_by_id(:user_id)
    """)

    try:
        user = db.execute(
            statement,
            {"user_id": user_id},
        ).mappings().first()
    except Exception:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Authentication service temporarily unavailable",
        )

    if user is None or user["status"] != "active":
        raise unauthorized

    return user


def get_current_business(
    current_user=Depends(get_current_user),
    credentials: Annotated[
        HTTPAuthorizationCredentials | None,
        Depends(bearer_scheme),
    ] = None,
    db: Session = Depends(get_db),
):
    unauthorized = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="A valid business selection is required",
        headers={"WWW-Authenticate": "Bearer"},
    )

    if credentials is None:
        raise unauthorized

    try:
        payload = decode_access_token(credentials.credentials)
        business_id = UUID(payload["business_id"])
    except (jwt.InvalidTokenError, ValueError, KeyError, TypeError):
        raise unauthorized

    try:
        is_super_admin = db.execute(
            text("SELECT public.fn_is_super_admin(CAST(:user_id AS UUID))"),
            {"user_id": current_user["id"]},
        ).scalar_one()
        if is_super_admin:
            business = get_super_admin_business(
                db=db,
                user_id=current_user["id"],
                business_id=business_id,
            )
        else:
            statement = text("""
                SELECT
                    business_id AS id,
                    business_name,
                    business_type,
                    COALESCE(business_type_master.name, business_type) AS business_type_name,
                    business_status AS status,
                    role_name
                FROM public.fn_auth_user_businesses(:user_id)
                LEFT JOIN public.business_types AS business_type_master
                  ON business_type_master.code = business_type
                WHERE business_id = :business_id
                LIMIT 1
            """)
            business = db.execute(
                statement,
                {
                    "user_id": current_user["id"],
                    "business_id": business_id,
                },
            ).mappings().first()
    except Exception:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Business access service temporarily unavailable",
        )

    if business is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Business access is no longer available",
        )

    if business["status"] != "active":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Business access is no longer available",
        )

    return business
def require_permission(permission_key: str):
    def permission_checker(
        current_user=Depends(get_current_user),
        current_business=Depends(get_current_business),
        db: Session = Depends(get_db),
    ):
        is_super_admin = db.execute(
            text("SELECT public.fn_is_super_admin(CAST(:user_id AS UUID))"),
            {"user_id": current_user["id"]},
        ).scalar_one()
        if is_super_admin:
            return current_business

        allowed = user_has_permission(
            db=db,
            user_id=current_user["id"],
            business_id=current_business["id"],
            permission_key=permission_key,
        )

        if not allowed:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have permission to perform this action",
            )

        return current_business

    return permission_checker


def require_module_access(module: str, *, write: bool | None = None):
    allowed_modules = {
        "dashboard",
        "products",
        "inventory",
        "purchases",
        "sales",
        "customers",
    }
    if module not in allowed_modules:
        raise ValueError(f"Unknown access-control module: {module}")

    def module_access_checker(
        request: Request,
        current_user=Depends(get_current_user),
        current_business=Depends(get_current_business),
        db: Session = Depends(get_db),
    ):
        path_business_id = request.path_params.get("business_id")
        if path_business_id:
            try:
                requested_business_id = UUID(str(path_business_id))
            except ValueError as error:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail="A valid business ID is required",
                ) from error
            if requested_business_id != UUID(str(current_business["id"])):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="The requested business does not match the selected business",
                )

        is_write = write if write is not None else request.method not in {
            "GET",
            "HEAD",
            "OPTIONS",
        }
        permission_key = f"{module}.{'manage' if is_write else 'view'}"
        is_super_admin = db.execute(
            text("SELECT public.fn_is_super_admin(CAST(:user_id AS UUID))"),
            {"user_id": current_user["id"]},
        ).scalar_one()
        if is_super_admin:
            return current_business

        allowed = user_has_permission(
            db=db,
            user_id=current_user["id"],
            business_id=current_business["id"],
            permission_key=permission_key,
        )
        if not allowed:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have permission to perform this action",
            )

        return current_business

    return module_access_checker


def require_tax_context(permission_key: str):
    def tax_context_checker(
        business_id: UUID | None = None,
        current_user=Depends(get_current_user),
        credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
        db: Session = Depends(get_db),
    ):
        is_super_admin = db.execute(
            text("SELECT public.fn_is_super_admin(CAST(:user_id AS UUID))"),
            {"user_id": str(current_user["id"])},
        ).scalar()

        if is_super_admin:
            if business_id is None:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="business_id is required for Super Admin tax access",
                )

            business = get_super_admin_business(
                db=db,
                user_id=current_user["id"],
                business_id=business_id,
            )
            if business is None or business["status"] != "active":
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Business not found")

            return {"id": business_id}

        if credentials is None:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required")

        try:
            payload = decode_access_token(credentials.credentials)
            token_business_id = UUID(payload["business_id"])
        except (jwt.InvalidTokenError, ValueError, KeyError, TypeError):
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid business context")

        if business_id is not None and business_id != token_business_id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Cross-business tax access is not allowed")

        allowed = user_has_permission(
            db=db,
            user_id=current_user["id"],
            business_id=token_business_id,
            permission_key=permission_key,
        )
        if not allowed:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="You do not have permission to access Tax Management")

        return {"id": token_business_id}

    return tax_context_checker