import os
from dotenv import load_dotenv

load_dotenv()

MONGODB_URI = os.getenv("MONGODB_URI", "")
MONGODB_DB = os.getenv("MONGODB_DB", "printshop")

MEDIA_BASE = os.getenv("MEDIA_BASE", "https://media-hosting.dhyeyp254.workers.dev").rstrip("/")
MEDIA_UPLOAD_PROXY_URL = os.getenv(
    "MEDIA_UPLOAD_PROXY_URL",
    f"{MEDIA_BASE}/api/upload",
)
MEDIA_API_KEY = os.getenv("MEDIA_API_KEY", "")
UPLOAD_TICKET_SECRET = os.getenv("UPLOAD_TICKET_SECRET", "dev-secret-change-me")

MAX_FILE_MB = int(os.getenv("MAX_FILE_MB", "20"))
MAX_FILE_BYTES = MAX_FILE_MB * 1024 * 1024

POLL_HOLD_SECONDS = int(os.getenv("POLL_HOLD_SECONDS", "25"))
JOB_EXPIRY_HOURS = int(os.getenv("JOB_EXPIRY_HOURS", "24"))
CRON_SECRET = os.getenv("CRON_SECRET", "")

ALLOWED_ORIGINS = [
    o.strip() for o in os.getenv("ALLOWED_ORIGINS", "*").split(",") if o.strip()
]

ALLOWED_EXTENSIONS = {
    "pdf",
    "doc",
    "docx",
    "ppt",
    "pptx",
    "xls",
    "xlsx",
    "jpg",
    "jpeg",
    "png",
    "txt",
}

BLOCKED_EXTENSIONS = {
    "bat",
    "exe",
    "cmd",
    "ps1",
    "js",
    "vbs",
    "msi",
    "scr",
    "jar",
    "com",
    "sh",
}
