import asyncio
import secrets
import time
from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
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
    proof_url = (job.get("payment") or {}).get("screenshot_url")
    if proof_url:
        urls.append(proof_url)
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
    if body.area is not None:
        updates["area"] = body.area.strip()
    if body.address is not None:
        updates["address"] = body.address.strip()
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
def get_daily_summary(
    period: str = Query(default="today"),
    shop: dict = Depends(require_desktop_shop),
):
    db = get_db()
    now = datetime.now(timezone.utc)
    if period == "week":
        since_dt = (now - timedelta(days=7)).replace(hour=0, minute=0, second=0, microsecond=0)
    elif period == "month":
        since_dt = (now - timedelta(days=30)).replace(hour=0, minute=0, second=0, microsecond=0)
    else:
        since_dt = now.replace(hour=0, minute=0, second=0, microsecond=0)

    jobs = list(
        db.jobs.find(
            {
                "shop_id": shop["shop_id"],
                "created_at": {"$gte": since_dt},
            },
            {
                "token_number": 1,
                "customer_name": 1,
                "status": 1,
                "reject_reason": 1,
                "total_price": 1,
                "payment": 1,
                "files": 1,
                "updated_at": 1,
            },
        ).sort("created_at", -1)
    )

    total_visits = db.shop_visits.count_documents(
        {"shop_id": shop["shop_id"], "ts": {"$gte": since_dt}}
    )
    converted_visits = db.shop_visits.count_documents(
        {"shop_id": shop["shop_id"], "ts": {"$gte": since_dt}, "converted": True}
    )
    bounced_visits = max(0, total_visits - converted_visits)

    jobs_done = 0
    failed_jobs = 0
    rejected_jobs = 0
    pending_jobs = 0
    pages_printed = 0
    total_collected = 0.0
    pending_amount = 0.0

    bw_pages = 0
    color_pages = 0
    bw_binding_files = 0
    bw_binding_pages = 0
    color_binding_files = 0
    color_binding_pages = 0
    bw_stapling_files = 0
    color_stapling_files = 0
    a3_pages = 0
    double_sided_pages = 0
    single_sided_pages = 0
    p2p_files = 0
    cloud_files = 0
    revenue_by_mode = {"upi": 0.0, "counter": 0.0, "razorpay": 0.0}
    recent_errors = []

    for j in jobs:
        st = j.get("status")
        price = float(j.get("total_price") or 0)
        pay = j.get("payment") or {}
        pay_status = pay.get("status", "pending")
        pay_mode = pay.get("mode", "counter")

        if st in ("ready", "collected"):
            jobs_done += 1
        elif st == "failed":
            failed_jobs += 1
            recent_errors.append({
                "token_number": j.get("token_number"),
                "customer_name": j.get("customer_name", ""),
                "status": st,
                "reason": j.get("reject_reason") or "Printer / download error",
            })
        elif st == "rejected":
            rejected_jobs += 1
            recent_errors.append({
                "token_number": j.get("token_number"),
                "customer_name": j.get("customer_name", ""),
                "status": st,
                "reason": j.get("reject_reason") or "Rejected by shop",
            })
        elif st in ("uploaded", "queued", "printing"):
            pending_jobs += 1

        if pay_status == "paid" or st == "collected":
            total_collected += price
            if pay_mode in revenue_by_mode:
                revenue_by_mode[pay_mode] += price
        elif st not in ("rejected", "expired"):
            pending_amount += price

        if st in ("ready", "collected"):
            for f in j.get("files", []):
                opts = f.get("options") or {}
                copies = max(1, int(opts.get("copies") or 1))
                p = max(1, int(f.get("page_count") or 1)) * copies
                pages_printed += p

                is_color = opts.get("color") == "color"
                if is_color:
                    color_pages += p
                    if opts.get("binding"):
                        color_binding_files += 1
                        color_binding_pages += p
                    if opts.get("stapling"):
                        color_stapling_files += 1
                else:
                    bw_pages += p
                    if opts.get("binding"):
                        bw_binding_files += 1
                        bw_binding_pages += p
                    if opts.get("stapling"):
                        bw_stapling_files += 1

                if opts.get("paper") == "A3":
                    a3_pages += p
                if opts.get("sides") == "double":
                    double_sided_pages += p
                else:
                    single_sided_pages += p

                if (f.get("media_url") or "").startswith("p2p://"):
                    p2p_files += 1
                else:
                    cloud_files += 1

    return {
        "period": period,
        "total_visits": total_visits,
        "converted_visits": converted_visits,
        "bounced_visits": bounced_visits,
        "total_jobs": len(jobs),
        "jobs_done": jobs_done,
        "failed_jobs": failed_jobs,
        "rejected_jobs": rejected_jobs,
        "pending_jobs": pending_jobs,
        "pages_printed": pages_printed,
        "total_collected": round(total_collected, 2),
        "pending_amount": round(pending_amount, 2),
        "breakdown": {
            "bw_pages": bw_pages,
            "color_pages": color_pages,
            "bw_binding_files": bw_binding_files,
            "bw_binding_pages": bw_binding_pages,
            "color_binding_files": color_binding_files,
            "color_binding_pages": color_binding_pages,
            "bw_stapling_files": bw_stapling_files,
            "color_stapling_files": color_stapling_files,
            "a3_pages": a3_pages,
            "double_sided_pages": double_sided_pages,
            "single_sided_pages": single_sided_pages,
        },
        "revenue_by_mode": {k: round(v, 2) for k, v in revenue_by_mode.items()},
        "transfers": {"p2p_files": p2p_files, "cloud_files": cloud_files},
        "recent_errors": recent_errors[:15],
    }


class ClearQueueIn(BaseModel):
    scope: str = "all"  # "all" | "finished"


@router.post("/desktop/clear")
def clear_desktop_queue(body: ClearQueueIn, shop: dict = Depends(require_desktop_shop)):
    db = get_db()
    statuses = (
        ["ready", "failed", "rejected"]
        if body.scope == "finished"
        else ["uploaded", "queued", "printing", "ready", "failed", "rejected"]
    )
    jobs = list(
        db.jobs.find(
            {"shop_id": shop["shop_id"], "status": {"$in": statuses}},
            {"job_id": 1, "files": 1},
        ).limit(300)
    )

    urls = []
    job_ids = []
    for j in jobs:
        job_ids.append(j["job_id"])
        for f in j.get("files", []):
            if f.get("media_url") and not f["media_url"].startswith("p2p://"):
                urls.append(f["media_url"])
        proof_url = (j.get("payment") or {}).get("screenshot_url")
        if proof_url:
            urls.append(proof_url)

    if urls:
        try:
            delete_media_urls(urls)
        except Exception:
            pass

    now = datetime.now(timezone.utc)
    if job_ids:
        db.jobs.update_many(
            {"job_id": {"$in": job_ids}},
            {"$set": {"status": "collected", "collected_at": now, "updated_at": now}},
        )
        for jid in job_ids:
            emit_event(db, shop["shop_id"], "job_updated", jid)

    return {"ok": True, "cleared": len(job_ids)}
