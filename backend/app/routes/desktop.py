import asyncio
import secrets
import time
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, Query
from app.auth import hash_secret, require_desktop_shop
from app.config import POLL_HOLD_SECONDS
from app.db import emit_event, get_db
from app.media_client import delete_media_urls
from app.models import DesktopJobPatchIn, DesktopPairIn, DesktopShopPatchIn
from app.pricing import calculate_file_price

router = APIRouter(prefix="/api", tags=["desktop"])


def _serialize_job(job: dict) -> dict:
    out = dict(job)
    out.pop("_id", None)
    for k in ("created_at", "updated_at", "expires_at", "collected_at"):
        if isinstance(out.get(k), datetime):
            out[k] = out[k].isoformat()
    return out


@router.post("/desktop/pair")
def pair_desktop(body: DesktopPairIn):
    db = get_db()
    shop = db.shops.find_one({"shop_id": body.shop_id})
    if not shop:
        raise HTTPException(status_code=404, detail="Shop not found")

    exp = shop.get("pairing_code_expires_at")
    if isinstance(exp, datetime) and exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)

    if (
        not shop.get("pairing_code_hash")
        or shop["pairing_code_hash"] != hash_secret(body.pairing_code.strip())
        or (exp and exp < datetime.now(timezone.utc))
    ):
        raise HTTPException(status_code=401, detail="Invalid or expired pairing code")

    device_key = secrets.token_urlsafe(32)
    db.shops.update_one(
        {"shop_id": body.shop_id},
        {
            "$set": {"device_key_hash": hash_secret(device_key)},
            "$unset": {"pairing_code_hash": "", "pairing_code_expires_at": ""},
        },
    )
    return {
        "device_key": device_key,
        "shop": {
            "shop_id": shop["shop_id"],
            "name": shop["name"],
            "is_open": bool(shop.get("is_open", True)),
            "rates": shop.get("rates", {}),
            "upi_id": shop.get("upi_id", ""),
        },
    }


@router.get("/desktop/poll")
async def poll_events(
    since: int = Query(default=0, ge=0),
    shop: dict = Depends(require_desktop_shop),
):
    db = get_db()
    shop_id = shop["shop_id"]
    deadline = time.monotonic() + max(1, POLL_HOLD_SECONDS)

    while True:
        events = list(
            db.events.find(
                {"shop_id": shop_id, "event_id": {"$gt": since}},
                {"_id": 0},
            )
            .sort("event_id", 1)
            .limit(50)
        )
        if events:
            for e in events:
                if isinstance(e.get("ts"), datetime):
                    e["ts"] = e["ts"].isoformat()
            return {"events": events, "last_event_id": events[-1]["event_id"]}

        if time.monotonic() >= deadline:
            return {"events": [], "last_event_id": since}

        await asyncio.sleep(0.8)


@router.get("/desktop/jobs")
def list_desktop_jobs(
    status: str = Query(default="active"),
    shop: dict = Depends(require_desktop_shop),
):
    db = get_db()
    query: dict = {"shop_id": shop["shop_id"]}
    if status == "active":
        query["status"] = {"$in": ["uploaded", "queued", "printing", "ready", "failed"]}
    elif status != "all":
        query["status"] = status

    jobs = list(db.jobs.find(query).sort("created_at", 1).limit(100))
    return {"jobs": [_serialize_job(j) for j in jobs]}


@router.patch("/jobs/{job_id}")
def update_job(
    job_id: str,
    body: DesktopJobPatchIn,
    shop: dict = Depends(require_desktop_shop),
):
    db = get_db()
    job = db.jobs.find_one({"job_id": job_id, "shop_id": shop["shop_id"]})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")

    updates: dict = {"updated_at": datetime.now(timezone.utc)}
    if body.status is not None:
        updates["status"] = body.status
    if body.reject_reason is not None:
        updates["reject_reason"] = body.reject_reason
    if body.payment_status is not None:
        updates["payment.status"] = body.payment_status
    if body.txn_ref is not None:
        updates["payment.txn_ref"] = body.txn_ref

    if body.files is not None:
        rates = shop.get("rates", {})
        new_total = 0.0
        for f in body.files:
            f["line_price"] = calculate_file_price(f, rates)
            new_total += f["line_price"]
        updates["files"] = body.files
        updates["total_price"] = round(new_total, 2)
        updates["price_is_estimate"] = False

    if body.total_price is not None:
        updates["total_price"] = round(body.total_price, 2)
        updates["price_is_estimate"] = False

    db.jobs.update_one({"job_id": job_id}, {"$set": updates})
    event_type = "job_cancelled" if body.status == "rejected" else "job_updated"
    emit_event(db, shop["shop_id"], event_type, job_id)

    updated = db.jobs.find_one({"job_id": job_id})
    return {"job": _serialize_job(updated)}


@router.post("/jobs/{job_id}/collected")
def mark_job_collected(job_id: str, shop: dict = Depends(require_desktop_shop)):
    db = get_db()
    job = db.jobs.find_one({"job_id": job_id, "shop_id": shop["shop_id"]})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")

    urls = [f.get("media_url") for f in job.get("files", []) if f.get("media_url")]
    delete_result = {"success": True, "deleted": 0}
    if urls:
        try:
            delete_result = delete_media_urls(urls)
        except Exception as exc:
            delete_result = {"success": False, "error": str(exc)}

    now = datetime.now(timezone.utc)
    db.jobs.update_one(
        {"job_id": job_id},
        {"$set": {"status": "collected", "collected_at": now, "updated_at": now}},
    )
    emit_event(db, shop["shop_id"], "job_updated", job_id)
    return {"success": True, "media_delete": delete_result}


@router.patch("/desktop/shop")
def update_desktop_shop(
    body: DesktopShopPatchIn,
    shop: dict = Depends(require_desktop_shop),
):
    db = get_db()
    updates = {}
    if body.is_open is not None:
        updates["is_open"] = body.is_open
    if body.name is not None and body.name.strip():
        updates["name"] = body.name.strip()
    if body.upi_id is not None:
        updates["upi_id"] = body.upi_id.strip()
    if body.razorpay_enabled is not None:
        updates["razorpay_enabled"] = body.razorpay_enabled
    if body.rates is not None:
        updates["rates"] = body.rates
    if body.geofence is not None:
        updates["geofence"] = body.geofence.model_dump()
    if updates:
        db.shops.update_one({"shop_id": shop["shop_id"]}, {"$set": updates})
    updated = db.shops.find_one({"shop_id": shop["shop_id"]}, {"_id": 0, "device_key_hash": 0})
    return {"shop": updated}


@router.get("/desktop/summary")
def get_daily_summary(shop: dict = Depends(require_desktop_shop)):
    db = get_db()
    today_start = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
    jobs = list(
        db.jobs.find(
            {
                "shop_id": shop["shop_id"],
                "created_at": {"$gte": today_start},
            },
            {"status": 1, "total_price": 1, "payment": 1, "files": 1},
        )
    )

    jobs_done = 0
    pages_printed = 0
    total_collected = 0.0

    for j in jobs:
        if j.get("status") in ("ready", "collected"):
            jobs_done += 1
            for f in j.get("files", []):
                copies = int(f.get("options", {}).get("copies") or 1)
                pages_printed += int(f.get("page_count") or 1) * copies
        if j.get("payment", {}).get("status") == "paid" or j.get("status") == "collected":
            total_collected += float(j.get("total_price") or 0)

    return {
        "jobs_done": jobs_done,
        "pages_printed": pages_printed,
        "total_collected": round(total_collected, 2),
    }
