window.APP_CONFIG = {
  // Set to your deployed Vercel backend URL, or "" if served on the same origin
  API_BASE: window.localStorage.getItem("PRINTSHOP_API_BASE") || "http://localhost:8000",
  MAX_FILE_MB: 20,
  ALLOWED_EXTS: ["pdf", "doc", "docx", "ppt", "pptx", "xls", "xlsx", "jpg", "jpeg", "png", "txt"],
};
