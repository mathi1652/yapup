import { buildDraftMessages, parseDrafts, SAMPLE_DRAFTS, SAMPLE_TRANSCRIPT } from "./lib/prompts.js";

const API = "https://api.sarvam.ai";
const hits = new Map();
function rateLimited(request) {
  const ip = request.headers.get("cf-connecting-ip") || "unknown";
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < 60000);
  recent.push(now);
  hits.set(ip, recent);
  return recent.length > 15;
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8" } });
}

async function sarvam(env, path, init) {
  const res = await fetch(API + path, {
    ...init,
    headers: { "api-subscription-key": env.SARVAM_API_KEY, ...(init.headers || {}) },
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    console.log("sarvam error", res.status, detail.slice(0, 300));
    const err = new Error(res.status === 429 ? "Too many requests right now. Wait a few seconds and try again." : "Sarvam request failed (" + res.status + "): " + detail.slice(0, 160));
    err.status = res.status;
    throw err;
  }
  return res;
}

async function transcribe(env, request) {
  if (!env.SARVAM_API_KEY) return json({ transcript: SAMPLE_TRANSCRIPT, language_code: "ta-IN", demo: true });
  const buffer = await request.arrayBuffer();
  if (!buffer.byteLength) return json({ error: "No audio received. Record or upload a clip first." }, 400);
  if (buffer.byteLength > 8 * 1024 * 1024) return json({ error: "That file is too large. Keep the clip under 30 seconds." }, 400);
  const form = new FormData();
  form.append("file", new Blob([buffer], { type: (request.headers.get("content-type") || "audio/webm").split(";")[0] }), request.headers.get("x-filename") || "voice-note.webm");
  form.append("model", "saaras:v4");
  form.append("mode", "translit");
  form.append("language_code", request.headers.get("x-language") || "unknown");
  const data = await (await sarvam(env, "/speech-to-text", { method: "POST", body: form })).json();
  if (!data.transcript?.trim()) return json({ error: "Could not hear anything clear in that clip. Try again a little louder." }, 400);
  return json({ transcript: data.transcript.trim(), language_code: data.language_code || "ta-IN" });
}

async function draftModel(env, messages) {
  const data = await (await sarvam(env, "/v1/chat/completions", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ model: "sarvam-105b", messages, reasoning_effort: null, temperature: 0.6, max_tokens: 1200, response_format: { type: "json_object" } }),
  })).json();
  return parseDrafts(data.choices?.[0]?.message?.content);
}

async function drafts(env, request) {
  const { transcript, outputLanguage, include } = await request.json();
  if (!transcript?.trim()) return json({ error: "Transcript is empty. Speak or type your idea first." }, 400);
  if (transcript.length > 3000) return json({ error: "That transcript is too long for one post idea." }, 400);
  if (!env.SARVAM_API_KEY) return json({ ...SAMPLE_DRAFTS, demo: true });
  const lang = outputLanguage === "english" ? "english" : "mine";
  let result = await draftModel(env, buildDraftMessages(transcript.trim(), lang, String(include || "").slice(0, 1000)));
  if (result.x.length > 280) {
    const retry = await draftModel(env, [
      ...buildDraftMessages(transcript.trim(), lang, String(include || "").slice(0, 1000)),
      { role: "user", content: `Your previous X draft was ${result.x.length} characters, over the limit. Rewrite all drafts, and keep x under 240 characters this time: ${result.x}` },
    ]);
    if (retry.x.length < result.x.length) result = retry;
  }
  return json(result);
}

async function tts(env, request) {
  const { text, languageCode } = await request.json();
  if (!text?.trim()) return json({ error: "Nothing to read out." }, 400);
  if (!env.SARVAM_API_KEY) return json({ error: "Demo mode, no Sarvam key set. Browser voice will read it instead.", demo: true }, 501);
  const lang = languageCode || "en-IN";
  const speakers = { "ta-IN": env.SARVAM_TTS_SPEAKER_TA || "gokul_ta_narration", "en-IN": env.SARVAM_TTS_SPEAKER_EN || "simran_en_customer", "hi-IN": "ishita_hi_devotional", "te-IN": "kavitha_te_conversation" };
  const data = await (await sarvam(env, "/text-to-speech", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      text: text.trim().slice(0, 2400),
      target_language_code: lang,
      model: env.SARVAM_TTS_MODEL || "bulbul:v4-flash",
      ...(speakers[lang] ? { speaker: speakers[lang] } : {}),
      output_audio_codec: "mp3",
      speech_sample_rate: 24000,
    }),
  })).json();
  const base64 = (data.audios || []).join("");
  if (!base64) return json({ error: "Voice preview came back empty. Try again." }, 500);
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  return new Response(bytes, { headers: { "content-type": "audio/mpeg" } });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      if (url.pathname.startsWith("/api/") && url.pathname !== "/api/health" && rateLimited(request)) return json({ error: "Too many requests. Wait a minute and try again." }, 429);
      if (url.pathname === "/api/health") return json({ ok: true, demoMode: !env.SARVAM_API_KEY });
      if (url.pathname === "/api/transcribe" && request.method === "POST") return await transcribe(env, request);
      if (url.pathname === "/api/drafts" && request.method === "POST") return await drafts(env, request);
      if (url.pathname === "/api/tts" && request.method === "POST") return await tts(env, request);
      if (url.pathname.startsWith("/api/")) return json({ error: "Not found." }, 404);
      return env.ASSETS.fetch(request);
    } catch (error) {
      return json({ error: error.message || "Something went wrong. Try again." }, 500);
    }
  },
};
