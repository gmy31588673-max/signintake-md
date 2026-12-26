// GET /api/health
// Checks whether SIGN_SPEAK_API_KEY is configured on the server, probes GET /v1/usage
// with required `start_time` parameter (rolling 30-day Unix epoch seconds), and returns telemetry.

import {
  SIGN_SPEAK_BASE_URL,
  getSecretKey,
  redactKeyPrefix,
  sendJson,
  signSpeakFetch
} from "./_utils.js";

export default async function handler(req, res) {
  if (req.method !== "GET") {
    return sendJson(res, 405, { error: "Method not allowed. Use GET /api/health." });
  }

  const key = getSecretKey();
  if (!key) {
    return sendJson(res, 200, {
      configured: false,
      mode: "demo",
      apiReachable: false,
      baseUrl: SIGN_SPEAK_BASE_URL,
      keyHint: null,
      endpoint: "GET /v1/usage (skipped — SIGN_SPEAK_API_KEY not set)",
      latencyMs: 0,
      quotaNotice:
        "Server secret key not configured yet. Displaying labeled Public-Domain Demo Data. Set SIGN_SPEAK_API_KEY in Vercel to enable live IRIS 5 calls.",
      usage: null
    });
  }

  const urlObj = new URL(req.url || "/api/health", "http://localhost");
  const includeDiscovery = urlObj.searchParams.get("discover") === "1";

  // Verified in live testing: GET /v1/usage requires `start_time` (Unix epoch seconds).
  // Query rolling 30-day window to match Sign-Speak's 30-day rolling quota window.
  const thirtyDaysAgoUnix = Math.floor(Date.now() / 1000) - 30 * 24 * 3600;
  const usagePath = `/usage?start_time=${thirtyDaysAgoUnix}`;
  const usageRes = await signSpeakFetch(usagePath, { method: "GET" });

  let discovery = null;
  if (includeDiscovery && usageRes.ok) {
    const [modelsRes, avatarsRes] = await Promise.all([
      signSpeakFetch("/models", { method: "GET" }),
      signSpeakFetch("/avatars", { method: "GET" })
    ]);
    discovery = {
      models: modelsRes.ok ? modelsRes.data : { error: modelsRes.errorMessage },
      avatars: avatarsRes.ok ? avatarsRes.data : { error: avatarsRes.errorMessage }
    };
  }

  if (!usageRes.ok) {
    return sendJson(res, 200, {
      configured: true,
      mode: "degraded_demo",
      apiReachable: false,
      baseUrl: SIGN_SPEAK_BASE_URL,
      keyHint: redactKeyPrefix(key),
      endpoint: `GET /v1${usagePath}`,
      status: usageRes.status,
      latencyMs: usageRes.latencyMs,
      errorCode: usageRes.errorCode,
      errorMessage: usageRes.errorMessage,
      quotaNotice:
        "API key is present, but GET /v1/usage returned an error. Check key validity or 30-day 10-hour rolling input cap.",
      usage: null
    });
  }

  return sendJson(res, 200, {
    configured: true,
    mode: "live",
    apiReachable: true,
    baseUrl: SIGN_SPEAK_BASE_URL,
    keyHint: redactKeyPrefix(key),
    endpoint: `GET /v1${usagePath}`,
    status: usageRes.status,
    latencyMs: usageRes.latencyMs,
    rateLimit: usageRes.rateLimit,
    quotaNotice:
      "Connected to Sign-Speak /v1. Free $100 credit active; new accounts allow up to 10 hours (600 min) input per rolling 30 days.",
    usage: usageRes.data,
    discovery
  });
}
