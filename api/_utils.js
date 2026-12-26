// Shared backend helper for Sign-Speak /v1 Serverless Functions on Vercel.
// Security invariant: SIGN_SPEAK_API_KEY is read strictly on the server and NEVER sent to the client.

export const SIGN_SPEAK_BASE_URL = (
  process.env.SIGN_SPEAK_BASE_URL || "https://api.sign-speak.com/v1"
).replace(/\/+$/, "");

// Simple per-instance sliding-window rate limiter to protect the 10-hour rolling 30-day input quota.
const rateBuckets = new Map();
const WINDOW_MS = 60_000;
const MAX_MUTATIONS_PER_MIN = 15;

export function getSecretKey() {
  const raw = (process.env.SIGN_SPEAK_API_KEY || "").trim();
  if (!raw) return null;
  return raw;
}

export function redactKeyPrefix(key) {
  if (!key) return null;
  if (key.length <= 11) return "s8k_***";
  return `${key.slice(0, 7)}...${key.slice(-4)}`;
}

export function getClientIp(req) {
  const xff = req.headers?.["x-forwarded-for"];
  if (typeof xff === "string" && xff.length > 0) {
    return xff.split(",")[0].trim();
  }
  return req.socket?.remoteAddress || "unknown";
}

export function checkRateLimit(req) {
  const ip = getClientIp(req);
  const now = Date.now();
  const recent = (rateBuckets.get(ip) || []).filter((ts) => now - ts < WINDOW_MS);
  if (recent.length >= MAX_MUTATIONS_PER_MIN) {
    return {
      allowed: false,
      retryAfterSeconds: Math.ceil((WINDOW_MS - (now - recent[0])) / 1000)
    };
  }
  recent.push(now);
  rateBuckets.set(ip, recent);
  return { allowed: true, retryAfterSeconds: 0 };
}

export function sendJson(res, statusCode, payload) {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.end(JSON.stringify(payload));
}

export async function readJsonBody(req, maxBytes = 36 * 1024 * 1024) {
  if (req.body && typeof req.body === "object" && !Buffer.isBuffer(req.body)) {
    return req.body;
  }
  if (typeof req.body === "string") {
    return req.body ? JSON.parse(req.body) : {};
  }
  if (Buffer.isBuffer(req.body)) {
    if (req.body.length > maxBytes) {
      throw new Error(`Payload exceeds ${Math.round(maxBytes / (1024 * 1024))} MB safety limit.`);
    }
    return JSON.parse(req.body.toString("utf8"));
  }

  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) {
      throw new Error(`Payload exceeds ${Math.round(maxBytes / (1024 * 1024))} MB safety limit.`);
    }
    chunks.push(buf);
  }
  if (total === 0) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

export function extractRateHeaders(headers) {
  if (!headers || typeof headers.get !== "function") return {};
  return {
    limitRequests: headers.get("x-ratelimit-limit-requests") || null,
    remainingRequests: headers.get("x-ratelimit-remaining-requests") || null,
    resetRequests: headers.get("x-ratelimit-reset-requests") || null
  };
}

export async function signSpeakFetch(path, options = {}) {
  const key = getSecretKey();
  if (!key) {
    return {
      configured: false,
      ok: false,
      status: 503,
      latencyMs: 0,
      endpoint: `${SIGN_SPEAK_BASE_URL}${path}`,
      data: null,
      errorMessage:
        "SIGN_SPEAK_API_KEY is not configured on the server. Running in transparent Demo Mode."
    };
  }

  const endpoint = `${SIGN_SPEAK_BASE_URL}${path}`;
  const startedAt = Date.now();
  const headers = {
    Authorization: `Bearer ${key}`,
    ...(options.headers || {})
  };

  try {
    const response = await fetch(endpoint, {
      method: options.method || "GET",
      headers,
      body: options.body
    });
    const latencyMs = Date.now() - startedAt;
    const rateLimit = extractRateHeaders(response.headers);
    const contentType = response.headers.get("content-type") || "";

    if (options.expectBinary && response.ok && !contentType.includes("application/json")) {
      const arrayBuf = await response.arrayBuffer();
      return {
        configured: true,
        ok: true,
        status: response.status,
        latencyMs,
        endpoint,
        contentType: contentType || "audio/mpeg",
        binaryBuffer: Buffer.from(arrayBuf),
        rateLimit
      };
    }

    const rawText = await response.text();
    let parsed = null;
    try {
      parsed = rawText ? JSON.parse(rawText) : null;
    } catch {
      parsed = { raw: rawText.slice(0, 500) };
    }

    if (!response.ok) {
      const apiErr = parsed?.error;
      const errCode = apiErr?.code ? `[${apiErr.code}] ` : "";
      const errMsg =
        apiErr?.message ||
        parsed?.message ||
        `Sign-Speak API returned HTTP ${response.status}.`;
      return {
        configured: true,
        ok: false,
        status: response.status,
        latencyMs,
        endpoint,
        data: parsed,
        rateLimit,
        errorCode: apiErr?.code || `http_${response.status}`,
        errorMessage: `${errCode}${errMsg}`
      };
    }

    return {
      configured: true,
      ok: true,
      status: response.status,
      latencyMs,
      endpoint,
      data: parsed,
      rateLimit
    };
  } catch (networkErr) {
    return {
      configured: true,
      ok: false,
      status: 502,
      latencyMs: Date.now() - startedAt,
      endpoint,
      data: null,
      errorCode: "network_error",
      errorMessage: `Unable to reach Sign-Speak API: ${networkErr.message || "network failure"}`
    };
  }
}
