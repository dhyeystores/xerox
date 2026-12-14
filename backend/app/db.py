from datetime import datetime, timezone
import httpx
from pymongo import MongoClient, ReturnDocument, ASCENDING
from app.config import MONGODB_URI, MONGODB_DB, REALTIME_RELAY_URL, REALTIME_RELAY_SECRET

_client = None
_indexes_ready = False


def get_db():
    global _client, _indexes_ready
    if not MONGODB_URI:
        raise RuntimeError("MONGODB_URI is not configured")
    if _client is None:
        _client = MongoClient(MONGODB_URI, serverSelectionTimeoutMS=5000)
    db = _client[MONGODB_DB]
    if not _indexes_ready:
        ensure_indexes(db)
        _indexes_ready = True
    return db


def ensure_indexes(db):
    db.shops.create_index([("shop_id", ASCENDING)], unique=True)
    db.jobs.create_index([("job_id", ASCENDING)], unique=True)
    db.jobs.create_index([("shop_id", ASCENDING), ("status", ASCENDING)])
    db.jobs.create_index(
        [("shop_id", ASCENDING), ("idempotency_key", ASCENDING)],
        unique=True,
        sparse=True,
    )
    db.events.create_index([("event_id", ASCENDING)], unique=True)
    db.events.create_index([("shop_id", ASCENDING), ("event_id", ASCENDING)])
    db.upload_tickets.create_index([("jti", ASCENDING)], unique=True)


def next_event_id(db) -> int:
    doc = db.counters.find_one_and_update(
        {"_id": "event_seq"},
        {"$inc": {"seq": 1}},
        upsert=True,
        return_document=ReturnDocument.AFTER,
    )
    return int(doc["seq"])


def next_token_number(db, shop_id: str) -> int:
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    key = f"token:{shop_id}:{today}"
    doc = db.counters.find_one_and_update(
        {"_id": key},
        {"$inc": {"seq": 1}},
        upsert=True,
        return_document=ReturnDocument.AFTER,
    )
    return int(doc["seq"])


def emit_event(db, shop_id: str, event_type: str, job_id: str) -> int:
    event_id = next_event_id(db)
    db.events.insert_one(
        {
            "event_id": event_id,
            "shop_id": shop_id,
            "type": event_type,
            "job_id": job_id,
            "ts": datetime.now(timezone.utc),
        }
    )
    if REALTIME_RELAY_URL:
        try:
            httpx.post(
                f"{REALTIME_RELAY_URL}/publish",
                headers={"X-Relay-Secret": REALTIME_RELAY_SECRET},
                json={
                    "event_id": event_id,
                    "shop_id": shop_id,
                    "type": event_type,
                    "job_id": job_id,
                },
                timeout=2.0,
            )
        except Exception:
            pass
    return event_id
