// POST /api/speech -> Proxies synchronous English Text-to-Speech via POST /v1/audio/speech
//
// TRANSPARENCY NOTE ON VERIFIED VS UNVERIFIED SCHEMA FIELDS:
// - Verified from official docs (https://docs.sign-speak.com/ & https://docs.sign-speak.com/guides/limits):
//   * Endpoint path: POST https://api.sign-speak.com/v1/audio/speech
//   * Execution: Synchronous ("Speech is the one synchronous endpoint") returning MP3 audio
//   * Input length cap: 4,096 characters ("Text to speech input: 4,096 characters")
// - Unverified exact JSON key names (Mintlify reference page /guides/text-to-speech blocked automated crawling):
//   * Whether the request body uses `text` or `input` (and optional `model` / `voice`).
//   * Once your API key is generated, verify exact fields via:
//     curl https://api.sign-speak.com/v1/openapi.json | grep -A 35 '"/audio/speech"'
//   * To make integration seamless, this proxy sends `{ text }` first, and if Sign-Speak returns 400/422
//     mentioning `input` or `model`, automatically retries once with `{ input }` (and optional voice/model),
//     or returns a clean fallback indicator so the browser can speak aloud via native Web Speech API.

import {
  checkRateLimit,
  getSecretKey,
  readJsonBody,
  sendJson,
  signSpeakFetch
} from "./_utils.js";

const speechAudioCache = new Map();

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return sendJson(res, 405, { error: "Method not allowed. Use POST /api/speech." });
  }

  const apiKey = getSecretKey();
  if (!apiKey) {
    return sendJson(res, 503, {
      configured: false,
      ok: false,
      mode: "demo",
      endpoint: "POST /v1/audio/speech",
      error:
        "SIGN_SPEAK_API_KEY is not configured. Client will use labeled browser speech synthesis fallback."
    });
  }

  const limit = checkRateLimit(req);
  if (!limit.allowed) {
    return sendJson(res, 429, {
      configured: true,
      ok: false,
      endpoint: "POST /v1/audio/speech",
      error: `Rate limit reached. Please wait ${limit.retryAfterSeconds}s.`
    });
  }

  let body;
  try {
    body = await readJsonBody(req, 512 * 1024);
  } catch (err) {
    return sendJson(res, 400, { configured: true, ok: false, error: err.message });
  }

  const text = (body.text || "").trim();
  if (!text) {
    return sendJson(res, 400, {
      configured: true,
      ok: false,
      error: "Missing text to synthesize."
    });
  }
  if (text.length > 1200) {
    return sendJson(res, 400, {
      configured: true,
      ok: false,
      error: "Text exceeds 1,200-character nurse readout guardrail (API max is 4,096 chars)."
    });
  }

  const voice = (body.voice || process.env.SIGN_SPEAK_TTS_VOICE || "").trim();
  const model = (body.model || process.env.SIGN_SPEAK_TTS_MODEL || "").trim();
  const cacheKey = `${voice}::${model}::${text}`;

  if (speechAudioCache.has(cacheKey)) {
    const cached = speechAudioCache.get(cacheKey);
    return sendJson(res, 200, {
      configured: true,
      ok: true,
      mode: "live_cached",
      endpoint: "POST /v1/audio/speech (server MP3 cache hit)",
      latencyMs: 1,
      mimeType: cached.mimeType,
      audioBase64: cached.audioBase64
    });
  }

  const baseExtras = {};
  if (voice) baseExtras.voice = voice;
  if (model) baseExtras.model = model;

  // Attempt 1: { text: "...", ... }
  let ttsRes = await signSpeakFetch("/audio/speech", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, ...baseExtras }),
    expectBinary: true
  });

  // Attempt 2 fallback if OpenAPI contract expects `input` instead of `text`
  if (!ttsRes.ok && (ttsRes.status === 400 || ttsRes.status === 422)) {
    const retryRes = await signSpeakFetch("/audio/speech", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ input: text, ...baseExtras }),
      expectBinary: true
    });
    if (retryRes.ok) {
      ttsRes = retryRes;
    }
  }

  if (!ttsRes.ok) {
    return sendJson(res, ttsRes.status || 502, {
      configured: true,
      ok: false,
      endpoint: "POST /v1/audio/speech",
      latencyMs: ttsRes.latencyMs,
      errorCode: ttsRes.errorCode,
      error: `${ttsRes.errorMessage} (Verify exact TTS body fields via GET https://api.sign-speak.com/v1/openapi.json)`
    });
  }

  let audioBase64 = "";
  let mimeType = ttsRes.contentType || "audio/mpeg";
  if (ttsRes.binaryBuffer) {
    audioBase64 = ttsRes.binaryBuffer.toString("base64");
  } else if (ttsRes.data?.audio || ttsRes.data?.data) {
    audioBase64 = ttsRes.data.audio || ttsRes.data.data;
  }

  if (audioBase64 && speechAudioCache.size < 40) {
    speechAudioCache.set(cacheKey, { mimeType, audioBase64 });
  }

  return sendJson(res, 200, {
    configured: true,
    ok: true,
    mode: "live",
    endpoint: "POST /v1/audio/speech",
    latencyMs: ttsRes.latencyMs,
    rateLimit: ttsRes.rateLimit,
    mimeType,
    audioBase64
  });
}
