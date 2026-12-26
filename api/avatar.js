// POST /api/avatar        -> Submits nurse follow-up text to POST /v1/sign/generations (202 Accepted)
// GET  /api/avatar?id=... -> Polls GET /v1/sign/generations/{id} until status === "completed"
//
// VERIFIED FROM OFFICIAL DOCS:
// - Endpoint: POST https://api.sign-speak.com/v1/sign/generations & GET /v1/sign/generations/{generation_id}
//   (https://docs.sign-speak.com/guides/inputs & https://docs.sign-speak.com/api-reference/sign/get-a-sign-generation)
// - Documented input object shapes: `input: { "text": "Hello, how are you?" }` (up to 10,000 chars; we cap at 280 chars)
// - Documented avatar IDs: `default-female` (default), plus redesigned `v2_subj1` (Theo), `v2_subj2`, `v2_subj3`
//   (listable via `GET /v1/avatars`)
// - Documented SLG model family: `slg.3.md` (listable via `GET /v1/models`)
// - Documented completed response field: `output: { file_id: "<string>", url: "<string>", expires_at: 123 }` (MP4 video)
//
// TRANSPARENCY NOTE:
// Because the full POST /v1/sign/generations reference page was blocked from automated crawling, verify whether
// `model` is required or defaults automatically on your account via `GET https://api.sign-speak.com/v1/openapi.json`.
// If `model` causes a 400 invalid_model/invalid_parameter, this handler retries without `model` automatically.

import {
  checkRateLimit,
  getSecretKey,
  readJsonBody,
  sendJson,
  signSpeakFetch
} from "./_utils.js";

const ALLOWED_AVATARS = new Set([
  "default-female",
  "v2_subj1",
  "v2_subj2",
  "v2_subj3"
]);

export default async function handler(req, res) {
  const apiKey = getSecretKey();

  // 1. Poll existing avatar generation job
  if (req.method === "GET") {
    const urlObj = new URL(req.url || "/api/avatar", "http://localhost");
    const generationId = (urlObj.searchParams.get("id") || "").trim();

    if (!generationId) {
      return sendJson(res, 400, { error: "Missing query parameter: id." });
    }
    if (!apiKey) {
      return sendJson(res, 503, {
        configured: false,
        ok: false,
        mode: "demo",
        endpoint: `GET /v1/sign/generations/${generationId}`,
        error: "SIGN_SPEAK_API_KEY is not configured. Displaying labeled Demo Avatar response."
      });
    }

    const pollRes = await signSpeakFetch(
      `/sign/generations/${encodeURIComponent(generationId)}`,
      { method: "GET" }
    );

    if (!pollRes.ok) {
      return sendJson(res, pollRes.status || 502, {
        configured: true,
        ok: false,
        endpoint: `GET /v1/sign/generations/${generationId}`,
        latencyMs: pollRes.latencyMs,
        errorCode: pollRes.errorCode,
        error: pollRes.errorMessage
      });
    }

    return sendJson(res, 200, {
      configured: true,
      ok: true,
      mode: "live",
      endpoint: `GET /v1/sign/generations/${generationId}`,
      latencyMs: pollRes.latencyMs,
      rateLimit: pollRes.rateLimit,
      job: pollRes.data
    });
  }

  // 2. Create a new ASL avatar signing video for the nurse's prompt
  if (req.method === "POST") {
    if (!apiKey) {
      return sendJson(res, 503, {
        configured: false,
        ok: false,
        mode: "demo",
        endpoint: "POST /v1/sign/generations",
        error:
          "SIGN_SPEAK_API_KEY is not configured on the server. Displaying labeled Demo ASL Prompt Card."
      });
    }

    const limit = checkRateLimit(req);
    if (!limit.allowed) {
      return sendJson(res, 429, {
        configured: true,
        ok: false,
        endpoint: "POST /v1/sign/generations",
        error: `Rate limit reached to protect hackathon quota. Please wait ${limit.retryAfterSeconds}s.`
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
        error: "Please enter a nurse follow-up question or instruction."
      });
    }
    if (text.length > 280) {
      return sendJson(res, 400, {
        configured: true,
        ok: false,
        error: "Keep nurse follow-up instructions concise (<= 280 characters) to preserve quota and clarity."
      });
    }

    const avatar = ALLOWED_AVATARS.has(body.avatar)
      ? body.avatar
      : process.env.SIGN_SPEAK_DEFAULT_AVATAR || "default-female";
    const slgModel = (body.model || process.env.SIGN_SPEAK_SLG_MODEL || "slg.3.md").trim();

    const primaryPayload = {
      model: slgModel,
      avatar,
      input: { text }
    };

    let createRes = await signSpeakFetch("/sign/generations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(primaryPayload)
    });

    // Fallback if model name differs on account (e.g. default SLG model used when omitted)
    if (!createRes.ok && createRes.status === 400) {
      const fallbackRes = await signSpeakFetch("/sign/generations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ avatar, input: { text } })
      });
      if (fallbackRes.ok) {
        createRes = fallbackRes;
      }
    }

    if (!createRes.ok) {
      return sendJson(res, createRes.status || 502, {
        configured: true,
        ok: false,
        endpoint: "POST /v1/sign/generations",
        latencyMs: createRes.latencyMs,
        errorCode: createRes.errorCode,
        error: `${createRes.errorMessage} (Check GET /v1/models and GET /v1/avatars via /api/health?discover=1)`
      });
    }

    return sendJson(res, 202, {
      configured: true,
      ok: true,
      mode: "live",
      endpoint: "POST /v1/sign/generations",
      latencyMs: createRes.latencyMs,
      rateLimit: createRes.rateLimit,
      job: createRes.data
    });
  }

  return sendJson(res, 405, { error: "Method not allowed. Use POST or GET." });
}
