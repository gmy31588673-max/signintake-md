// POST /api/translate  -> Submits an ASL video translation job to POST /v1/sign/translations
// GET  /api/translate?id=slrtx_... -> Polls job status from GET /v1/sign/translations/{id}
//
// Supported documented input modes (https://docs.sign-speak.com/guides/inputs):
//   1. Public direct HTTPS URL (no redirects, port 443): { inputType: "url", url: "https://..." }
//   2. Inline Base64 video clip (<=25 MB enforced here; API allows 100 MB): { inputType: "base64", data: "<base64>", mimeType: "video/mp4" }
//   3. Two-step file upload via POST /v1/files (purpose=input MUST precede file part): { inputType: "file_upload", data: "<base64>", fileName: "clip.mp4", mimeType: "video/mp4" }
//
// Official docs:
// - https://docs.sign-speak.com/api-reference/sign/translate-a-sign-language-video-to-text
// - https://docs.sign-speak.com/guides/inputs
// - https://docs.sign-speak.com/guides/jobs

import {
  SIGN_SPEAK_BASE_URL,
  checkRateLimit,
  getSecretKey,
  readJsonBody,
  sendJson,
  signSpeakFetch
} from "./_utils.js";

const ALLOWED_IRIS_MODELS = new Set([
  "iris.5.gaze",
  "iris.5.view",
  "iris.5.glance",
  "iris.5.glimpse"
]);

const MAX_INLINE_BYTES = 25 * 1024 * 1024; // 25 MB guardrail to protect hackathon quota

// In-memory cache keyed by (sampleId + model) so repeated clicks on built-in public-domain samples
// do not burn the entrant's 10-hour rolling 30-day input quota unless forceLive=true is passed.
const sampleTranslationCache = new Map();

