import hmac
import secrets
from datetime import datetime, timedelta, timezone
from typing import Optional
from fastapi import APIRouter, Header, HTTPException, Query
from pydantic import BaseModel
from app.auth import hash_secret
from app.config import ADMIN_SECRET
from app.db import emit_event, get_db
from app.media_client import delete_media_urls

router = APIRouter(prefix="/api/admin", tags=["admin"])


def _require_admin(x_admin_secret: str):
    if not ADMIN_SECRET or not hmac.compare_digest(x_admin_secret, ADMIN_SECRET):
        raise HTTPException(status_code=401, detail="Unauthorized")


class CreateShopIn(BaseModel):
    shop_id: str
    name: str
    owner_phone: str
    area: str = ""
    address: str = ""
    upi_id: str = ""
    razorpay_enabled: bool = False


class AdminShopPatchIn(BaseModel):
    is_open: Optional[bool] = None
    reset_pairing: Optional[bool] = None
    revoke_device: Optional[bool] = None


@router.get("/overview")
def admin_overview(x_admin_secret: str = Header(default="", alias="X-Admin-Secret")):
    _require_admin(x_admin_secret)
    db = get_db()
    today_start = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)

    total_shops = db.shops.count_documents({})
    open_shops = db.shops.count_documents({"is_open": True})
    total_jobs = db.jobs.count_documents({})
    today_jobs = db.jobs.count_documents({"created_at": {"$gte": today_start}})
    total_visits = db.shop_visits.count_documents({})
    bounced_visits = db.shop_visits.count_documents({"converted": False})

    paid_jobs = list(
        db.jobs.find(
            {"$or": [{"payment.status": "paid"}, {"status": "collected"}]},
            {"total_price": 1, "files": 1},
        )
    )
    total_revenue = round(sum(float(j.get("total_price") or 0) for j in paid_jobs), 2)
    total_pages = 0
    for j in paid_jobs:
        for f in j.get("files", []):
            copies = max(1, int((f.get("options") or {}).get("copies") or 1))
            total_pages += max(1, int(f.get("page_count") or 1)) * copies

    return {
        "total_shops": total_shops,
        "open_shops": open_shops,
        "total_jobs": total_jobs,
        "today_jobs": today_jobs,
        "total_revenue": total_revenue,
        "total_pages": total_pages,
        "total_visits": total_visits,
        "bounced_visits": bounced_visits,
    }


@router.get("/shops")
def list_all_shops(x_admin_secret: str = Header(default="", alias="X-Admin-Secret")):
    _require_admin(x_admin_secret)
    db = get_db()
    shops = list(db.shops.find({}, {"_id": 0, "device_key_hash": 0, "pairing_code_hash": 0}).sort("created_at", -1))

    out = []
    for s in shops:
        sid = s["shop_id"]
        jobs_count = db.jobs.count_documents({"shop_id": sid})
        paid = list(
            db.jobs.find(
                {"shop_id": sid, "$or": [{"payment.status": "paid"}, {"status": "collected"}]},
                {"total_price": 1},
            )
        )
        rev = round(sum(float(j.get("total_price") or 0) for j in paid), 2)
        if isinstance(s.get("created_at"), datetime):
            s["created_at"] = s["created_at"].isoformat()
        if isinstance(s.get("pairing_code_expires_at"), datetime):
            s["pairing_code_expires_at"] = s["pairing_code_expires_at"].isoformat()
        s["jobs_count"] = jobs_count
        s["revenue"] = rev
        out.append(s)
    return {"shops": out}


@router.post("/shops")
def create_or_pair_shop(
    body: CreateShopIn,
    x_admin_secret: str = Header(default="", alias="X-Admin-Secret"),
):
    _require_admin(x_admin_secret)

    db = get_db()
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

    db.shops.update_one(
        {"shop_id": body.shop_id.strip()},
        {
            "$set": {
                "name": body.name.strip(),
                "area": body.area.strip(),
                "address": body.address.strip(),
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


@router.patch("/shops/{shop_id}")
def admin_patch_shop(
    shop_id: str,
    body: AdminShopPatchIn,
    x_admin_secret: str = Header(default="", alias="X-Admin-Secret"),
):
    _require_admin(x_admin_secret)
    db = get_db()
    shop = db.shops.find_one({"shop_id": shop_id})
    if not shop:
        raise HTTPException(status_code=404, detail="Shop not found")

    set_fields = {}
    unset_fields = {}
    new_code = None

    if body.is_open is not None:
        set_fields["is_open"] = body.is_open
    if body.reset_pairing:
        new_code = secrets.token_hex(3).upper()
        set_fields["pairing_code_hash"] = hash_secret(new_code)
        set_fields["pairing_code_expires_at"] = datetime.now(timezone.utc) + timedelta(hours=24)
    if body.revoke_device:
        unset_fields["device_key_hash"] = ""

    update_op = {}
    if set_fields:
        update_op["$set"] = set_fields
    if unset_fields:
        update_op["$unset"] = unset_fields
    if update_op:
        db.shops.update_one({"shop_id": shop_id}, update_op)

    return {"ok": True, "pairing_code": new_code}


@router.delete("/shops/{shop_id}")
def admin_delete_shop(
    shop_id: str,
    x_admin_secret: str = Header(default="", alias="X-Admin-Secret"),
):
    _require_admin(x_admin_secret)
    db = get_db()
    res = db.shops.delete_one({"shop_id": shop_id})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Shop not found")
    return {"ok": True}


@router.get("/jobs")
def admin_recent_jobs(
    limit: int = Query(default=50, ge=1, le=200),
    x_admin_secret: str = Header(default="", alias="X-Admin-Secret"),
):
    _require_admin(x_admin_secret)
    db = get_db()
    jobs = list(db.jobs.find({}, {"_id": 0}).sort("created_at", -1).limit(limit))
    for j in jobs:
        for k in ("created_at", "updated_at", "expires_at", "collected_at"):
            if isinstance(j.get(k), datetime):
                j[k] = j[k].isoformat()
    return {"jobs": jobs}


@router.post("/cleanup-now")
def admin_cleanup_now(x_admin_secret: str = Header(default="", alias="X-Admin-Secret")):
    _require_admin(x_admin_secret)
    db = get_db()
    now = datetime.now(timezone.utc)
    expired_jobs = list(
        db.jobs.find(
            {
                "status": {"$in": ["uploaded", "queued", "printing", "ready", "failed"]},
                "expires_at": {"$lte": now},
            }
        ).limit(200)
    )
    urls = []
    ids = []
    for job in expired_jobs:
        ids.append(job["job_id"])
        for f in job.get("files", []):
            if f.get("media_url"):
                urls.append(f["media_url"])
        proof_url = (job.get("payment") or {}).get("screenshot_url")
        if proof_url:
            urls.append(proof_url)

    del_res = {"deleted": 0}
    if urls:
        try:
            del_res = delete_media_urls(urls)
        except Exception as exc:
            del_res = {"error": str(exc)}
    if ids:
        db.jobs.update_many(
            {"job_id": {"$in": ids}},
            {"$set": {"status": "expired", "updated_at": now}},
        )
        for job in expired_jobs:
            emit_event(db, job["shop_id"], "job_updated", job["job_id"])

    return {"ok": True, "expired_jobs": len(ids), "media_delete": del_res}
