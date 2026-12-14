from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.config import ALLOWED_ORIGINS
from app.routes.customer import router as customer_router
from app.routes.desktop import router as desktop_router
from app.routes.cron import router as cron_router

app = FastAPI(title="Print Shop API", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS if ALLOWED_ORIGINS != ["*"] else ["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(customer_router)
app.include_router(desktop_router)
app.include_router(cron_router)


@app.get("/api/health")
def health():
    return {"ok": True}
