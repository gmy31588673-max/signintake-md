// POST /api/avatar        -> Submits nurse follow-up text to POST /v1/sign/generations (202 Accepted)
// GET  /api/avatar?id=... -> Polls GET /v1/sign/generations/{id} until status === "completed"
//
// VERIFIED IN LIVE INTEGRATION (Dec 26, 2026):
// - Official endpoint: POST https://api.sign-speak.com/v1/sign/generations
// - Confirmed required fields: `model` (e.g. "slg.3.md") and `input: { text: "..." }`
// - Optional `avatar` (e.g. "default-female", "v2_subj1", "v2_subj2", "v2_subj3")
// - Note: Completed `output.url` is short-lived per Sign-Speak docs, so we cache `generation_id`
//   and re-fetch a fresh download URL from `GET /v1/sign/generations/{id}` on cache hits!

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

// Cache generation_id by (model + avatar + text) so repeated clicks on common nurse prompts
// do not wait 10s or spend $0.04 again within the warm instance, while still fetching a fresh short-lived MP4 URL.
const avatarGenerationIdCache = new Map();

export default async function handler(req, res) {
  const apiKey = getSecretKey();

  // 1. Poll existing avatar generation job
  if (req.method === "GET") {
    const urlObj = new URL(req.url || "/api/avatar", "http://localhost");
    const generationId = (urlObj.searchParams.get("id") || "").trim();
    const cacheKey = (urlObj.searchParams.get("cacheKey") || "").trim();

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

    if (cacheKey && pollRes.data?.status === "completed") {
      avatarGenerationIdCache.set(cacheKey, generationId);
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

  // 2. Create (or reuse) an ASL avatar signing video for the nurse's prompt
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
    const cacheKey = `${slgModel}::${avatar}::${text}`;

    // If this exact nurse prompt was already generated, fetch fresh short-lived MP4 URL immediately!
    if (!body.forceLive && avatarGenerationIdCache.has(cacheKey)) {
      const existingId = avatarGenerationIdCache.get(cacheKey);
      const freshJob = await signSpeakFetch(
        `/sign/generations/${encodeURIComponent(existingId)}`,
        { method: "GET" }
      );
      if (freshJob.ok && freshJob.data?.status === "completed") {
        return sendJson(res, 200, {
          configured: true,
          ok: true,
          mode: "live_cached",
          endpoint: `GET /v1/sign/generations/${existingId} (reused generation — $0 spent)`,
          latencyMs: freshJob.latencyMs,
          cacheKey,
          job: freshJob.data
        });
      }
      avatarGenerationIdCache.delete(cacheKey);
    }

    const requestPayload = {
      model: slgModel,
      avatar,
      input: { text }
    };

    const createRes = await signSpeakFetch("/sign/generations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(requestPayload)
    });

    if (!createRes.ok) {
      return sendJson(res, createRes.status || 502, {
        configured: true,
        ok: false,
        endpoint: "POST /v1/sign/generations",
        latencyMs: createRes.latencyMs,
        errorCode: createRes.errorCode,
        error: createRes.errorMessage
      });
    }

    return sendJson(res, 202, {
      configured: true,
      ok: true,
      mode: "live",
      endpoint: "POST /v1/sign/generations",
      latencyMs: createRes.latencyMs,
      rateLimit: createRes.rateLimit,
      cacheKey,
      job: createRes.data
    });
  }

  return sendJson(res, 405, { error: "Method not allowed. Use POST or GET." });
}
