import hashlib
import hmac
import httpx
from fastapi import APIRouter, Header, HTTPException, Request
from pydantic import BaseModel
from app.config import (
    RAZORPAY_ENABLED,
    RAZORPAY_KEY_ID,
    RAZORPAY_KEY_SECRET,
    RAZORPAY_WEBHOOK_SECRET,
)
from app.db import emit_event, get_db

router = APIRouter(prefix="/api/payments/razorpay", tags=["payments"])


class RazorpayOrderIn(BaseModel):
    job_id: str


@router.post("/order")
def create_razorpay_order(body: RazorpayOrderIn):
    if not RAZORPAY_ENABLED or not RAZORPAY_KEY_ID or not RAZORPAY_KEY_SECRET:
        raise HTTPException(status_code=400, detail="Razorpay is not enabled")

    db = get_db()
    job = db.jobs.find_one({"job_id": body.job_id})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")

    shop = db.shops.find_one({"shop_id": job["shop_id"]})
    if not shop or not shop.get("razorpay_enabled"):
        raise HTTPException(status_code=403, detail="Razorpay is not enabled for this shop")

    amount_paise = max(100, int(round(float(job["total_price"]) * 100)))
    with httpx.Client(timeout=15.0) as client:
        res = client.post(
            "https://api.razorpay.com/v1/orders",
            auth=(RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET),
            json={
                "amount": amount_paise,
                "currency": "INR",
                "receipt": job["job_id"],
                "notes": {"shop_id": job["shop_id"], "token": str(job["token_number"])},
            },
        )
        if res.status_code >= 400:
            raise HTTPException(status_code=502, detail="Failed to create Razorpay order")
        order = res.json()

    db.jobs.update_one(
        {"job_id": job["job_id"]},
        {"$set": {"payment.razorpay_order_id": order["id"]}},
    )
    return {
        "order_id": order["id"],
        "amount_paise": amount_paise,
        "currency": "INR",
        "key_id": RAZORPAY_KEY_ID,
    }


@router.post("/webhook")
async def razorpay_webhook(
    request: Request,
    x_razorpay_signature: str = Header(default="", alias="X-Razorpay-Signature"),
):
    if not RAZORPAY_WEBHOOK_SECRET:
        raise HTTPException(status_code=500, detail="Webhook secret not configured")

    raw_body = await request.body()
    expected = hmac.new(
        RAZORPAY_WEBHOOK_SECRET.encode("utf-8"),
        raw_body,
        hashlib.sha256,
    ).hexdigest()

    if not hmac.compare_digest(expected, x_razorpay_signature):
        raise HTTPException(status_code=401, detail="Invalid webhook signature")

    payload = await request.json()
    event = payload.get("event", "")
    payment_entity = payload.get("payload", {}).get("payment", {}).get("entity", {})
    order_id = payment_entity.get("order_id")
    payment_id = payment_entity.get("id")

    if event in ("payment.captured", "order.paid") and order_id:
        db = get_db()
        job = db.jobs.find_one({"payment.razorpay_order_id": order_id})
        if job:
            db.jobs.update_one(
                {"job_id": job["job_id"]},
                {
                    "$set": {
                        "payment.status": "paid",
                        "payment.txn_ref": payment_id,
                    }
                },
            )
            emit_event(db, job["shop_id"], "job_updated", job["job_id"])

    return {"ok": True}
