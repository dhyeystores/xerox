import os
from dotenv import load_dotenv

load_dotenv()

MONGODB_URI = os.getenv("MONGODB_URI", "")
MONGODB_DB = os.getenv("MONGODB_DB", "printshop")

MEDIA_BASE = os.getenv("MEDIA_BASE", "https://media-hosting.dhyeyp254.workers.dev").rstrip("/")
MEDIA_UPLOAD_PROXY_URL = os.getenv("MEDIA_UPLOAD_PROXY_URL", "").rstrip("/")
MEDIA_API_KEY = os.getenv("MEDIA_API_KEY", "")
UPLOAD_TICKET_SECRET = os.getenv("UPLOAD_TICKET_SECRET", "dev-secret-change-me")

MAX_FILE_MB = int(os.getenv("MAX_FILE_MB", "4" if not MEDIA_UPLOAD_PROXY_URL else "20"))
MAX_FILE_BYTES = MAX_FILE_MB * 1024 * 1024

POLL_HOLD_SECONDS = int(os.getenv("POLL_HOLD_SECONDS", "25"))
JOB_EXPIRY_HOURS = int(os.getenv("JOB_EXPIRY_HOURS", "24"))
CRON_SECRET = os.getenv("CRON_SECRET", "")
ADMIN_SECRET = os.getenv("ADMIN_SECRET", "")

RAZORPAY_ENABLED = os.getenv("RAZORPAY_ENABLED", "false").lower() == "true"
RAZORPAY_KEY_ID = os.getenv("RAZORPAY_KEY_ID", "")
RAZORPAY_KEY_SECRET = os.getenv("RAZORPAY_KEY_SECRET", "")
RAZORPAY_WEBHOOK_SECRET = os.getenv("RAZORPAY_WEBHOOK_SECRET", "")

REALTIME_RELAY_URL = os.getenv("REALTIME_RELAY_URL", "").rstrip("/")
REALTIME_RELAY_SECRET = os.getenv("REALTIME_RELAY_SECRET", "")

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
