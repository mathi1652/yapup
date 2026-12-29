import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { demoMode, generateDrafts, synthesizeSpeech, transcribeAudio } from "./lib/sarvam.js";

const root = fileURLToPath(new URL("./public/", import.meta.url));
const port = process.env.PORT || 3000;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
};

// Simple per-IP rate limit so a public demo link cannot burn through credits.
const hits = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < 60_000);
  recent.push(now);
  hits.set(ip, recent);
  return recent.length > 20;
}

function readBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error("That file is too large. Keep the clip under 30 seconds."));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function sendJson(res, status, body) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const ip = req.headers["x-forwarded-for"]?.split(",")[0]?.trim() || req.socket.remoteAddress || "local";

  try {
    if (url.pathname === "/api/health") {
      return sendJson(res, 200, { ok: true, demoMode });
    }

    if (url.pathname.startsWith("/api/") && rateLimited(ip)) {
      return sendJson(res, 429, { error: "Too many requests. Wait a minute and try again." });
    }

    if (url.pathname === "/api/transcribe" && req.method === "POST") {
      const buffer = await readBody(req, 8 * 1024 * 1024);
      if (!buffer.length) return sendJson(res, 400, { error: "No audio received. Record or upload a clip first." });
      const result = await transcribeAudio(
        buffer,
        req.headers["x-filename"] || "voice-note.webm",
        req.headers["content-type"] || "audio/webm",
        req.headers["x-language"] || "unknown",
      );
      return sendJson(res, 200, result);
    }

    if (url.pathname === "/api/drafts" && req.method === "POST") {
      const { transcript, outputLanguage } = JSON.parse((await readBody(req, 64 * 1024)).toString("utf8"));
      if (!transcript?.trim()) return sendJson(res, 400, { error: "Transcript is empty. Speak or type your idea first." });
      if (transcript.length > 3000) return sendJson(res, 400, { error: "That transcript is too long for one post idea." });
      const drafts = await generateDrafts(transcript.trim(), outputLanguage === "english" ? "english" : "mine");
      return sendJson(res, 200, drafts);
    }

    if (url.pathname === "/api/tts" && req.method === "POST") {
      const { text, languageCode } = JSON.parse((await readBody(req, 64 * 1024)).toString("utf8"));
      if (!text?.trim()) return sendJson(res, 400, { error: "Nothing to read out." });
      const audio = await synthesizeSpeech(text.trim(), languageCode);
      if (!audio) return sendJson(res, 501, { error: "Demo mode, no Sarvam key set. Browser voice will read it instead.", demo: true });
      res.writeHead(200, { "content-type": "audio/mpeg" });
      return res.end(audio);
    }

    if (req.method !== "GET") return sendJson(res, 405, { error: "Method not allowed." });

    const file = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
    if (file.includes("..")) return sendJson(res, 400, { error: "Bad path." });
    const data = await readFile(join(root, file));
    res.writeHead(200, { "content-type": MIME[extname(file)] || "application/octet-stream" });
    return res.end(data);
  } catch (error) {
    if (error.code === "ENOENT") return sendJson(res, 404, { error: "Not found." });
    return sendJson(res, 500, { error: error.message || "Something went wrong. Try again." });
  }
});

server.listen(port, () => {
  console.log(`YapUp running at http://localhost:${port}${demoMode ? " (demo mode, no SARVAM_API_KEY)" : ""}`);
});
