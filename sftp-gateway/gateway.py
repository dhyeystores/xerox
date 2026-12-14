"""Watches an SFTP drop folder, uploads new files to the media host, and creates print jobs."""
import os
import shutil
import time
import uuid
import httpx
from dotenv import load_dotenv

load_dotenv()

BACKEND_URL = os.getenv("BACKEND_URL", "http://localhost:8000").rstrip("/")
SHOP_ID = os.getenv("SHOP_ID", "demo-shop")
WATCH_DIR = os.getenv("WATCH_DIR", "./sftp-drop")
POLL_INTERVAL_SEC = int(os.getenv("POLL_INTERVAL_SEC", "5"))
CUSTOMER_NAME = os.getenv("CUSTOMER_NAME", "Bulk SFTP Client")
CUSTOMER_PHONE = os.getenv("CUSTOMER_PHONE", "0000000000")

ALLOWED_EXTS = {
    "pdf", "doc", "docx", "ppt", "pptx", "xls", "xlsx", "jpg", "jpeg", "png", "txt"
}


def process_file(file_path: str):
    filename = os.path.basename(file_path)
    ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    if ext not in ALLOWED_EXTS:
        raise ValueError(f"Unsupported extension .{ext}")

    size = os.path.getsize(file_path)
    if size <= 0:
        raise ValueError("Empty file")

    with httpx.Client(timeout=60.0) as client:
        ticket_res = client.post(
            f"{BACKEND_URL}/api/upload-ticket",
            json={"shop_id": SHOP_ID},
        )
        ticket_res.raise_for_status()
        ticket_data = ticket_res.json()

        with open(file_path, "rb") as f:
            upload_res = client.post(
                ticket_data["upload_url"],
                headers={"X-Upload-Ticket": ticket_data["ticket"]},
                files={"file": (filename, f, "application/octet-stream")},
            )
        upload_res.raise_for_status()
        media_url = upload_res.json()["url"]

        job_res = client.post(
            f"{BACKEND_URL}/api/jobs",
            json={
                "shop_id": SHOP_ID,
                "idempotency_key": f"sftp-{uuid.uuid4().hex}",
                "customer_name": CUSTOMER_NAME,
                "customer_phone": CUSTOMER_PHONE,
                "notes": "Submitted via SFTP gateway",
                "payment_mode": "counter",
                "files": [
                    {
                        "original_name": filename,
                        "ext": ext,
                        "mime": "application/octet-stream",
                        "size": size,
                        "media_url": media_url,
                        "pages_known": False,
                        "page_count": 1,
                        "page_count_source": "manual",
                        "options": {
                            "copies": 1,
                            "color": "bw",
                            "sides": "single",
                            "paper": "A4",
                            "page_range": "all",
                            "pages_per_sheet": 1,
                            "binding": False,
                            "stapling": False,
                        },
                    }
                ],
            },
        )
        job_res.raise_for_status()
        return job_res.json()


def main():
    processed_dir = os.path.join(WATCH_DIR, "processed")
    failed_dir = os.path.join(WATCH_DIR, "failed")
    os.makedirs(WATCH_DIR, exist_ok=True)
    os.makedirs(processed_dir, exist_ok=True)
    os.makedirs(failed_dir, exist_ok=True)

    print(f"Watching {os.path.abspath(WATCH_DIR)} for shop={SHOP_ID}...")
    while True:
        for entry in os.scandir(WATCH_DIR):
            if not entry.is_file() or entry.name.startswith("."):
                continue
            try:
                job = process_file(entry.path)
                print(f"Created job #{job['token_number']} ({job['job_id']}) for {entry.name}")
                shutil.move(entry.path, os.path.join(processed_dir, entry.name))
            except Exception as exc:
                print(f"Failed {entry.name}: {exc}")
                shutil.move(entry.path, os.path.join(failed_dir, entry.name))
        time.sleep(POLL_INTERVAL_SEC)


if __name__ == "__main__":
    main()
