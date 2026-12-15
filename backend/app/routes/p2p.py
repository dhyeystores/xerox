import uuid
from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from app.auth import require_desktop_shop
from app.db import emit_event, get_db

router = APIRouter(prefix="/api/p2p", tags=["p2p"])


class P2POfferIn(BaseModel):
    shop_id: str
    offer: dict


class P2PAnswerIn(BaseModel):
    answer: dict


@router.post("/offer")
def create_p2p_offer(body: P2POfferIn):
    db = get_db()
    shop = db.shops.find_one({"shop_id": body.shop_id})
    if not shop:
        raise HTTPException(status_code=404, detail="Shop not found")
    if not shop.get("is_open", True):
        raise HTTPException(status_code=403, detail="Shop is currently closed")

    session_id = uuid.uuid4().hex[:16]
    now = datetime.now(timezone.utc)
    db.p2p_sessions.insert_one(
        {
            "session_id": session_id,
            "shop_id": body.shop_id,
            "offer": body.offer,
            "answer": None,
            "created_at": now,
            "expires_at": now + timedelta(minutes=5),
        }
    )
    emit_event(db, body.shop_id, "p2p_offer", session_id)
    return {"session_id": session_id}


@router.get("/offer/{session_id}")
def get_p2p_offer(session_id: str, shop: dict = Depends(require_desktop_shop)):
    db = get_db()
    sess = db.p2p_sessions.find_one(
        {"session_id": session_id, "shop_id": shop["shop_id"]},
        {"_id": 0},
    )
    if not sess:
        raise HTTPException(status_code=404, detail="P2P session not found")
    return {"session_id": session_id, "offer": sess["offer"]}


@router.post("/answer/{session_id}")
def post_p2p_answer(
    session_id: str,
    body: P2PAnswerIn,
    shop: dict = Depends(require_desktop_shop),
):
    db = get_db()
    res = db.p2p_sessions.update_one(
        {"session_id": session_id, "shop_id": shop["shop_id"]},
        {"$set": {"answer": body.answer}},
    )
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="P2P session not found")
    return {"ok": True}


@router.get("/answer/{session_id}")
def get_p2p_answer(session_id: str):
    db = get_db()
    sess = db.p2p_sessions.find_one({"session_id": session_id}, {"_id": 0, "answer": 1})
    if not sess:
        raise HTTPException(status_code=404, detail="P2P session not found")
    return {"ready": sess.get("answer") is not None, "answer": sess.get("answer")}
