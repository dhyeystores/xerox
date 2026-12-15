import base64
import hashlib
import hmac
import json
import math
import re
import secrets
import time
import uuid
from datetime import datetime, timedelta, timezone
import httpx
from fastapi import APIRouter, File, Header, HTTPException, Query, Request, UploadFile
from app.auth import hash_secret, sign_upload_ticket
from app.config import (
    ALLOWED_EXTENSIONS,
    BLOCKED_EXTENSIONS,
    JOB_EXPIRY_HOURS,
    MAX_FILE_BYTES,
    MAX_FILE_MB,
    MEDIA_API_KEY,
    MEDIA_BASE,
    MEDIA_UPLOAD_PROXY_URL,
    UPLOAD_TICKET_SECRET,
)
from app.db import emit_event, get_db, next_token_number
from app.models import CreateJobIn, PublicRegisterShopIn, UploadTicketIn, VisitIn
from app.pricing import calculate_file_price
from pydantic import BaseModel

router = APIRouter(prefix="/api", tags=["customer"])


def sanitize_filename(name: str) -> str:
    base = name.replace("\\", "/").split("/")[-1].strip()
    cleaned = re.sub(r"[^a-zA-Z0-9._\- ]+", "_", base)
    return cleaned[:140] or "document"


def _haversine_meters(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def _check_geofence(shop: dict, lat: float | None, lng: float | None):
    gf = shop.get("geofence") or {}
    if not gf.get("enabled"):
        return
    if lat is None or lng is None:
        raise HTTPException(
            status_code=403,
            detail="Location permission is required because this shop only accepts uploads from store premises.",
        )
    dist = _haversine_meters(lat, lng, float(gf.get("lat", 0)), float(gf.get("lng", 0)))
    radius = int(gf.get("radius_meters", 150))
    if dist > radius:
        raise HTTPException(
            status_code=403,
            detail=f"You appear to be {int(dist)}m away. Uploads are only allowed within {radius}m of the shop.",
        )


@router.get("/shops/discover")
def discover_shops(
    area: str = Query(default=""),
    lat: float | None = Query(default=None),
    lng: float | None = Query(default=None),
):
    db = get_db()
    query: dict = {}
    if area.strip():
        pattern = re.escape(area.strip())
        query["$or"] = [
            {"area": {"$regex": pattern, "$options": "i"}},
            {"address": {"$regex": pattern, "$options": "i"}},
            {"name": {"$regex": pattern, "$options": "i"}},
        ]

    shops = list(
        db.shops.find(
            query,
            {
                "_id": 0,
                "shop_id": 1,
                "name": 1,
                "area": 1,
                "address": 1,
                "is_open": 1,
                "geofence": 1,
            },
        ).limit(50)
    )

    results = []
    for s in shops:
        gf = s.get("geofence") or {}
        s_lat = gf.get("lat")
        s_lng = gf.get("lng")
        dist = None
        if lat is not None and lng is not None and s_lat and s_lng:
            dist = round(_haversine_meters(lat, lng, float(s_lat), float(s_lng)))
        results.append(
            {
                "shop_id": s["shop_id"],
                "name": s["name"],
                "area": s.get("area", ""),
                "address": s.get("address", ""),
                "is_open": bool(s.get("is_open", True)),
                "distance_meters": dist,
            }
        )

    if lat is not None and lng is not None:
        results.sort(key=lambda x: x["distance_meters"] if x["distance_meters"] is not None else 10**9)
    return {"shops": results}


@router.post("/shops/register")
def register_shop_public(body: PublicRegisterShopIn):
    db = get_db()
    slug = re.sub(r"[^a-z0-9]+", "-", body.name.lower()).strip("-")[:24] or "shop"
    shop_id = f"{slug}-{secrets.token_hex(2)}"
    pairing_code = secrets.token_hex(3).upper()
    now = datetime.now(timezone.utc)

    default_rates = {
        "bw_single": 2.0,
        "bw_double": 2.0,
        "color_single": 5.0,
        "color_double": 5.0,
        "a3_multiplier": 2.0,
        "binding": 30.0,
        "stapling": 5.0,
    }

    geofence = {
        "enabled": False,
        "lat": float(body.lat or 0.0),
        "lng": float(body.lng or 0.0),
        "radius_meters": 150,
    }

    db.shops.insert_one(
        {
            "shop_id": shop_id,
            "name": body.name.strip(),
            "area": body.area.strip(),
            "address": body.address.strip(),
            "owner_phone": body.owner_phone.strip(),
            "upi_id": body.upi_id.strip(),
            "is_open": True,
            "rates": default_rates,
            "razorpay_enabled": False,
            "geofence": geofence,
            "pairing_code_hash": hash_secret(pairing_code),
            "pairing_code_expires_at": now + timedelta(hours=24),
            "created_at": now,
        }
    )

    return {
        "shop_id": shop_id,
        "name": body.name.strip(),
        "pairing_code": pairing_code,
        "qr_path": f"/?shop={shop_id}",
    }


@router.post("/shop/{shop_id}/visit")
def record_shop_visit(shop_id: str, body: VisitIn):
    db = get_db()
    now = datetime.now(timezone.utc)
    db.shop_visits.update_one(
        {"visit_id": body.visit_id, "shop_id": shop_id},
        {
            "$setOnInsert": {
                "visit_id": body.visit_id,
                "shop_id": shop_id,
                "converted": False,
                "ts": now,
            }
        },
        upsert=True,
    )
    return {"ok": True}


@router.get("/shop/{shop_id}")
def get_shop(shop_id: str):
    db = get_db()
    shop = db.shops.find_one({"shop_id": shop_id}, {"_id": 0})
    if not shop:
        raise HTTPException(status_code=404, detail="Shop not found")
    return {
        "shop_id": shop["shop_id"],
        "name": shop["name"],
        "is_open": bool(shop.get("is_open", True)),
        "rates": shop.get("rates", {}),
        "upi_id": shop.get("upi_id", ""),
        "razorpay_enabled": bool(shop.get("razorpay_enabled", False)),
        "geofence": shop.get("geofence", {"enabled": False}),
        "max_file_mb": MAX_FILE_MB,
    }


@router.post("/upload-ticket")
def create_upload_ticket(body: UploadTicketIn, request: Request):
    db = get_db()
    shop = db.shops.find_one({"shop_id": body.shop_id})
    if not shop:
        raise HTTPException(status_code=404, detail="Shop not found")
    if not shop.get("is_open", True):
        raise HTTPException(status_code=403, detail="Shop is currently closed")
    _check_geofence(shop, body.customer_lat, body.customer_lng)

    client_ip = request.client.host if request.client else "unknown"
    window_start = datetime.now(timezone.utc) - timedelta(minutes=10)
    recent_count = db.upload_tickets.count_documents(
        {"ip": client_ip, "created_at": {"$gte": window_start}}
    )
    if recent_count >= 40:
        raise HTTPException(status_code=429, detail="Too many upload requests. Please wait a moment.")

    jti = uuid.uuid4().hex
    now = datetime.now(timezone.utc)
    db.upload_tickets.insert_one(
        {
            "jti": jti,
            "shop_id": body.shop_id,
            "ip": client_ip,
            "used": False,
            "created_at": now,
            "expires_at": now + timedelta(minutes=10),
        }
    )

    ticket = sign_upload_ticket(body.shop_id, jti, MAX_FILE_BYTES, ttl_seconds=600)
    return {
        "ticket": ticket,
        "upload_url": MEDIA_UPLOAD_PROXY_URL or "/api/upload",
        "max_file_mb": MAX_FILE_MB,
        "expires_in": 600,
    }


def _verify_upload_ticket(ticket: str) -> dict | None:
    if not ticket or "." not in ticket:
        return None
    payload_b64, sig_b64 = ticket.split(".", 1)
    expected_sig = hmac.new(
        UPLOAD_TICKET_SECRET.encode("utf-8"),
        payload_b64.encode("ascii"),
        hashlib.sha256,
    ).digest()
    expected_b64 = base64.urlsafe_b64encode(expected_sig).rstrip(b"=").decode("ascii")
    if not hmac.compare_digest(sig_b64, expected_b64):
        return None
    try:
        padded = payload_b64 + "=" * ((4 - len(payload_b64) % 4) % 4)
        payload = json.loads(base64.urlsafe_b64decode(padded).decode("utf-8"))
        if payload.get("exp", 0) < int(time.time()):
            return None
        return payload
    except Exception:
        return None


@router.post("/upload")
async def proxy_upload(
    file: UploadFile = File(...),
    x_upload_ticket: str = Header(default="", alias="X-Upload-Ticket"),
):
    payload = _verify_upload_ticket(x_upload_ticket)
    if not payload:
        raise HTTPException(status_code=401, detail="Invalid or expired upload ticket")

    filename = sanitize_filename(file.filename or "document")
    ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    if ext in BLOCKED_EXTENSIONS or ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(status_code=400, detail=f"File type .{ext} is not allowed")

    content = await file.read()
    if len(content) > MAX_FILE_BYTES:
        raise HTTPException(
            status_code=413,
            detail=f"File is over {MAX_FILE_MB} MB. Please compress or split it, or share it with the shop directly.",
        )

    headers = {"X-API-Key": MEDIA_API_KEY} if MEDIA_API_KEY else {}
    async with httpx.AsyncClient(timeout=60.0) as client:
        res = await client.post(
            f"{MEDIA_BASE}/api/upload",
            headers=headers,
            files={"file": (filename, content, file.content_type or "application/octet-stream")},
        )
    if res.status_code >= 400:
        raise HTTPException(status_code=res.status_code, detail=res.text)
    return res.json()


@router.post("/jobs")
def create_job(body: CreateJobIn):
    db = get_db()
    existing = db.jobs.find_one(
        {"shop_id": body.shop_id, "idempotency_key": body.idempotency_key},
        {"_id": 0},
    )
    if existing:
        return {
            "job_id": existing["job_id"],
            "token_number": existing["token_number"],
            "total_price": existing["total_price"],
            "price_is_estimate": existing["price_is_estimate"],
            "status": existing["status"],
        }

    shop = db.shops.find_one({"shop_id": body.shop_id})
    if not shop:
        raise HTTPException(status_code=404, detail="Shop not found")
    if not shop.get("is_open", True):
        raise HTTPException(status_code=403, detail="Shop is currently closed")
    _check_geofence(shop, body.customer_lat, body.customer_lng)

    rates = shop.get("rates", {})
    processed_files = []
    total_price = 0.0
    price_is_estimate = False

    for f in body.files:
        ext = f.ext.lower().lstrip(".")
        if ext in BLOCKED_EXTENSIONS or ext not in ALLOWED_EXTENSIONS:
            raise HTTPException(status_code=400, detail=f"File type .{ext} is not allowed")
        is_p2p = f.media_url.startswith("p2p://")
        if not is_p2p and f.size > MAX_FILE_BYTES:
            raise HTTPException(
                status_code=400,
                detail=f"File exceeds {MAX_FILE_MB} MB limit",
            )
        if not is_p2p and not f.media_url.startswith(f"{MEDIA_BASE}/"):
            raise HTTPException(status_code=400, detail="Invalid media_url origin")

        file_dict = {
            "file_id": uuid.uuid4().hex[:12],
            "original_name": sanitize_filename(f.original_name),
            "ext": ext,
            "mime": f.mime,
            "size": f.size,
            "media_slug": f.media_url.split("/")[-1],
            "media_url": f.media_url,
            "pages_known": f.pages_known,
            "page_count": f.page_count,
            "page_count_source": f.page_count_source,
            "options": f.options.model_dump(),
        }
        line_price = calculate_file_price(file_dict, rates)
        file_dict["line_price"] = line_price
        total_price += line_price
        if f.page_count_source != "exact":
            price_is_estimate = True
        processed_files.append(file_dict)

    now = datetime.now(timezone.utc)
    job_id = uuid.uuid4().hex[:16]
    token_number = next_token_number(db, body.shop_id)

    job_doc = {
        "job_id": job_id,
        "shop_id": body.shop_id,
        "idempotency_key": body.idempotency_key,
        "token_number": token_number,
        "customer_name": body.customer_name.strip(),
        "customer_phone": body.customer_phone.strip(),
        "notes": body.notes.strip(),
        "files": processed_files,
        "total_price": round(total_price, 2),
        "price_is_estimate": price_is_estimate,
        "payment": {
            "mode": body.payment_mode,
            "status": "pending",
            "txn_ref": None,
        },
        "status": "queued",
        "reject_reason": None,
        "created_at": now,
        "updated_at": now,
        "expires_at": now + timedelta(hours=JOB_EXPIRY_HOURS),
        "collected_at": None,
    }
    db.jobs.insert_one(job_doc)
    if body.visit_id:
        db.shop_visits.update_one(
            {"visit_id": body.visit_id, "shop_id": body.shop_id},
            {"$set": {"converted": True}},
        )
    emit_event(db, body.shop_id, "new_job", job_id)

    return {
        "job_id": job_id,
        "token_number": token_number,
        "total_price": job_doc["total_price"],
        "price_is_estimate": price_is_estimate,
        "status": "queued",
        "upi_id": shop.get("upi_id", ""),
        "shop_name": shop.get("name", ""),
    }


@router.get("/jobs/{job_id}/status")
def get_job_status(job_id: str):
    db = get_db()
    job = db.jobs.find_one({"job_id": job_id}, {"_id": 0})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")

    shop = db.shops.find_one({"shop_id": job["shop_id"]}, {"_id": 0, "name": 1, "upi_id": 1})
    return {
        "job_id": job["job_id"],
        "shop_id": job["shop_id"],
        "shop_name": shop.get("name", "") if shop else "",
        "upi_id": shop.get("upi_id", "") if shop else "",
        "token_number": job["token_number"],
        "status": job["status"],
        "reject_reason": job.get("reject_reason"),
        "total_price": job["total_price"],
        "price_is_estimate": job.get("price_is_estimate", False),
        "payment": job.get("payment", {}),
        "files": [
            {
                "original_name": f["original_name"],
                "page_count": f["page_count"],
                "page_count_source": f["page_count_source"],
                "line_price": f["line_price"],
                "options": f["options"],
            }
            for f in job.get("files", [])
        ],
        "created_at": job["created_at"].isoformat(),
        "updated_at": job["updated_at"].isoformat(),
    }


class PaymentProofIn(BaseModel):
    screenshot_url: str


@router.post("/jobs/{job_id}/payment-proof")
def attach_payment_proof(job_id: str, body: PaymentProofIn):
    if not body.screenshot_url.startswith(f"{MEDIA_BASE}/"):
        raise HTTPException(status_code=400, detail="Invalid screenshot_url origin")
    db = get_db()
    job = db.jobs.find_one({"job_id": job_id})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")

    now = datetime.now(timezone.utc)
    db.jobs.update_one(
        {"job_id": job_id},
        {
            "$set": {
                "payment.screenshot_url": body.screenshot_url,
                "payment.proof_uploaded_at": now.isoformat(),
                "updated_at": now,
            }
        },
    )
    emit_event(db, job["shop_id"], "job_updated", job_id)
    return {"ok": True}
