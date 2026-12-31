from fastapi import FastAPI
from sqlalchemy import text

from app.core.database import engine
from app.routes.auth import router as auth_router
from app.routes.sales import router as sales_router
from app.routes.opening_stock import router as opening_stock_router
from app.routes.tax import router as tax_router
from app.routes.owner import router as owner_router
from fastapi.middleware.cors import CORSMiddleware
from app.routes.branch import router as branch_router
from app.routes.super_admin import router as super_admin_router
from app.routes.dashboard import router as dashboard_router
from app.routes.accounts import router as accounts_router
from app.routes.product_units import router as product_units_router
from app.routes.categories import router as categories_router
from app.routes.product_variants import router as product_variants_router
from app.routes.brands import router as brands_router
from app.routes.products import router as products_router
from app.routes.inventory import router as inventory_router
from app.routes.purchases import router as purchases_router
from app.routes.customers import router as customers_router
from app.routes.warehouses import router as warehouses_router
from app.routes.expiry_status import router as expiry_status_router
from app.routes.access_control import router as access_control_router
from app.routes.reports import router as reports_router
app = FastAPI(
    title="NokshiGhor API",
    description="Smart Electrical & Interior Business Management System",
    version="0.1.0",
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_router)
app.include_router(sales_router)
app.include_router(opening_stock_router)
app.include_router(tax_router)
app.include_router(owner_router)
app.include_router(branch_router)
app.include_router(super_admin_router)
app.include_router(dashboard_router)
app.include_router(accounts_router)
app.include_router(product_units_router)
app.include_router(categories_router)
app.include_router(product_variants_router)
app.include_router(brands_router)
app.include_router(products_router)
app.include_router(inventory_router)
app.include_router(purchases_router)
app.include_router(customers_router)
app.include_router(warehouses_router)
app.include_router(expiry_status_router)
app.include_router(access_control_router)
app.include_router(reports_router)
@app.get("/")
def home():
    return {
        "application": "NokshiGhor",
        "message": "Backend is running successfully",
    }


@app.get("/health")
def health():
    return {
        "application": "NokshiGhor",
        "status": "healthy",
    }


@app.get("/health/db")
def database_health():
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))

        return {
            "application": "NokshiGhor",
            "database": "connected",
            "status": "healthy",
        }

    except Exception:
        return {
            "application": "NokshiGhor",
            "database": "disconnected",
            "status": "unhealthy",
        }