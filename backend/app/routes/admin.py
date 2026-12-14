import hmac
import secrets
from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel
from app.auth import hash_secret
from app.config import ADMIN_SECRET
from app.db import get_db

router = APIRouter(prefix="/api/admin", tags=["admin"])


class CreateShopIn(BaseModel):
    shop_id: str
    name: str
    owner_phone: str
    upi_id: str = ""
    razorpay_enabled: bool = False


@router.post("/shops")
def create_or_pair_shop(
    body: CreateShopIn,
    x_admin_secret: str = Header(default="", alias="X-Admin-Secret"),
):
    if not ADMIN_SECRET or not hmac.compare_digest(x_admin_secret, ADMIN_SECRET):
        raise HTTPException(status_code=401, detail="Unauthorized")

    db = get_db()
    pairing_code = secrets.token_hex(3).upper()
    now = datetime.now(timezone.utc)

    default_rates = {
        "bw_single": 2.0,
        "bw_double": 1.5,
        "color_single": 10.0,
        "color_double": 10.0,
        "a3_multiplier": 2.0,
        "binding": 30.0,
        "stapling": 5.0,
    }

    db.shops.update_one(
        {"shop_id": body.shop_id.strip()},
        {
            "$set": {
                "name": body.name.strip(),
                "owner_phone": body.owner_phone.strip(),
                "upi_id": body.upi_id.strip(),
                "razorpay_enabled": body.razorpay_enabled,
                "is_open": True,
                "pairing_code_hash": hash_secret(pairing_code),
                "pairing_code_expires_at": now + timedelta(hours=24),
            },
            "$setOnInsert": {
                "shop_id": body.shop_id.strip(),
                "rates": default_rates,
                "created_at": now,
            },
        },
        upsert=True,
    )

    return {
        "shop_id": body.shop_id.strip(),
        "pairing_code": pairing_code,
        "qr_path": f"/?shop={body.shop_id.strip()}",
    }
