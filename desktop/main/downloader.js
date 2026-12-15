const fs = require("fs");
const path = require("path");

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

function sanitizeFilename(name) {
  const base = path.basename(name || "document");
  return base.replace(/[^a-zA-Z0-9._\- ]+/g, "_").slice(0, 140) || "document";
}

function verifyMagicBytes(filePath, ext) {
  const fd = fs.openSync(filePath, "r");
  try {
    const buf = Buffer.alloc(16);
    const bytesRead = fs.readSync(fd, buf, 0, 16, 0);
    if (bytesRead === 0) return false;

    // Reject Windows PE executables (MZ) and ELF binaries
    if (buf[0] === 0x4d && buf[1] === 0x5a) return false;
    if (buf[0] === 0x7f && buf[1] === 0x45 && buf[2] === 0x4c && buf[3] === 0x46) return false;

    if (ext === "pdf") {
      return buf.slice(0, 5).toString("ascii") === "%PDF-";
    }
    if (ext === "png") {
      return buf.slice(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    }
    if (ext === "jpg" || ext === "jpeg") {
      return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    }
    if (ext === "docx" || ext === "pptx" || ext === "xlsx") {
      return buf.slice(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
    }
    if (ext === "doc" || ext === "ppt" || ext === "xls") {
      return buf.slice(0, 4).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0]));
    }
    if (ext === "txt") {
      return !buf.slice(0, bytesRead).includes(0x00);
    }
    return false;
  } finally {
    fs.closeSync(fd);
  }
}

async function downloadFileWithRetry(url, destPath, expectedSize, retries = 3) {
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  let lastErr;

  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Download failed: HTTP ${res.status}`);
      const arrayBuf = await res.arrayBuffer();
      const buffer = Buffer.from(arrayBuf);
      if (expectedSize && buffer.length !== expectedSize) {
        throw new Error(`Size mismatch: expected ${expectedSize}, got ${buffer.length}`);
      }
      fs.writeFileSync(destPath, buffer);
      return destPath;
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 1000 * attempt));
      }
    }
  }
  throw lastErr;
}

function countPdfPagesLocal(filePath) {
  try {
    const content = fs.readFileSync(filePath, "latin1");
    const matches = content.match(/\/Type\s*\/Page\b(?!s)/g);
    return matches ? matches.length : 0;
  } catch {
    return 0;
  }
}

async function downloadJobFiles(job, downloadRoot) {
  const tokenDir = path.join(downloadRoot, String(job.token_number));
  const customerPrefix = sanitizeFilename(job.customer_name || "Customer").replace(/\s+/g, "_");
  const results = [];

  for (const f of job.files || []) {
    const ext = (f.ext || "").toLowerCase().replace(/^\./, "");
    if (!ALLOWED_EXTS.has(ext)) {
      results.push({ file_id: f.file_id, ok: false, error: `Blocked extension .${ext}` });
      continue;
    }

    const safeName = `${customerPrefix}_${sanitizeFilename(f.original_name)}`;
    const destPath = path.join(tokenDir, safeName);

    try {
      if (f.media_url && f.media_url.startsWith("p2p://")) {
        const rel = f.media_url.slice("p2p://".length);
        const [sessionId, ...nameParts] = rel.split("/");
        const p2pName = sanitizeFilename(nameParts.join("/"));
        const p2pPath = path.join(downloadRoot, "p2p", sanitizeFilename(sessionId), p2pName);
        if (!fs.existsSync(p2pPath)) {
          throw new Error("P2P file not found on disk");
        }
        fs.mkdirSync(tokenDir, { recursive: true });
        fs.copyFileSync(p2pPath, destPath);
      } else if (!fs.existsSync(destPath) || (f.size && fs.statSync(destPath).size !== f.size)) {
        await downloadFileWithRetry(f.media_url, destPath, f.size);
      }
      if (!verifyMagicBytes(destPath, ext)) {
        fs.unlinkSync(destPath);
        results.push({
          file_id: f.file_id,
          ok: false,
          error: "File signature failed safety check (magic bytes mismatch)",
        });
        continue;
      }
      let localPageCount = null;
      let pageMismatch = false;
      if (ext === "pdf") {
        localPageCount = countPdfPagesLocal(destPath);
        if (localPageCount > 0 && localPageCount !== Number(f.page_count)) {
          pageMismatch = true;
        }
      }
      results.push({
        file_id: f.file_id,
        ok: true,
        localPath: destPath,
        localPageCount,
        pageMismatch,
      });
    } catch (err) {
      results.push({ file_id: f.file_id, ok: false, error: err.message });
    }
  }
  return results;
}

function saveP2PFile(sessionId, originalName, ext, buffer, downloadRoot) {
  const cleanExt = (ext || "").toLowerCase().replace(/^\./, "");
  if (!ALLOWED_EXTS.has(cleanExt)) {
    return { ok: false, error: `Blocked extension .${cleanExt}` };
  }
  const safeSession = sanitizeFilename(sessionId);
  const safeName = sanitizeFilename(originalName);
  const destPath = path.join(downloadRoot, "p2p", safeSession, safeName);
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  fs.writeFileSync(destPath, Buffer.from(buffer));

  if (!verifyMagicBytes(destPath, cleanExt)) {
    fs.unlinkSync(destPath);
    return { ok: false, error: "File signature failed safety check" };
  }
  return {
    ok: true,
    localPath: destPath,
    media_url: `p2p://${safeSession}/${safeName}`,
  };
}

module.exports = { downloadJobFiles, verifyMagicBytes, saveP2PFile };
