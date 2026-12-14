import httpx
from app.config import MEDIA_BASE, MEDIA_API_KEY


def delete_media_urls(urls: list[str]) -> dict:
    clean_urls = [u for u in urls if u and u.startswith(MEDIA_BASE)]
    if not clean_urls:
        return {"success": True, "deleted": 0}
    if not MEDIA_API_KEY:
        return {"success": False, "error": "MEDIA_API_KEY not configured"}

    with httpx.Client(timeout=15.0) as client:
        res = client.post(
            f"{MEDIA_BASE}/api/delete",
            headers={"X-API-Key": MEDIA_API_KEY, "Content-Type": "application/json"},
            json={"urls": clean_urls},
        )
        res.raise_for_status()
        return res.json()
