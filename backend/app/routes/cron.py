import hmac
from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Header, HTTPException, Query
from app.config import CRON_SECRET
from app.db import emit_event, get_db
from app.media_client import delete_media_urls

router = APIRouter(prefix="/api", tags=["cron"])


@router.get("/cron/cleanup")
def cleanup_expired(
    authorization: str = Header(default=""),
    key: str = Query(default=""),
):
    if CRON_SECRET:
        expected_bearer = f"Bearer {CRON_SECRET}"
        bearer_ok = hmac.compare_digest(authorization, expected_bearer)
        query_ok = hmac.compare_digest(key, CRON_SECRET)
        if not (bearer_ok or query_ok):
            raise HTTPException(status_code=401, detail="Unauthorized")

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

    urls_to_delete = []
    expired_ids = []
    for job in expired_jobs:
        expired_ids.append(job["job_id"])
        for f in job.get("files", []):
            if f.get("media_url"):
                urls_to_delete.append(f["media_url"])
        proof_url = (job.get("payment") or {}).get("screenshot_url")
        if proof_url:
            urls_to_delete.append(proof_url)

    delete_result = {"success": True, "deleted": 0}
    if urls_to_delete:
        try:
            delete_result = delete_media_urls(urls_to_delete)
        except Exception as exc:
            delete_result = {"success": False, "error": str(exc)}

    if expired_ids:
        db.jobs.update_many(
            {"job_id": {"$in": expired_ids}},
            {"$set": {"status": "expired", "updated_at": now}},
        )
        for job in expired_jobs:
            emit_event(db, job["shop_id"], "job_updated", job["job_id"])

    ticket_cutoff = now - timedelta(hours=1)
    tickets_deleted = db.upload_tickets.delete_many(
        {"created_at": {"$lte": ticket_cutoff}}
    ).deleted_count

    return {
        "ok": True,
        "expired_jobs": len(expired_ids),
        "tickets_cleaned": tickets_deleted,
        "media_delete": delete_result,
    }
