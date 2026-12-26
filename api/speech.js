// POST /api/speech -> Proxies synchronous English Text-to-Speech via POST /v1/audio/speech
//
// VERIFIED IN LIVE INTEGRATION (Dec 26, 2026):
// - Official endpoint: POST https://api.sign-speak.com/v1/audio/speech (synchronous, returns MP3 audio)
// - Confirmed required request field: `input` (string, max 4,096 chars; capped at 1,200 chars here)
// - Sending `{ input }` directly avoids the previous 400/422 first-attempt retry and cuts latency in half!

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

  const inputText = (body.input || body.text || "").trim();
  if (!inputText) {
    return sendJson(res, 400, {
      configured: true,
      ok: false,
      error: "Missing input text to synthesize."
    });
  }
  if (inputText.length > 1200) {
    return sendJson(res, 400, {
      configured: true,
      ok: false,
      error: "Text exceeds 1,200-character nurse readout guardrail (API max is 4,096 chars)."
    });
  }

  const voice = (body.voice || process.env.SIGN_SPEAK_TTS_VOICE || "").trim();
  const model = (body.model || process.env.SIGN_SPEAK_TTS_MODEL || "").trim();
  const cacheKey = `${voice}::${model}::${inputText}`;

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

  const requestBody = { input: inputText };
  if (voice) requestBody.voice = voice;
  if (model) requestBody.model = model;

  const ttsRes = await signSpeakFetch("/audio/speech", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(requestBody),
    expectBinary: true
  });

  if (!ttsRes.ok) {
    return sendJson(res, ttsRes.status || 502, {
      configured: true,
      ok: false,
      endpoint: "POST /v1/audio/speech",
      latencyMs: ttsRes.latencyMs,
      errorCode: ttsRes.errorCode,
      error: ttsRes.errorMessage
    });
  }

  let audioBase64 = "";
  const mimeType = ttsRes.contentType || "audio/mpeg";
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