async function uploadBufferToSignSpeakFiles(buffer, fileName, mimeType, apiKey) {
  const form = new FormData();
  // CRITICAL per https://docs.sign-speak.com/guides/inputs:
  // "Send purpose before file. A file part that arrives first gets 400 before anything is stored."
  form.append("purpose", "input");
  const blob = new Blob([buffer], { type: mimeType || "video/mp4" });
  form.append("file", blob, fileName || "clinical_clip.mp4");

  const startedAt = Date.now();
  const uploadResp = await fetch(`${SIGN_SPEAK_BASE_URL}/files`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`
    },
    body: form
  });

  const raw = await uploadResp.text();
  let fileObj = null;
  try {
    fileObj = raw ? JSON.parse(raw) : null;
  } catch {
    fileObj = { raw };
  }

  if (!uploadResp.ok) {
    const msg = fileObj?.error?.message || `POST /v1/files failed with HTTP ${uploadResp.status}`;
    throw new Error(msg);
  }

  // Wait until file transitions from "processing" -> "ready" (avoiding 409 file_not_ready)
  let current = fileObj;
  let attempts = 0;
  while (current?.status === "processing" && attempts < 12) {
    await new Promise((r) => setTimeout(r, 800));
    attempts += 1;
    const poll = await signSpeakFetch(`/files/${encodeURIComponent(current.id)}`, {
      method: "GET"
    });
    if (!poll.ok) {
      throw new Error(poll.errorMessage || "Failed polling uploaded file readiness.");
    }
    current = poll.data;
  }

  if (current?.status && current.status !== "ready") {
    throw new Error(
      `Uploaded file status is "${current.status}" (${current?.error?.message || "not ready yet"}).`
    );
  }

  return {
    fileId: current.id,
    uploadLatencyMs: Date.now() - startedAt
  };
}

export default async function handler(req, res) {
  const apiKey = getSecretKey();

  // 1. Poll an existing background translation job
  if (req.method === "GET") {
    const urlObj = new URL(req.url || "/api/translate", "http://localhost");
    const jobId = (urlObj.searchParams.get("id") || "").trim();
    const cacheKey = (urlObj.searchParams.get("cacheKey") || "").trim();

    if (!jobId) {
      return sendJson(res, 400, { error: "Missing query parameter: id (e.g. slrtx_...)." });
    }
    if (!apiKey) {
      return sendJson(res, 503, {
        configured: false,
        mode: "demo",
        endpoint: `GET /v1/sign/translations/${jobId}`,
        error: "SIGN_SPEAK_API_KEY is not configured. Use labeled Demo Mode on the client."
      });
    }

    const pollRes = await signSpeakFetch(`/sign/translations/${encodeURIComponent(jobId)}`, {
      method: "GET"
    });

    if (!pollRes.ok) {
      return sendJson(res, pollRes.status || 502, {
        configured: true,
        ok: false,
        endpoint: `GET /v1/sign/translations/${jobId}`,
        latencyMs: pollRes.latencyMs,
        errorCode: pollRes.errorCode,
        error: pollRes.errorMessage
      });
    }

    if (cacheKey && pollRes.data?.status === "completed") {
      sampleTranslationCache.set(cacheKey, {
        cachedAt: new Date().toISOString(),
        job: pollRes.data
      });
    }

    return sendJson(res, 200, {
      configured: true,
      ok: true,
      mode: "live",
      endpoint: `GET /v1/sign/translations/${jobId}`,
      latencyMs: pollRes.latencyMs,
      rateLimit: pollRes.rateLimit,
      job: pollRes.data
    });
  }

  // 2. Submit a new ASL video translation job
  if (req.method === "POST") {
    if (!apiKey) {
      return sendJson(res, 503, {
        configured: false,
        ok: false,
        mode: "demo",
        endpoint: "POST /v1/sign/translations",
        error:
          "SIGN_SPEAK_API_KEY is not configured on the server. Switching to labeled Public-Domain Demo Data."
      });
    }

    const limit = checkRateLimit(req);
    if (!limit.allowed) {
      return sendJson(res, 429, {
        configured: true,
        ok: false,
        endpoint: "POST /v1/sign/translations",
        error: `Rate limit reached to protect hackathon quota. Please wait ${limit.retryAfterSeconds}s.`
      });
    }

    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      return sendJson(res, 400, {
        configured: true,
        ok: false,
        endpoint: "POST /v1/sign/translations",
        error: err.message || "Invalid JSON request body."
      });
    }

    const model = ALLOWED_IRIS_MODELS.has(body.model) ? body.model : "iris.5.gaze";
    const inputType = body.inputType || "url";
    const sampleId = typeof body.sampleId === "string" ? body.sampleId.trim() : "";
    const forceLive = Boolean(body.forceLive);
    const cacheKey = sampleId ? `${sampleId}::${model}` : "";

    // Serve verified live-cached result for built-in samples unless user explicitly clicked "Force Live Re-run"
    if (cacheKey && !forceLive && sampleTranslationCache.has(cacheKey)) {
      const hit = sampleTranslationCache.get(cacheKey);
      return sendJson(res, 200, {
        configured: true,
        ok: true,
        mode: "live_cached",
        cachedAt: hit.cachedAt,
        endpoint: "POST /v1/sign/translations (server live cache hit — saves quota)",
        latencyMs: 1,
        cacheKey,
        job: hit.job
      });
    }

    let signSpeakInput = null;
    let extraTelemetry = "";

    try {
      if (inputType === "url") {
        const cleanUrl = (body.url || "").trim();
        if (!cleanUrl.startsWith("https://")) {
          return sendJson(res, 400, {
            configured: true,
            ok: false,
            error: "Sign-Speak URL input requires a direct https:// URL on port 443 without redirects."
          });
        }
        signSpeakInput = { url: cleanUrl };
      } else if (inputType === "base64") {
        const cleanB64 = (body.data || "").replace(/^data:[^;]+;base64,/, "").trim();
        if (!cleanB64) {
          return sendJson(res, 400, {
            configured: true,
            ok: false,
            error: "Missing base64 video payload."
          });
        }
        const approxBytes = Math.floor((cleanB64.length * 3) / 4);
        if (approxBytes > MAX_INLINE_BYTES) {
          return sendJson(res, 413, {
            configured: true,
            ok: false,
            error: "Clip exceeds 25 MB safety guardrail. Please upload a 10–30 second clip."
          });
        }
        signSpeakInput = {
          data: cleanB64,
          mime_type: body.mimeType || "video/mp4"
        };
      } else if (inputType === "file_upload") {
        const cleanB64 = (body.data || "").replace(/^data:[^;]+;base64,/, "").trim();
        if (!cleanB64) {
          return sendJson(res, 400, {
            configured: true,
            ok: false,
            error: "Missing base64 video data for POST /v1/files upload."
          });
        }
        const buffer = Buffer.from(cleanB64, "base64");
        if (buffer.length > MAX_INLINE_BYTES) {
          return sendJson(res, 413, {
            configured: true,
            ok: false,
            error: "Clip exceeds 25 MB safety guardrail. Please upload a 10–30 second clip."
          });
        }
        const uploaded = await uploadBufferToSignSpeakFiles(
          buffer,
          body.fileName || "triage_clip.mp4",
          body.mimeType || "video/mp4",
          apiKey
        );
        signSpeakInput = { file_id: uploaded.fileId };
        extraTelemetry = `POST /v1/files (${uploaded.uploadLatencyMs}ms) -> `;
      } else {
        return sendJson(res, 400, {
          configured: true,
          ok: false,
          error: `Unsupported inputType "${inputType}". Expected "url", "base64", or "file_upload".`
        });
      }
    } catch (uploadErr) {
      return sendJson(res, 502, {
        configured: true,
        ok: false,
        endpoint: "POST /v1/files",
        error: uploadErr.message || "Failed uploading clip to Sign-Speak /v1/files."
      });
    }

    const requestPayload = {
      model,
      input: signSpeakInput
    };
    if (body.responseFormat === "vtt" || body.responseFormat === "srt") {
      requestPayload.response_format = body.responseFormat;
    }

    const createRes = await signSpeakFetch("/sign/translations", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify(requestPayload)
    });

    if (!createRes.ok) {
      return sendJson(res, createRes.status || 502, {
        configured: true,
        ok: false,
        endpoint: `${extraTelemetry}POST /v1/sign/translations`,
        latencyMs: createRes.latencyMs,
        errorCode: createRes.errorCode,
        error: createRes.errorMessage
      });
    }

    return sendJson(res, 202, {
      configured: true,
      ok: true,
      mode: "live",
      endpoint: `${extraTelemetry}POST /v1/sign/translations`,
      latencyMs: createRes.latencyMs,
      rateLimit: createRes.rateLimit,
      cacheKey,
      job: createRes.data
    });
  }

  return sendJson(res, 405, { error: "Method not allowed. Use POST or GET." });
}
