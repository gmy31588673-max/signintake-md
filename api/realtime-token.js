// POST /api/realtime-token -> Mints a single-use, 60-second ephemeral client secret (s8k_cs_...)
// via POST https://api.sign-speak.com/v1/realtime/client_secrets
//
// VERIFIED VERBATIM FROM OFFICIAL DOCS (https://docs.sign-speak.com/guides/realtime):
// - Server sends Authorization: Bearer s8k_sk_... to POST /v1/realtime/client_secrets
// - Request body:
//   {
//     "expires_after_seconds": 60,
//     "session": {
//       "modalities": ["slr"],
//       "slr": {
//         "model": "iris.5.glance",
//         "interim": { "model": "iris.5.glimpse", "rate_hz": 3 },
//         "fps": 30
//       }
//     }
//   }
// - Response includes:
//   {
//     "object": "realtime.client_secret",
//     "client_secret": { "value": "s8k_cs_...", "expires_at": 1796161130 },
//     "session": { ... },
//     "ice_servers": [ ... ]
//   }
// - The browser then sends its WebRTC SDP offer directly to POST https://api.sign-speak.com/v1/realtime/calls
//   with `Authorization: Bearer s8k_cs_...` and `Content-Type: application/sdp`.
//   The server secret key `s8k_sk_...` NEVER leaves this backend function.

import {
  SIGN_SPEAK_BASE_URL,
  checkRateLimit,
  getSecretKey,
  readJsonBody,
  sendJson,
  signSpeakFetch
} from "./_utils.js";

const ALLOWED_RT_MODELS = new Set(["iris.5.glance", "iris.5.view", "iris.5.gaze"]);

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return sendJson(res, 405, {
      error: "Method not allowed. Use POST /api/realtime-token."
    });
  }

  const apiKey = getSecretKey();
  if (!apiKey) {
    return sendJson(res, 503, {
      configured: false,
      ok: false,
      mode: "demo",
      endpoint: "POST /v1/realtime/client_secrets",
      error:
        "SIGN_SPEAK_API_KEY is not configured. Live WebRTC session requires a configured server key; use Demo Stream Simulation to preview UI flow."
    });
  }

  const limit = checkRateLimit(req);
  if (!limit.allowed) {
    return sendJson(res, 429, {
      configured: true,
      ok: false,
      endpoint: "POST /v1/realtime/client_secrets",
      error: `Rate limit reached. Please wait ${limit.retryAfterSeconds}s.`
    });
  }

  let body = {};
  try {
    body = await readJsonBody(req, 64 * 1024);
  } catch (err) {
    return sendJson(res, 400, { configured: true, ok: false, error: err.message });
  }

  const finalModel = ALLOWED_RT_MODELS.has(body.model) ? body.model : "iris.5.glance";
  const fps = body.fps === 15 ? 15 : 30;
  const enableContinuous = Boolean(body.continuous);

  const slrConfig = {
    model: finalModel,
    interim: {
      model: "iris.5.glimpse",
      rate_hz: 3
    },
    fps
  };

  const extraHeaders = {
    "Content-Type": "application/json"
  };

  if (enableContinuous) {
    slrConfig.continuous = true;
    extraHeaders["Sign-Speak-Beta"] = "slr-continuous";
  }

  const mintPayload = {
    expires_after_seconds: 60,
    session: {
      modalities: ["slr"],
      slr: slrConfig
    }
  };

  const mintRes = await signSpeakFetch("/realtime/client_secrets", {
    method: "POST",
    headers: extraHeaders,
    body: JSON.stringify(mintPayload)
  });

  if (!mintRes.ok) {
    return sendJson(res, mintRes.status || 502, {
      configured: true,
      ok: false,
      endpoint: "POST /v1/realtime/client_secrets",
      latencyMs: mintRes.latencyMs,
      errorCode: mintRes.errorCode,
      error: mintRes.errorMessage
    });
  }

  return sendJson(res, 200, {
    configured: true,
    ok: true,
    mode: "live",
    endpoint: "POST /v1/realtime/client_secrets",
    callsUrl: `${SIGN_SPEAK_BASE_URL}/realtime/calls`,
    latencyMs: mintRes.latencyMs,
    rateLimit: mintRes.rateLimit,
    clientSecret: mintRes.data?.client_secret || null,
    iceServers: mintRes.data?.ice_servers || [],
    session: mintRes.data?.session || mintPayload.session
  });
}
