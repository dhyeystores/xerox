import base64
import hashlib
import hmac
import json
import time
from fastapi import Header, HTTPException
from app.config import UPLOAD_TICKET_SECRET
from app.db import get_db


def _b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def sign_upload_ticket(shop_id: str, jti: str, max_size: int, ttl_seconds: int = 600) -> str:
    payload = {
        "shop_id": shop_id,
        "jti": jti,
        "max_size": max_size,
        "exp": int(time.time()) + ttl_seconds,
    }
    payload_b64 = _b64url(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    sig = hmac.new(
        UPLOAD_TICKET_SECRET.encode("utf-8"),
        payload_b64.encode("ascii"),
        hashlib.sha256,
    ).digest()
    return f"{payload_b64}.{_b64url(sig)}"


def hash_secret(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def require_desktop_shop(x_device_key: str = Header(default="", alias="X-Device-Key")):
    if not x_device_key:
        raise HTTPException(status_code=401, detail="Missing X-Device-Key")
    db = get_db()
    shop = db.shops.find_one({"device_key_hash": hash_secret(x_device_key)})
    if not shop:
        raise HTTPException(status_code=401, detail="Invalid device key")
    return shop
