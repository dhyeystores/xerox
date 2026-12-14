import os
from collections import defaultdict
from dotenv import load_dotenv
from fastapi import FastAPI, Header, HTTPException, WebSocket, WebSocketDisconnect
from pydantic import BaseModel

load_dotenv()
RELAY_SECRET = os.getenv("RELAY_SECRET", "")

app = FastAPI(title="PrintShop WebSocket Relay", version="1.0.0")
connections: dict[str, set[WebSocket]] = defaultdict(set)


class PublishIn(BaseModel):
    event_id: int
    shop_id: str
    type: str
    job_id: str


@app.get("/health")
def health():
    return {"ok": True, "shops": len(connections)}


@app.websocket("/ws/{shop_id}")
async def ws_endpoint(websocket: WebSocket, shop_id: str):
    await websocket.accept()
    connections[shop_id].add(websocket)
    try:
        while True:
            msg = await websocket.receive_text()
            if msg == "ping":
                await websocket.send_text("pong")
    except WebSocketDisconnect:
        connections[shop_id].discard(websocket)


@app.post("/publish")
async def publish_event(
    body: PublishIn,
    x_relay_secret: str = Header(default="", alias="X-Relay-Secret"),
):
    if RELAY_SECRET and x_relay_secret != RELAY_SECRET:
        raise HTTPException(status_code=401, detail="Invalid relay secret")

    dead = []
    payload = body.model_dump()
    for ws in list(connections.get(body.shop_id, set())):
        try:
            await ws.send_json(payload)
        except Exception:
            dead.append(ws)
    for ws in dead:
        connections[body.shop_id].discard(ws)

    return {"ok": True, "delivered": len(connections.get(body.shop_id, set()))}
