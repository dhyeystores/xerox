const ALLOWED_EXTS = new Set([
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
]);

const BLOCKED_EXTS = new Set([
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
]);

function corsHeaders(request, env) {
  const origin = request.headers.get("Origin") || "";
  const allowed = (env.ALLOWED_ORIGIN || "*").split(",").map((s) => s.trim());
  const allowOrigin =
    allowed.includes("*") || allowed.includes(origin) ? origin || "*" : allowed[0];

  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-Upload-Ticket",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

function jsonResponse(data, status, request, env) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...corsHeaders(request, env),
    },
  });
}

function base64UrlToBytes(b64url) {
  const padded = b64url.replace(/-/g, "+").replace(/_/g, "/") +
    "=".repeat((4 - (b64url.length % 4)) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

async function verifyTicket(ticket, secret) {
  if (!ticket || !secret) return null;
  const parts = ticket.split(".");
  if (parts.length !== 2) return null;

  const [payloadB64, sigB64] = parts;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"]
  );

  const sigBytes = base64UrlToBytes(sigB64);
  const dataBytes = new TextEncoder().encode(payloadB64);
  const valid = await crypto.subtle.verify("HMAC", key, sigBytes, dataBytes);
  if (!valid) return null;

  try {
    const payloadJson = new TextDecoder().decode(base64UrlToBytes(payloadB64));
    const payload = JSON.parse(payloadJson);
    const now = Math.floor(Date.now() / 1000);
    if (!payload.exp || payload.exp < now) return null;
    if (!payload.shop_id || !payload.jti) return null;
    return payload;
  } catch {
    return null;
  }
}

function getExtension(filename) {
  const idx = filename.lastIndexOf(".");
  if (idx === -1) return "";
  return filename.slice(idx + 1).toLowerCase();
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(request, env) });
    }

    const url = new URL(request.url);
    if (url.pathname !== "/api/upload" || request.method !== "POST") {
      return jsonResponse({ success: false, error: "Not found" }, 404, request, env);
    }

    const ticketHeader = request.headers.get("X-Upload-Ticket");
    const payload = await verifyTicket(ticketHeader, env.UPLOAD_TICKET_SECRET);
    if (!payload) {
      return jsonResponse(
        { success: false, error: "Invalid or expired upload ticket" },
        401,
        request,
        env
      );
    }

    let formData;
    try {
      formData = await request.formData();
    } catch {
      return jsonResponse(
        { success: false, error: "Expected multipart/form-data" },
        400,
        request,
        env
      );
    }

    const file = formData.get("file");
    if (!file || typeof file === "string") {
      return jsonResponse(
        { success: false, error: "Missing file field" },
        400,
        request,
        env
      );
    }

    const maxFileMb = Number(env.MAX_FILE_MB || "20");
    const maxBytes = Math.min(
      maxFileMb * 1024 * 1024,
      Number(payload.max_size || maxFileMb * 1024 * 1024)
    );

    if (file.size > maxBytes) {
      return jsonResponse(
        {
          success: false,
          error: `File is over ${maxFileMb} MB. Please compress or split it, or share it with the shop directly.`,
        },
        413,
        request,
        env
      );
    }

    const ext = getExtension(file.name || "");
    if (BLOCKED_EXTS.has(ext) || !ALLOWED_EXTS.has(ext)) {
      return jsonResponse(
        { success: false, error: `File type .${ext || "unknown"} is not allowed` },
        400,
        request,
        env
      );
    }

    const upstreamForm = new FormData();
    upstreamForm.append("file", file, file.name);

    const upstreamHeaders = {};
    if (env.MEDIA_API_KEY) {
      upstreamHeaders["X-API-Key"] = env.MEDIA_API_KEY;
    }

    const upstreamRes = await fetch(env.MEDIA_UPSTREAM_URL, {
      method: "POST",
      headers: upstreamHeaders,
      body: upstreamForm,
    });

    const bodyText = await upstreamRes.text();
    console.log(
      JSON.stringify({
        event: "upload_forwarded",
        shop_id: payload.shop_id,
        jti: payload.jti,
        ext,
        size: file.size,
        upstream_status: upstreamRes.status,
      })
    );

    return new Response(bodyText, {
      status: upstreamRes.status,
      headers: {
        "Content-Type": upstreamRes.headers.get("Content-Type") || "application/json",
        ...corsHeaders(request, env),
      },
    });
  },
};
