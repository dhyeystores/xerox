const isLocal =
  window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1";

window.APP_CONFIG = {
  // Uses same-origin ("") when deployed on Vercel; localhost:8000 for local dev
  API_BASE:
    window.localStorage.getItem("PRINTSHOP_API_BASE") ||
    (isLocal ? "http://localhost:8000" : ""),
  MAX_FILE_MB: 20,
  ALLOWED_EXTS: ["pdf", "doc", "docx", "ppt", "pptx", "xls", "xlsx", "jpg", "jpeg", "png", "txt"],
};
