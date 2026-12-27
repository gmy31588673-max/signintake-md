// SignIntake MD — Main Frontend Controller (v1.4.9 15fps High-Clarity Handshape Default, Single-Utterance ER Default, 0.0s Admitted Alignment & 900k Gentle SDP Hints)
//
// Root-cause fixes verified against official Sign-Speak WebRTC docs (https://docs.sign-speak.com/guides/realtime §2)
// and line-by-line diff against v1.4:
// 1. Mandatory `m=audio` Before `m=video` SDP Media Section Ordering (`configurePeerMediaTransceivers`):
//    - Official Sign-Speak §2 rule: "Audio first, then video: the server reads the first media section as audio
//      and the second as video. The offer needs an audio section before the video even if you only use recognition.
//      Without a microphone, add pc.addTransceiver('audio') before the video track."
//    - Calls `pc.addTransceiver("audio")` FIRST (m-line #0), then attaches the video track SECOND (m-line #1)
//      with `videoTransceiver.direction = "sendonly"`, ensures `sender.getParameters().encodings` are `active: true`,
//      and logs Offer & Answer `m=` lines, codecs, and negotiated `currentDirection`.
// 2. Visible DOM `<video>` Verification & `video.play()` BEFORE `video.captureStream(30)` (Restoring v1.4 Timing):
//    - Verifies `<video>` is visible (`display !== "none"`, `width > 0`, `height > 0`).
//    - Calls `await video.play()` FIRST so Chromium's WebMediaPlayer frame sink is active and un-muted BEFORE
//      `video.captureStream(30)` is captured; uses `0.25x` slow pre-roll (`<= 0.6s` cap) during ~1.5s handshake
//      and restores `1.0x` on `session.admitted` with ZERO `currentTime` seeking.
// 3. Per-Report `outbound-rtp` Enumeration & Full Media/Track/Sender Probe:
//    - Prints EVERY `outbound-rtp` entry from `pc.getStats()` individually (`mid`, `kind`, `ssrc`, `framesEncoded`,
//      `framesSent`, `bytesSent`) instead of reading only the first report.
//    - Logs `video` (`readyState`, `videoWidth`x`videoHeight`, `paused`, `currentTime` + delta increment),
//      `track` (`id`, `readyState`, `muted`, `enabled`), and `sender.track.id` on every probe.

import { PUBLIC_DOMAIN_ASL_SAMPLES, NURSE_QUICK_PROMPTS } from "./samples.js";
import { extractStructuredTriage, buildVttFromSegments } from "./triage-extractor.js";

export const LOOPBACK_DISCLAIMER_CDC =
  "Loopback Self-Test · CDC Public Domain · Not a live camera";
export const LOOPBACK_DISCLAIMER_LOCAL =
  "Loopback Self-Test · Local Unseen File · Not a live camera";
export const LOOPBACK_DISCLAIMER_LABEL = LOOPBACK_DISCLAIMER_CDC;
export const LOOPBACK_CLIP_PATH = "/clips/cdc-emergency-redflags-28s.mp4";

export const MAX_LOOPBACK_FILE_BYTES = 25 * 1024 * 1024; // 25 MB
export const MAX_LOOPBACK_DURATION_SEC = 60; // Hard 60s fuse before token minting
export const DEFAULT_REALTIME_MODEL = "iris.5.gaze";
export const DEFAULT_REALTIME_FPS = 15; // 15fps doubles bits/frame under 300-500kbps cross-border RTT links (matches Sign-Speak /v1 fps=15|30)
export const DEFAULT_LOOPBACK_CONTINUOUS = false; // Single-utterance full-context default prevents early ER red-flag mis-locking; opt-in checkbox for multi-sentence
export const DEFAULT_TAIL_DRAIN_MS = 1_200; // 1.2s post-ended frame & sign-hold flush before slr.stop
export const DEFAULT_PREROLL_FRAMES = 15; // 1.0s @ 15fps for live camera (loopback aligns cleanly to t=0.0s with preroll=0)
export const PRE_ADMISSION_PLAYBACK_RATE = 0.25; // Slow crawl during SDP/admission handshake
export const ADMITTED_REWIND_THRESHOLD_SEC = 0.35; // On admitted, in-place playing seek to 0.0s if handshake drifted >0.35s (zero pause, zero replaceTrack)

// v1.4.8/v1.4.9 WebRTC 640x360 ASL Handshape Stabilization & Bounded Self-Rescue Constants:
export const DEFAULT_DEGRADATION_PREFERENCE = "maintain-resolution";
export const DEFAULT_VIDEO_CONTENT_HINT = "detail";
export const DEFAULT_VIDEO_MAX_BITRATE_BPS = 900_000; // 900 kbps primary 640x360 ceiling (prevents GCC burst-overuse -> 150kbps collapse)
export const STAGE1_CLAMP_MAX_BITRATE_BPS = 720_000; // 720 kbps Stage-1 in-place GCC send-queue drain ceiling
export const RETRY_VIDEO_MAX_BITRATE_BPS = 750_000; // 750 kbps Stage-2 bounded 1/1 auto-reopen ceiling
export const TARGET_MIN_SIGNING_WIDTH = 640;
export const MAX_BANDWIDTH_AUTO_RETRIES = 1; // Strict quota guardrail: at most 1 auto-reopen per user click

// Conservative remote-answer SDP hints aligned with the 900 kbps ceiling (safe min=300 so high-RTT links never choke)
export const SDP_BITRATE_HINTS_900K = Object.freeze({
  minKbps: 300,
  startKbps: 750,
  maxKbps: 900
});

export const VIDEO_ENCODING_PROFILES = {
  primary: {
    name: "primary",
    maxBitrate: DEFAULT_VIDEO_MAX_BITRATE_BPS,
    maxFramerate: DEFAULT_REALTIME_FPS,
    scaleResolutionDownBy: 1.0,
    degradationPreference: DEFAULT_DEGRADATION_PREFERENCE
  },
  stabilize: {
    name: "stabilize",
    maxBitrate: STAGE1_CLAMP_MAX_BITRATE_BPS,
    maxFramerate: DEFAULT_REALTIME_FPS,
    scaleResolutionDownBy: 1.0,
    degradationPreference: DEFAULT_DEGRADATION_PREFERENCE
  },
  retry_conservative: {
    name: "retry_conservative",
    maxBitrate: RETRY_VIDEO_MAX_BITRATE_BPS,
    maxFramerate: DEFAULT_REALTIME_FPS,
    scaleResolutionDownBy: 1.0,
    degradationPreference: DEFAULT_DEGRADATION_PREFERENCE
  }
};

// Official Sign-Speak /v1 WebRTC per-minute rates (1 credit = $0.25)
const REALTIME_MODEL_RATES_USD_PER_MIN = {
  "iris.5.glance": 0.25,
  "iris.5.view": 0.4,
  "iris.5.gaze": 0.6
};

export const LOOPBACK_SOURCES = {
  "sample-1": {
    key: "sample-1",
    sampleId: PUBLIC_DOMAIN_ASL_SAMPLES[0].id,
    title: "Sample 1 · CDC Emergency Red Flags",
    clipPath: PUBLIC_DOMAIN_ASL_SAMPLES[0].recommendedClipPath,
    durationSec:
      (PUBLIC_DOMAIN_ASL_SAMPLES[0].clipEndSec || 88) -
      (PUBLIC_DOMAIN_ASL_SAMPLES[0].clipStartSec || 60),
    isLocalFile: false,
    disclaimerLabel: LOOPBACK_DISCLAIMER_CDC,
    provenance: "live_loopback"
  },
  "sample-2": {
    key: "sample-2",
    sampleId: PUBLIC_DOMAIN_ASL_SAMPLES[1].id,
    title: "Sample 2 · CDC Home Isolation",
    clipPath: PUBLIC_DOMAIN_ASL_SAMPLES[1].recommendedClipPath,
    durationSec:
      (PUBLIC_DOMAIN_ASL_SAMPLES[1].clipEndSec || 26) -
      (PUBLIC_DOMAIN_ASL_SAMPLES[1].clipStartSec || 8),
    isLocalFile: false,
    disclaimerLabel: LOOPBACK_DISCLAIMER_CDC,
    provenance: "live_loopback"
  },
  "sample-3": {
    key: "sample-3",
    sampleId: PUBLIC_DOMAIN_ASL_SAMPLES[2].id,
    title: "Sample 3 · CDC Handwashing Zero-Symptom",
    clipPath: PUBLIC_DOMAIN_ASL_SAMPLES[2].recommendedClipPath,
    durationSec:
      (PUBLIC_DOMAIN_ASL_SAMPLES[2].clipEndSec || 21) -
      (PUBLIC_DOMAIN_ASL_SAMPLES[2].clipStartSec || 6),
    isLocalFile: false,
    disclaimerLabel: LOOPBACK_DISCLAIMER_CDC,
    provenance: "live_loopback"
  },
  "local-file": {
    key: "local-file",
    sampleId: null,
    title: "Local Unseen File (Browser-Only Blob)",
    clipPath: null,
    durationSec: null,
    isLocalFile: true,
    disclaimerLabel: LOOPBACK_DISCLAIMER_LOCAL,
    provenance: "live_loopback_local"
  }
};

export function redactSecretsInDiagText(input) {
  return String(input ?? "")
    .replace(/\bs8k_(?:sk|cs)_[A-Za-z0-9_-]+/g, "[REDACTED_TOKEN]")
    .replace(/\bBearer\s+[A-Za-z0-9._-]+/gi, "Bearer [REDACTED]");
}

export function createClientEventIdGenerator() {
  let seq = 0;
  return () => {
    seq += 1;
    if (
      typeof globalThis.crypto !== "undefined" &&
      typeof globalThis.crypto.randomUUID === "function"
    ) {
      return globalThis.crypto.randomUUID();
    }
    return `evt_${Date.now()}_${seq}_${Math.random().toString(36).slice(2, 8)}`;
  };
}

export function estimateRealtimeWebRtcCost(durationSec, requestedModel = "iris.5.gaze") {
  const effectiveModel =
    requestedModel === "iris.5.glimpse" || !REALTIME_MODEL_RATES_USD_PER_MIN[requestedModel]
      ? "iris.5.glance"
      : requestedModel;
  const ratePerMinUsd = REALTIME_MODEL_RATES_USD_PER_MIN[effectiveModel];
  const safeDuration = Math.max(0, Number(durationSec) || 0);
  const estimatedUsd = (safeDuration / 60) * ratePerMinUsd;
  const estimatedCredits = estimatedUsd / 0.25;

  return {
    effectiveModel,
    ratePerMinUsd,
    durationSec: safeDuration,
    estimatedUsd,
    estimatedCredits,
    usdFormatted: estimatedUsd.toFixed(2),
    creditsFormatted: estimatedCredits.toFixed(2)
  };
}

// Builds `/api/realtime-token` POST body aligned with existing backend `api/realtime-token.js`
// (`Sign-Speak-Beta: slr-continuous` + `session.slr.continuous = true` when continuous is enabled).
// Defaults to `iris.5.gaze` + `fps: 15` (high-clarity handshape) + `continuous: false` (full-context ER triage).
export function buildRealtimeTokenRequestPayload({
  requestedModel = DEFAULT_REALTIME_MODEL,
  fps = DEFAULT_REALTIME_FPS,
  continuous = DEFAULT_LOOPBACK_CONTINUOUS
} = {}) {
  const est = estimateRealtimeWebRtcCost(0, requestedModel || DEFAULT_REALTIME_MODEL);
  return {
    model: est.effectiveModel,
    fps: Number(fps) === 30 ? 30 : 15,
    continuous: Boolean(continuous)
  };
}

// A/B URL switches: `?rtcStable=0` disables SDP hints & maintain-resolution override; `?rtcFps=30` overrides UI fps.
export function isStableVideoProfileEnabled(search = null) {
  try {
    const qs =
      search ?? (typeof location !== "undefined" && location ? String(location.search || "") : "");
    return !/[?&]rtcStable=0\b/.test(qs);
  } catch {
    return true;
  }
}

export function resolveRealtimeTargetFps(uiValue = null, search = null) {
  try {
    const qs =
      search ?? (typeof location !== "undefined" && location ? String(location.search || "") : "");
    const m = qs.match(/[?&]rtcFps=(15|30)\b/);
    if (m) return Number(m[1]);
  } catch {}
  const parsed = Number(uiValue);
  if (parsed === 30) return 30;
  if (parsed === 15) return 15;
  return DEFAULT_REALTIME_FPS;
}

const BITRATE_HINT_CODECS = /^(VP8|VP9|H264|AV1)$/i;

// Adds conservative `x-google-min/start/max-bitrate` fmtp hints to primary video codecs only (never audio/rtx/red/ulpfec).
export function applyVideoBitrateHintsToSdp(sdpText, profile = SDP_BITRATE_HINTS_900K) {
  const raw = String(sdpText || "");
  const result = { sdp: raw, modified: false, payloadTypes: [], bandwidthLines: [] };
  if (!raw) return result;

  const eol = raw.includes("\r\n") ? "\r\n" : "\n";
  const lines = raw.split(/\r?\n/);
  const hint = `x-google-min-bitrate=${profile.minKbps};x-google-start-bitrate=${profile.startKbps};x-google-max-bitrate=${profile.maxKbps}`;

  let vStart = -1;
  let vEnd = lines.length;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].startsWith("m=")) {
      if (vStart >= 0) {
        vEnd = i;
        break;
      }
      if (lines[i].startsWith("m=video")) vStart = i;
    }
  }
  if (vStart < 0 || /^m=video\s+0\s/.test(lines[vStart])) return result;

  const pts = [];
  for (let i = vStart + 1; i < vEnd; i++) {
    const m = lines[i].match(/^a=rtpmap:(\d+)\s+([A-Za-z0-9-]+)\//);
    if (m && BITRATE_HINT_CODECS.test(m[2])) pts.push({ pt: m[1], codec: m[2] });
    if (/^b=(AS|TIAS):/i.test(lines[i])) result.bandwidthLines.push(lines[i]);
  }
  if (pts.length === 0) return result;

  const out = lines.slice(0, vStart + 1);
  const section = lines.slice(vStart + 1, vEnd);
  for (const line of section) {
    const fm = line.match(/^a=fmtp:(\d+)\s+(.*)$/);
    if (fm && pts.some((p) => p.pt === fm[1])) {
      if (/x-google-(start|min|max)-bitrate/.test(fm[2])) {
        out.push(line);
      } else {
        out.push(`a=fmtp:${fm[1]} ${fm[2]};${hint}`);
        result.modified = true;
      }
      continue;
    }
    out.push(line);
    const rm = line.match(/^a=rtpmap:(\d+)\s/);
    if (
      rm &&
      pts.some((p) => p.pt === rm[1]) &&
      !section.some((l) => l.startsWith(`a=fmtp:${rm[1]} `))
    ) {
      out.push(`a=fmtp:${rm[1]} ${hint}`);
      result.modified = true;
    }
  }
  out.push(...lines.slice(vEnd));

  result.payloadTypes = pts.map((p) => `${p.pt}/${p.codec}`);
  result.sdp = out.join(eol);
  return result;
}

export function resolveLoopbackSourceDescriptor({
  sourceKey = "sample-1",
  localFile = null,
  detectedDurationSec = null
} = {}) {
  const preset = LOOPBACK_SOURCES[sourceKey];
  if (!preset) {
    return {
      ok: false,
      code: "unknown_source",
      error: `Unknown loopback source "${sourceKey}".`
    };
  }

  if (!preset.isLocalFile) {
    if (
      typeof detectedDurationSec === "number" &&
      Number.isFinite(detectedDurationSec) &&
      detectedDurationSec > MAX_LOOPBACK_DURATION_SEC
    ) {
      return {
        ok: false,
        code: "duration_exceeded",
        error: `Clip duration (${detectedDurationSec.toFixed(
          1
        )}s) exceeds ${MAX_LOOPBACK_DURATION_SEC}s WebRTC quota guardrail.`
      };
    }
    return {
      ok: true,
      ...preset,
      durationSec:
        typeof detectedDurationSec === "number" && detectedDurationSec > 0
          ? detectedDurationSec
          : preset.durationSec
    };
  }

  if (!localFile) {
    return {
      ok: false,
      code: "missing_local_file",
      error: "Select a local .mp4 or .webm ASL clip (≤60s, ≤25 MB) before starting Loopback Self-Test."
    };
  }

  const fileSize = Number(localFile.size) || 0;
  if (fileSize <= 0) {
    return {
      ok: false,
      code: "empty_local_file",
      error: "Selected local video file is empty (0 bytes)."
    };
  }

  if (fileSize > MAX_LOOPBACK_FILE_BYTES) {
    return {
      ok: false,
      code: "file_too_large",
      error: `Local file (${(fileSize / (1024 * 1024)).toFixed(
        1
      )} MB) exceeds 25 MB WebRTC guardrail. Please trim to a ≤60-second ASL clip to protect quota.`
    };
  }

  const mime = String(localFile.type || "").toLowerCase();
  const name = String(localFile.name || "").toLowerCase();
  const validVideo =
    mime.startsWith("video/") || /\.(mp4|webm|mov|m4v)$/i.test(name);
  if (!validVideo) {
    return {
      ok: false,
      code: "invalid_file_type",
      error: "Unsupported file format. Please choose an .mp4, .webm, or .mov ASL video clip."
    };
  }

  if (typeof detectedDurationSec === "number") {
    if (!Number.isFinite(detectedDurationSec) || detectedDurationSec <= 0) {
      return {
        ok: false,
        code: "invalid_duration",
        error: "Could not read a valid duration from local video file."
      };
    }
    if (detectedDurationSec > MAX_LOOPBACK_DURATION_SEC) {
      return {
        ok: false,
        code: "duration_exceeded",
        error: `Local clip is ${detectedDurationSec.toFixed(
          1
        )}s (exceeds ${MAX_LOOPBACK_DURATION_SEC}s guardrail). Trim to ≤60s so WebRTC credits are not drained.`
      };
    }
  }

  return {
    ok: true,
    ...preset,
    fileName: localFile.name || "local-unseen.mp4",
    fileSizeBytes: fileSize,
    durationSec:
      typeof detectedDurationSec === "number" && detectedDurationSec > 0
        ? detectedDurationSec
        : null
  };
}

// Pure, testable protocol state machine for Sign-Speak `sign-speak-events` WebRTC DataChannel
export function createRealtimeProtocolController({
  sourceMode = "camera", // "camera" | "loopback" | "loopback_local"
  disclaimerLabel = "",
  sendJson,
  closeTransport,
  onStageChange = () => {},
  onAdmitted = () => {},
  onStopCapture = () => {},
  onTranscriptUpdate = () => {},
  onDiagnosticLog = () => {},
  onError = () => {},
  nextEventId = createClientEventIdGenerator(),
  nowMs = () => Date.now(),
  prerollFrames = DEFAULT_PREROLL_FRAMES,
  deferStartUntilAdmittedReady = false,
  tailDrainMs = DEFAULT_TAIL_DRAIN_MS,
  admissionTimeoutMs = 25_000,
  finalizeTimeoutMs = 20_000,
  maxActiveDurationMs = 60_000,
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (id) => clearTimeout(id)
}) {
  // Phases: connecting | waiting_admission | active_signing | draining_tail | stopping_awaiting_final | completed | error | aborted
  let phase = "connecting";
  let admissionTimer = null;
  let tailDrainTimer = null;
  let finalizeTimer = null;
  let quotaCapTimer = null;
  let stopSentCount = 0;
  let latestText = "";
  let latestSegments = [];
  let deltaCount = 0;
  let closed = false;
  const startedAtMs = nowMs();
  const diagEntries = [];

  const isLoopback = sourceMode === "loopback" || sourceMode === "loopback_local";
  const resolvedDisclaimer =
    disclaimerLabel ||
    (sourceMode === "loopback_local"
      ? LOOPBACK_DISCLAIMER_LOCAL
      : isLoopback
      ? LOOPBACK_DISCLAIMER_CDC
      : "");
  const provenance =
    sourceMode === "loopback_local"
      ? "live_loopback_local"
      : isLoopback
      ? "live_loopback"
      : "live";

  function appendDiag(direction, type, summary = "") {
    const elapsedSec = ((nowMs() - startedAtMs) / 1000).toFixed(2);
    const safeType = redactSecretsInDiagText(type);
    const safeSummary = redactSecretsInDiagText(summary);
    const line = `[+${elapsedSec}s] ${direction} ${safeType}${
      safeSummary ? ` · ${safeSummary}` : ""
    }`;
    const entry = {
      elapsedSec: Number(elapsedSec),
      direction,
      type: safeType,
      summary: safeSummary,
      line
    };
    diagEntries.push(entry);
    onDiagnosticLog(entry, diagEntries);
    return entry;
  }

  function emitClientEvent(eventPayload) {
    const packet = {
      event_id: eventPayload.event_id || nextEventId(),
      ...eventPayload
    };
    const prerollNote =
      typeof packet.preroll_frames === "number"
        ? ` preroll_frames=${packet.preroll_frames}`
        : "";
    appendDiag(
      "OUT ->",
      packet.type,
      `event_id=${packet.event_id.slice(0, 12)}${prerollNote}`
    );
    sendJson(packet);
    return packet;
  }

  function clearAllTimers() {
    if (admissionTimer !== null) {
      clearTimer(admissionTimer);
      admissionTimer = null;
    }
    if (tailDrainTimer !== null) {
      clearTimer(tailDrainTimer);
      tailDrainTimer = null;
    }
    if (finalizeTimer !== null) {
      clearTimer(finalizeTimer);
      finalizeTimer = null;
    }
    if (quotaCapTimer !== null) {
      clearTimer(quotaCapTimer);
      quotaCapTimer = null;
    }
  }

  function shutdown(nextPhase, stageStep, detail, statusVariant = "idle") {
    if (closed) return;
    closed = true;
    phase = nextPhase;
    clearAllTimers();
    appendDiag("SYS ·", `session.${nextPhase}`, detail);
    onStageChange({ phase, step: stageStep, detail, variant: statusVariant, sourceMode });
    closeTransport();
  }

  function extractTextAndSegments(msg) {
    const rawSegs = Array.isArray(msg.segments)
      ? msg.segments
      : Array.isArray(msg.item?.segments)
      ? msg.item.segments
      : [];
    const candidates = [
      msg.text,
      msg.transcript,
      msg.delta,
      msg.item?.text,
      msg.item?.transcript,
      msg.output?.text
    ];
    let resolvedText = "";
    for (const c of candidates) {
      if (typeof c === "string" && c.trim()) {
        resolvedText = c.trim();
        break;
      }
    }
    const segJoined =
      rawSegs.length > 0
        ? rawSegs
            .map((s) =>
              s && typeof (s.text ?? s.transcript ?? s.delta) === "string"
                ? String(s.text ?? s.transcript ?? s.delta).trim()
                : ""
            )
            .filter(Boolean)
            .join(" ")
        : "";
    if (!resolvedText && segJoined) {
      resolvedText = segJoined;
    } else if (rawSegs.length > 1 && segJoined.length > resolvedText.length + 6) {
      resolvedText = segJoined;
    }
    return { text: resolvedText, segments: rawSegs };
  }

  // Idempotent single-stop sender: guarantees `slr.stop` is emitted AT MOST ONCE per session
  function commitSlrStop(
    reason = "Finalizing session (sent slr.stop, awaiting slr.transcript.done up to 20s)..."
  ) {
    if (closed || stopSentCount > 0) return false;
    stopSentCount += 1;
    phase = "stopping_awaiting_final";

    if (tailDrainTimer !== null) {
      clearTimer(tailDrainTimer);
      tailDrainTimer = null;
    }
    if (quotaCapTimer !== null) {
      clearTimer(quotaCapTimer);
      quotaCapTimer = null;
    }

    try {
      onStopCapture();
    } catch {}
    try {
      emitClientEvent({ type: "slr.stop" });
    } catch {
      shutdown("aborted", 4, "Connection closed while sending slr.stop.", "idle");
      return false;
    }

    onStageChange({
      phase,
      step: 4,
      detail: reason,
      variant: "working",
      sourceMode
    });

    finalizeTimer = setTimer(() => {
      if (phase === "stopping_awaiting_final" && !closed) {
        if (latestText) {
          onTranscriptUpdate({
            text: latestText,
            segments: latestSegments,
            isFinal: true,
            provenance,
            disclaimerLabel: resolvedDisclaimer,
            confidence: null
          });
          shutdown(
            "completed",
            4,
            isLoopback
              ? "Loopback Finalized from Interim Delta (20s done timeout) · Not a live camera"
              : "Session Finalized from Interim Delta (20s done timeout)",
            "done"
          );
        } else {
          shutdown(
            "aborted",
            4,
            "Timed out (20s) waiting for slr.transcript.done after slr.stop.",
            "idle"
          );
        }
      }
    }, finalizeTimeoutMs);

    return true;
  }

  return {
    getPhase: () => phase,
    getSourceMode: () => sourceMode,
    getProvenance: () => provenance,
    getDisclaimerLabel: () => resolvedDisclaimer,
    getDeltaCount: () => deltaCount,
    getStopSentCount: () => stopSentCount,
    getDiagnosticsLog: () => [...diagEntries],
    getLatestTranscript: () => ({ text: latestText, segments: latestSegments }),

    logSystemNote(tag, summary) {
      return appendDiag("SYS ·", tag, summary);
    },

    onDataChannelOpen() {
      if (closed) return;
      phase = "waiting_admission";
      appendDiag("SYS ·", "datachannel.open", "sign-speak-events open; awaiting session.admitted");
      onStageChange({
        phase,
        step: 2,
        detail: "DataChannel open — waiting in Sign-Speak room for session.admitted...",
        variant: "working",
        sourceMode
      });
      admissionTimer = setTimer(() => {
        if (phase === "waiting_admission" && !closed) {
          const errMsg =
            "Timed out waiting 25s for Sign-Speak session.admitted (realtime worker busy).";
          onError({ code: "admission_timeout", message: errMsg, fatal: true });
          shutdown("error", 2, errMsg, "error");
        }
      }, admissionTimeoutMs);
    },

    onDataChannelMessage(rawPayload) {
      if (closed) return;
      let msg;
      try {
        msg = typeof rawPayload === "string" ? JSON.parse(rawPayload) : rawPayload;
      } catch {
        appendDiag("IN <-", "non_json_message", "Ignored malformed DataChannel payload");
        return;
      }
      if (!msg || typeof msg.type !== "string") return;

      if (msg.type === "session.created") {
        appendDiag("IN <-", "session.created", msg.event_id ? `id=${String(msg.event_id).slice(0, 12)}` : "");
        onStageChange({
          phase,
          step: 2,
          detail: "Session created — awaiting Sign-Speak worker admission...",
          variant: "working",
          sourceMode
        });
        return;
      }

      if (msg.type === "session.waiting") {
        const qPos =
          typeof msg.queue_position === "number" ? `Queue #${msg.queue_position}` : "queue pending";
        appendDiag("IN <-", "session.waiting", qPos);
        onStageChange({
          phase: "waiting_admission",
          step: 2,
          detail: `In Sign-Speak waiting room (${qPos}) — awaiting session.admitted...`,
          variant: "working",
          sourceMode
        });
        return;
      }

      if (msg.type === "session.admitted") {
        if (admissionTimer !== null) {
          clearTimer(admissionTimer);
          admissionTimer = null;
        }
        appendDiag(
          "IN <-",
          "session.admitted",
          deferStartUntilAdmittedReady
            ? "Worker ready -> aligning media to 0.0s @ 1.0x before slr.start"
            : "Worker ready -> starting slr.start"
        );
        phase = "active_signing";

        const emitStartAndArmQuota = () => {
          if (closed || phase !== "active_signing") return;
          const startPayload =
            typeof prerollFrames === "number" && prerollFrames > 0
              ? { type: "slr.start", preroll_frames: Math.round(prerollFrames) }
              : { type: "slr.start" };
          emitClientEvent(startPayload);
          onStageChange({
            phase,
            step: 2,
            detail: isLoopback
              ? `Admitted · Sent slr.start (preroll=${startPayload.preroll_frames ?? 0} · ${resolvedDisclaimer})`
              : "Admitted · Sent slr.start (Live Webcam 60s cap)",
            variant: "working",
            sourceMode
          });
          quotaCapTimer = setTimer(() => {
            if ((phase === "active_signing" || phase === "draining_tail") && !closed) {
              this.requestStop("Auto-finalizing at 60s cap to protect account quota...");
            }
          }, maxActiveDurationMs);
        };

        if (deferStartUntilAdmittedReady) {
          Promise.resolve()
            .then(() => onAdmitted())
            .catch(() => {})
            .finally(() => emitStartAndArmQuota());
        } else {
          onAdmitted();
          emitStartAndArmQuota();
        }
        return;
      }

      if (msg.type === "slr.started") {
        const ack = msg.client_event_id ? `ack=${String(msg.client_event_id).slice(0, 12)}` : "";
        const item = msg.item_id ? ` item=${String(msg.item_id).slice(0, 14)}` : "";
        appendDiag("IN <-", "slr.started", `${ack}${item}`.trim());
        onStageChange({
          phase: "active_signing",
          step: 3,
          detail: isLoopback
            ? `SLR Started · Streaming 30fps frames (${resolvedDisclaimer})`
            : "SLR Started · Decoding Live Webcam Signing...",
          variant: "working",
          sourceMode
        });
        return;
      }

      if (msg.type === "slr.stopped") {
        const ack = msg.client_event_id ? `ack=${String(msg.client_event_id).slice(0, 12)}` : "";
        appendDiag("IN <-", "slr.stopped", `${ack} · awaiting slr.transcript.done`.trim());
        onStageChange({
          phase: "stopping_awaiting_final",
          step: 4,
          detail: "Server confirmed slr.stopped — computing final IRIS 5 transcript...",
          variant: "working",
          sourceMode
        });
        return;
      }

      if (msg.type === "slr.transcript.delta") {
        deltaCount += 1;
        const { text, segments } = extractTextAndSegments(msg);
        if (text) latestText = text;
        if (segments.length > 0) latestSegments = segments;

        const finalSegCount = segments.filter((s) => s && s.status === "final").length;
        const segMeta =
          finalSegCount > 0
            ? `segs=${segments.length}(final=${finalSegCount})`
            : `segs=${segments.length}`;
        const keysList = Object.keys(msg).join(",");
        const preview = text
          ? `"${text.slice(0, 76)}${text.length > 76 ? "..." : ""}"`
          : `(empty delta · keys=${keysList})`;
        appendDiag("IN <-", `slr.transcript.delta#${deltaCount}`, `${segMeta} ${preview}`);

        onTranscriptUpdate({
          text: latestText,
          segments: latestSegments,
          isFinal: false,
          provenance,
          disclaimerLabel: resolvedDisclaimer,
          confidence: msg.confidence ?? null
        });
        onStageChange({
          phase,
          step: 3,
          detail: isLoopback
            ? `Live Deltas (${deltaCount}, ${segMeta}) · ${resolvedDisclaimer}`
            : `Receiving live WebRTC transcript deltas (${deltaCount})...`,
          variant: "working",
          sourceMode
        });
        return;
      }

      if (msg.type === "slr.transcript.done") {
        const { text, segments } = extractTextAndSegments(msg);
        if (text) latestText = text;
        if (segments.length > 0) latestSegments = segments;

        const keysList = Object.keys(msg).join(",");
        const preview = latestText
          ? `"${latestText.slice(0, 88)}${latestText.length > 88 ? "..." : ""}"`
          : `(empty final text · keys=${keysList})`;
        appendDiag(
          "IN <-",
          "slr.transcript.done",
          `${msg.model ? `model=${msg.model} ` : ""}segs=${latestSegments.length} ${preview}`
        );

        if (latestText) {
          onTranscriptUpdate({
            text: latestText,
            segments: latestSegments,
            isFinal: true,
            provenance,
            disclaimerLabel: resolvedDisclaimer,
            confidence: msg.confidence ?? null
          });
          const confNote =
            typeof msg.confidence === "number" ? ` (conf ${msg.confidence.toFixed(2)})` : "";
          const doneLabel = isLoopback
            ? `Loopback Utterance Locked${confNote} · Not a live camera`
            : `Live Utterance Locked${confNote}`;
          shutdown("completed", 4, doneLabel, "done");
        } else {
          shutdown(
            "completed",
            4,
            "slr.transcript.done received with empty text (0 ASL signs decoded — inspect RTP framesSent in log).",
            "idle"
          );
        }
        return;
      }

      if (msg.type === "error" || msg.type === "session.expired" || msg.type === "session_expired") {
        const code = msg.error?.code || msg.code || msg.type;
        const param = msg.error?.param ? ` [param=${msg.error.param}]` : "";
        const message =
          msg.error?.message || msg.message || `Sign-Speak realtime event: ${code}`;
        const fatal = msg.fatal !== false || msg.type !== "error";
        appendDiag("IN <-", `error (${code})`, `${message}${param} fatal=${fatal}`);
        onError({ code, message: `${message}${param}`, fatal });
        if (
          fatal ||
          phase === "waiting_admission" ||
          phase === "draining_tail" ||
          phase === "stopping_awaiting_final"
        ) {
          shutdown("error", 4, `WebRTC Error (${code}): ${message}`, "error");
        }
        return;
      }

      appendDiag(
        "IN <-",
        msg.type,
        `keys=${Object.keys(msg).join(",")}${msg.state ? ` state=${msg.state}` : ""}`
      );
    },

    // Holds final video frame & WebRTC connection for `tailDrainMs` (1200ms default) after `<video>` `ended`
    // before emitting a single idempotent `slr.stop`, preventing tail RTP truncation.
    scheduleTailDrainStop(
      customDrainMs = tailDrainMs,
      postDrainReason = "Tail drain complete (1.2s) — sent slr.stop, awaiting slr.transcript.done (up to 20s)..."
    ) {
      if (closed || stopSentCount > 0 || phase !== "active_signing") {
        return false;
      }
      const waitMs = Math.max(0, Number(customDrainMs ?? tailDrainMs) || 0);
      if (waitMs === 0) {
        return commitSlrStop(postDrainReason);
      }

      phase = "draining_tail";
      appendDiag(
        "SYS ·",
        "media.tail_drain_start",
        `Clip ended -> holding final frame & connection ${waitMs}ms to flush in-flight RTP & sign hold before slr.stop`
      );
      onStageChange({
        phase,
        step: 3,
        detail: `Clip ended — draining final frames (${(waitMs / 1000).toFixed(
          1
        )}s) before sending slr.stop...`,
        variant: "working",
        sourceMode
      });

      tailDrainTimer = setTimer(() => {
        tailDrainTimer = null;
        if (phase === "draining_tail" && !closed && stopSentCount === 0) {
          appendDiag("SYS ·", "media.tail_drain_done", `${waitMs}ms tail drain complete -> sending slr.stop`);
          commitSlrStop(postDrainReason);
        }
      }, waitMs);
      return true;
    },

    requestStop(
      reason = "Finalizing session (sent slr.stop, awaiting slr.transcript.done up to 20s)..."
    ) {
      if (closed) return false;
      if (phase === "active_signing" || phase === "draining_tail") {
        if (phase === "draining_tail") {
          appendDiag(
            "SYS ·",
            "media.tail_drain_interrupted",
            "Immediate stop requested during 1.2s tail drain -> canceling drain timer & sending single slr.stop"
          );
        }
        return commitSlrStop(reason);
      }

      if (phase === "stopping_awaiting_final") {
        shutdown("aborted", 4, "Session force-closed by user while awaiting final transcript.", "idle");
        return false;
      }

      shutdown("aborted", 0, "Session canceled before worker admission.", "idle");
      return false;
    },

    forceAbort(label = "Idle · Ready") {
      if (closed) return;
      shutdown("aborted", 0, label, "idle");
    }
  };
}

const state = {
  serverConfigured: false,
  selectedSampleId: PUBLIC_DOMAIN_ASL_SAMPLES[0].id,
  selectedPainLevel: null,
  patientVerification: "pending",
  uploadedFile: null,
  loopbackSourceKey: "sample-1",
  loopbackLocalFile: null,
  loopbackLocalBlobUrl: null,
  loopbackLocalDurationSec: null,
  currentTranscript: "",
  currentSegments: [],
  currentProvenance: "none",
  lastAvatarPromptText: "",
  webrtcPc: null,
  webrtcDc: null,
  webrtcStream: null,
  webrtcExtraStreams: [],
  webrtcSender: null,
  webrtcWatchdog: null,
  webrtcController: null,
  webrtcEndedHandler: null,
  webrtcCallUrl: null,
  webrtcEphemeralSecret: null,
  webrtcRetryTimer: null,
  webrtcRunToken: 0,
  webrtcDiagLines: []
};

const el = (id) => (typeof document !== "undefined" ? document.getElementById(id) : null);

function formatSeconds(sec) {
  const s = Math.max(0, Number(sec) || 0);
  const mins = Math.floor(s / 60);
  const rem = (s % 60).toFixed(1);
  return `${String(mins).padStart(2, "0")}:${rem.padStart(4, "0")}`;
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function appendUiDiagLine(rawLine) {
  const safeLine = redactSecretsInDiagText(rawLine);
  state.webrtcDiagLines.push(safeLine);
  if (state.webrtcDiagLines.length > 220) {
    state.webrtcDiagLines = state.webrtcDiagLines.slice(-220);
  }
  const box = el("webrtc-diag-log");
  if (box) {
    box.textContent = state.webrtcDiagLines.join("\n");
    box.scrollTop = box.scrollHeight;
  }
}

function clearUiDiagLog(placeholder = "") {
  state.webrtcDiagLines = [];
  const box = el("webrtc-diag-log");
  if (box) {
    box.textContent =
      placeholder ||
      "Log cleared — ready for next WebRTC session (zero tokens/keys logged).";
  }
}

function updateTelemetry({ endpoint, latencyMs, jobId, modeFlag, quotaDetail }) {
  if (endpoint) el("diag-last-endpoint").textContent = endpoint;
  if (typeof latencyMs === "number") el("diag-latency").textContent = `${latencyMs} ms`;
  if (jobId) el("diag-job-id").textContent = `Job / Session ID: ${jobId}`;
  if (modeFlag) el("diag-mode-flag").textContent = modeFlag;
  if (quotaDetail) el("diag-quota-detail").textContent = quotaDetail;
}

function setRecognitionStatus(label, variant = "idle") {
  const pill = el("recognition-state-pill");
  if (!pill) return;
  pill.textContent = label;
  pill.className = `state-chip state-${variant}`;
}

function updateWebRtcStageUI({ step = 0, detail = "", variant = "idle" }) {
  const ids = ["rtc-step-token", "rtc-step-admit", "rtc-step-stream", "rtc-step-final"];
  ids.forEach((id, idx) => {
    const node = el(id);
    if (!node) return;
    const num = idx + 1;
    if (step === 0) {
      node.className = "rtc-pill";
    } else if (variant === "error" && num === step) {
      node.className = "rtc-pill rtc-error";
    } else if (num < step || (num === step && variant === "done")) {
      node.className = "rtc-pill rtc-done";
    } else if (num === step) {
      node.className = "rtc-pill rtc-active";
    } else {
      node.className = "rtc-pill";
    }
  });
  if (detail && el("webrtc-detail-text")) {
    el("webrtc-detail-text").textContent = detail;
  }
}

function setWebRtcBandwidthBanner(message = "", variant = "hidden") {
  const banner = el("webrtc-bandwidth-banner");
  if (!banner) return;
  if (!message || variant === "hidden") {
    banner.textContent = "";
    banner.className = "webrtc-bandwidth-banner hidden";
    return;
  }
  const cls =
    variant === "latched"
      ? "webrtc-bandwidth-banner bw-latched"
      : variant === "recovered"
      ? "webrtc-bandwidth-banner bw-recovered"
      : "webrtc-bandwidth-banner";
  banner.textContent = message;
  banner.className = cls;
}

function setPipelineProgress({ visible, headline, elapsedSec, step, jobLabel }) {
  const box = el("pipeline-progress-box");
  if (!box) return;
  if (!visible) {
    box.classList.add("hidden");
    return;
  }
  box.classList.remove("hidden");
  if (headline) el("pipeline-headline").textContent = headline;
  if (typeof elapsedSec === "number") el("pipeline-elapsed").textContent = `${elapsedSec}s`;
  if (jobLabel) el("pipe-job-code").textContent = jobLabel;

  const s1 = el("pipe-step-1");
  const s2 = el("pipe-step-2");
  const s3 = el("pipe-step-3");
  s1.className = `pipe-step ${step > 1 ? "done" : "active"}`;
  s2.className = `pipe-step ${step > 2 ? "done" : step === 2 ? "active" : ""}`;
  s3.className = `pipe-step ${step >= 3 ? "active" : ""}`;
}

function setProvenanceBadge(mode) {
  state.currentProvenance = mode;
  const badge = el("data-provenance-badge");
  if (!badge) return;
  if (mode === "live") {
    badge.textContent = "VERIFIED LIVE · Sign-Speak IRIS 5";
    badge.className = "data-badge badge-live";
  } else if (mode === "live_cached") {
    badge.textContent = "VERIFIED LIVE (Server Cache · $0 Quota)";
    badge.className = "data-badge badge-live";
  } else if (mode === "live_loopback") {
    badge.textContent = `VERIFIED WEBRTC · ${LOOPBACK_DISCLAIMER_CDC}`;
    badge.className = "data-badge badge-loopback";
  } else if (mode === "live_loopback_local") {
    badge.textContent = `VERIFIED WEBRTC · ${LOOPBACK_DISCLAIMER_LOCAL}`;
    badge.className = "data-badge badge-loopback";
  } else if (mode === "demo") {
    badge.textContent = "DEMO DATA · Offline Fallback";
    badge.className = "data-badge badge-demo";
  } else {
    badge.textContent = "No Intake Run Yet";
    badge.className = "data-badge badge-neutral";
  }
}

function showBanner(title, descHtml) {
  const banner = el("mode-banner");
  el("mode-banner-title").textContent = title;
  el("mode-banner-desc").innerHTML = descHtml;
  banner.classList.remove("hidden");
}

function refreshLoopbackSelectorUI() {
  if (typeof document === "undefined") return;
  const sourceKey = el("loopback-source-select")?.value || state.loopbackSourceKey || "sample-1";
  state.loopbackSourceKey = sourceKey;

  const isLocal = sourceKey === "local-file";
  const wrap = el("loopback-local-file-wrap");
  const badgePill = el("loopback-badge-pill");
  const costBox = el("loopback-cost-estimate");
  const runBtn = el("start-loopback-btn");
  const selectedModel = el("iris-model-select")?.value || "iris.5.gaze";

  if (wrap) wrap.classList.toggle("hidden", !isLocal);
  if (badgePill) {
    badgePill.textContent = isLocal ? LOOPBACK_DISCLAIMER_LOCAL : LOOPBACK_DISCLAIMER_CDC;
  }

  const desc = resolveLoopbackSourceDescriptor({
    sourceKey,
    localFile: state.loopbackLocalFile,
    detectedDurationSec: isLocal ? state.loopbackLocalDurationSec : null
  });

  if (!desc.ok) {
    if (costBox) {
      costBox.textContent = desc.error;
      costBox.classList.toggle("cost-error", desc.code !== "missing_local_file");
    }
    if (runBtn) {
      runBtn.disabled = true;
    }
    return;
  }

  if (runBtn && !state.webrtcController) {
    runBtn.disabled = false;
  }

  if (costBox) {
    costBox.classList.remove("cost-error");
    if (desc.durationSec) {
      const est = estimateRealtimeWebRtcCost(desc.durationSec, selectedModel);
      const srcNote = isLocal
        ? `Local clip ${desc.fileName} (${desc.durationSec.toFixed(1)}s)`
        : `${desc.title} (${desc.durationSec}s)`;
      const contOn = el("webrtc-continuous-checkbox")
        ? Boolean(el("webrtc-continuous-checkbox").checked)
        : DEFAULT_LOOPBACK_CONTINUOUS;
      const targetFps = resolveRealtimeTargetFps(el("webrtc-fps-select")?.value);
      costBox.textContent = `${srcNote} · Est. WebRTC cost: ~$${est.usdFormatted} (${
        est.creditsFormatted
      } credits) on ${est.effectiveModel} @ ${targetFps}fps · ${
        contOn ? "Continuous ON ($0 extra)" : "Single-Utterance ER Default"
      } · ≤60s guardrail`;
    } else {
      costBox.textContent = `Local clip selected (${(desc.fileSizeBytes / (1024 * 1024)).toFixed(
        1
      )} MB) — verifying ≤60s duration guardrail...`;
    }
  }
}

function probeVideoDurationFromBlobUrl(blobUrl) {
  return new Promise((resolve, reject) => {
    const probe = document.createElement("video");
    probe.preload = "metadata";
    probe.muted = true;
    const cleanup = () => {
      probe.removeAttribute("src");
      probe.load();
    };
    probe.onloadedmetadata = () => {
      const dur = Number(probe.duration);
      cleanup();
      if (Number.isFinite(dur) && dur > 0) {
        resolve(dur);
      } else {
        reject(new Error("Could not determine video duration from file metadata."));
      }
    };
    probe.onerror = () => {
      cleanup();
      reject(new Error("Browser could not decode the selected video file."));
    };
    probe.src = blobUrl;
  });
}

// 1. Probe /api/health on startup
async function checkServerHealth() {
  try {
    const res = await fetch("/api/health");
    const data = await res.json();
    state.serverConfigured = Boolean(data.configured && data.apiReachable);

    const connBadge = el("connection-badge");
    const connText = el("connection-badge-text");

    if (state.serverConfigured) {
      connBadge.className = "status-pill status-live";
      connText.textContent = "Sign-Speak /v1 Connected";
      el("diag-auth-status").textContent = `Live Server Key (${data.keyHint || "s8k_sk_***"})`;
      el("mode-banner").classList.add("hidden");
    } else if (data.configured && !data.apiReachable) {
      connBadge.className = "status-pill status-demo";
      connText.textContent = "API Error · Demo Fallback Ready";
      el("diag-auth-status").textContent = `Key set (${data.keyHint}) — API unreachable`;
      showBanner(
        "API CONNECTION ISSUE — Demo Fallback Ready",
        `Server found <code>SIGN_SPEAK_API_KEY</code>, but <code>GET /v1/usage</code> returned: ${escapeHtml(
          data.errorMessage || "unreachable"
        )}. Built-in samples remain testable with labeled offline data.`
      );
    } else {
      connBadge.className = "status-pill status-demo";
      connText.textContent = "Demo Mode (Awaiting API Key)";
      el("diag-auth-status").textContent = "Unconfigured (Demo Mode Active)";
      showBanner(
        "DEMO MODE — Preset CDC Offline Data Active",
        "<code>SIGN_SPEAK_API_KEY</code> is not set on the server yet. Click any CDC public-domain sample below to test the UI with clearly labeled <strong>Demo Data</strong>."
      );
    }

    updateTelemetry({
      endpoint: data.endpoint || "GET /v1/usage",
      latencyMs: data.latencyMs ?? 0,
      modeFlag: state.serverConfigured ? "Live /v1 Ready" : "Transparent Demo Mode",
      quotaDetail: data.quotaNotice
    });
  } catch {
    state.serverConfigured = false;
    el("connection-badge").className = "status-pill status-demo";
    el("connection-badge-text").textContent = "Offline Demo Mode";
    el("diag-auth-status").textContent = "Local / Offline Demo Mode";
  }
}

// 2. Render Sample Cards, Pain Scale, Nurse Quick Prompts, and Arrow-Key Navigation
function attachArrowNavigation(container, selector) {
  container.addEventListener("keydown", (e) => {
    if (!["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp"].includes(e.key)) return;
    const items = [...container.querySelectorAll(selector)];
    const idx = items.indexOf(document.activeElement);
    if (idx === -1) return;
    e.preventDefault();
    const dir = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : -1;
    const next = items[(idx + dir + items.length) % items.length];
    next.focus();
    next.click();
  });
}

function initStaticControls() {
  const modelSel = el("iris-model-select");
  if (modelSel) {
    modelSel.value = "iris.5.gaze";
  }

  const container = el("sample-cards-container");
  container.innerHTML = "";

  PUBLIC_DOMAIN_ASL_SAMPLES.forEach((sample, idx) => {
    const btn = document.createElement("button");
    btn.type = "button";
    const isSel = sample.id === state.selectedSampleId;
    btn.className = `sample-card-btn ${isSel ? "selected" : ""}`;
    btn.setAttribute("role", "radio");
    btn.setAttribute("aria-checked", isSel ? "true" : "false");
    btn.tabIndex = isSel || idx === 0 ? 0 : -1;
    btn.dataset.sampleId = sample.id;
    btn.innerHTML = `
      <div class="sample-card-top">
        <span>${escapeHtml(sample.badge)}</span>
        <span>${escapeHtml(sample.durationLabel)}</span>
      </div>
      <div class="sample-card-title">${escapeHtml(sample.title)}</div>
    `;
    btn.addEventListener("click", () => selectSample(sample.id));
    container.appendChild(btn);
  });
  attachArrowNavigation(container, ".sample-card-btn");

  const painRow = el("pain-buttons-row");
  for (let i = 0; i <= 10; i += 1) {
    const pBtn = document.createElement("button");
    pBtn.type = "button";
    pBtn.className = "pain-btn";
    pBtn.textContent = String(i);
    pBtn.setAttribute("role", "radio");
    pBtn.setAttribute("aria-checked", "false");
    pBtn.tabIndex = i === 0 ? 0 : -1;
    pBtn.setAttribute("aria-label", `Pain level ${i} out of 10`);
    pBtn.addEventListener("click", () => selectPainLevel(i));
    painRow.appendChild(pBtn);
  }
  attachArrowNavigation(painRow, ".pain-btn");

  el("clear-pain-btn").addEventListener("click", () => selectPainLevel(null));

  const quickRow = el("quick-prompts-row");
  NURSE_QUICK_PROMPTS.forEach((prompt) => {
    const cBtn = document.createElement("button");
    cBtn.type = "button";
    cBtn.className = "chip-btn";
    cBtn.textContent = prompt.label;
    cBtn.addEventListener("click", () => {
      el("nurse-followup-input").value = prompt.text;
      submitNurseAvatarPrompt(prompt.text, {
        presetPrompt: prompt,
        forceLive: false
      });
    });
    quickRow.appendChild(cBtn);
  });

  const video = el("patient-video");
  video.addEventListener("timeupdate", () => {
    if (!state.currentSegments.length || video.srcObject) return;
    const sampleOffset =
      state.currentProvenance === "demo" && !video.src.includes("/clips/")
        ? getSelectedSample().clipStartSec || 0
        : 0;
    const relTime = Math.max(0, video.currentTime - sampleOffset);
    document.querySelectorAll(".segment-item").forEach((li) => {
      const s = Number(li.dataset.start) || 0;
      const e = Number(li.dataset.end) || s + 2.5;
      li.classList.toggle("segment-active", relTime >= s && relTime <= e);
    });
  });

  loadSampleVideoPreview(PUBLIC_DOMAIN_ASL_SAMPLES[0]);
  refreshLoopbackSelectorUI();
}

function getSelectedSample() {
  return (
    PUBLIC_DOMAIN_ASL_SAMPLES.find((s) => s.id === state.selectedSampleId) ||
    PUBLIC_DOMAIN_ASL_SAMPLES[0]
  );
}

async function resolvePlayableSampleUrl(sample) {
  try {
    const head = await fetch(sample.recommendedClipPath, { method: "HEAD" });
    if (head.ok && (head.headers.get("content-type") || "").startsWith("video/")) {
      return {
        url: new URL(sample.recommendedClipPath, window.location.origin).href,
        isLocalTrim: true
      };
    }
  } catch {}
  return { url: sample.directMediaUrl, isLocalTrim: false };
}

async function checkLocalAssetExists(assetPath, expectedMimePrefix = "video/") {
  if (!assetPath) return false;
  try {
    const head = await fetch(assetPath, { method: "HEAD" });
    return head.ok && (head.headers.get("content-type") || "").startsWith(expectedMimePrefix);
  } catch {
    return false;
  }
}

async function loadSampleVideoPreview(sample) {
  const video = el("patient-video");
  video.pause();
  video.srcObject = null;
  video.controls = true;
  el("video-stage-label").textContent = "Patient ASL Video Feed";
  el("loopback-notice-banner").classList.add("hidden");
  setWebRtcBandwidthBanner("", "hidden");

  const resolved = await resolvePlayableSampleUrl(sample);
  const fragment = resolved.isLocalTrim
    ? ""
    : `#t=${sample.clipStartSec},${sample.clipEndSec}`;
  video.src = `${resolved.url}${fragment}`;

  const scopeNote = sample.cdcTopicScope ? ` · Clip Context: ${sample.cdcTopicScope}` : "";
  el("sample-attribution-line").innerHTML = `<strong>Source:</strong> ${escapeHtml(
    sample.attribution
  )}${escapeHtml(scopeNote)} · <a href="${escapeHtml(
    sample.wikimediaPageUrl
  )}" target="_blank" rel="noopener noreferrer">Wikimedia Archive</a>`;
}

function selectSample(sampleId) {
  state.selectedSampleId = sampleId;
  document.querySelectorAll(".sample-card-btn").forEach((btn) => {
    const active = btn.dataset.sampleId === sampleId;
    btn.classList.toggle("selected", active);
    btn.setAttribute("aria-checked", active ? "true" : "false");
    btn.tabIndex = active ? 0 : -1;
  });
  el("model-compare-card").classList.add("hidden");
  loadSampleVideoPreview(getSelectedSample());
}

function selectPainLevel(level) {
  state.selectedPainLevel = level;
  document.querySelectorAll(".pain-btn").forEach((btn, idx) => {
    const active = level === idx;
    btn.classList.toggle("selected", active);
    btn.setAttribute("aria-checked", active ? "true" : "false");
    btn.tabIndex = active || (level === null && idx === 0) ? 0 : -1;
  });
  if (state.currentTranscript) {
    renderTriageOutput(
      state.currentTranscript,
      state.currentSegments,
      state.currentProvenance,
      false
    );
  }
}

// 3. Patient Safety Read-Back Confirmation Gate
function updatePatientVerificationUI(status) {
  state.patientVerification = status;
  const badge = el("patient-confirm-badge");
  const nurseField = el("field-patient-consent");
  const alertBox = el("clinical-alert-box");

  if (status === "confirmed") {
    badge.textContent = "✓ Confirmed by Patient";
    badge.className = "data-badge badge-live";
    nurseField.textContent = "✓ Confirmed accurate by Deaf patient via read-back";
    nurseField.className = "field-verified";
  } else if (status === "flagged") {
    badge.textContent = "✕ Flagged Inaccurate — Interpreter Needed";
    badge.className = "data-badge badge-danger";
    nurseField.textContent =
      "✕ FLAGGED BY PATIENT — Do not chart; summon Certified Deaf Interpreter";
    nurseField.className = "field-alert";
    alertBox.textContent =
      "PATIENT FLAGGED TRANSLATION ERROR: Disregard automated transcript and connect a live Certified Deaf Interpreter (CDI) or ask patient to re-sign.";
    alertBox.classList.remove("hidden");
  } else {
    badge.textContent = "Awaiting Patient Confirmation";
    badge.className = "data-badge badge-neutral";
    nurseField.textContent = "Pending Deaf patient read-back confirmation";
    nurseField.className = "field-unfilled";
  }
}

// 4. Render Triage Card, Negation-Aware Red Flags, Verbatim Transcript, and Seekable Segments
function setFieldElement(id, fieldObj, isAlert = false) {
  const node = el(id);
  node.textContent = fieldObj.value;
  node.className = fieldObj.extracted ? (isAlert ? "field-alert" : "") : "field-unfilled";
}

function renderTriageOutput(text, segments, provenance, resetConfirmation = true) {
  state.currentTranscript = text || "";
  state.currentSegments = Array.isArray(segments) ? segments : [];
  setProvenanceBadge(provenance);

  if (resetConfirmation) {
    el("patient-confirm-box").classList.toggle("hidden", !state.currentTranscript);
    updatePatientVerificationUI("pending");
  }

  let prefix = "";
  if (provenance === "demo") {
    prefix = "[DEMO DATA] ";
  } else if (provenance === "live_loopback") {
    prefix = `[${LOOPBACK_DISCLAIMER_CDC}] `;
  } else if (provenance === "live_loopback_local") {
    prefix = `[${LOOPBACK_DISCLAIMER_LOCAL}] `;
  }

  el("persistent-caption-text").textContent = state.currentTranscript
    ? `${prefix}${state.currentTranscript}`
    : "No English text returned.";

  el("full-transcript-box").textContent = state.currentTranscript
    ? `${prefix}${state.currentTranscript}`
    : "No English text returned.";

  const extracted = extractStructuredTriage(state.currentTranscript, state.selectedPainLevel);
  setFieldElement("field-complaint", extracted.chiefComplaint);
  setFieldElement("field-location", extracted.bodyLocation);
  setFieldElement("field-pain", extracted.painSeverity);
  setFieldElement("field-duration", extracted.durationOnset);
  setFieldElement(
    "field-allergies",
    extracted.allergies,
    extracted.allergies.value.startsWith("ALERT:")
  );

  const alertBox = el("clinical-alert-box");
  if (state.patientVerification === "flagged") {
    // Preserve patient-flagged warning
  } else if (extracted.redFlags.length > 0) {
    const modeNote =
      provenance === "demo"
        ? " (Demo Reference)"
        : provenance === "live_loopback"
        ? " (Loopback Self-Test · CDC Public Domain)"
        : provenance === "live_loopback_local"
        ? " (Loopback Self-Test · Local Unseen File)"
        : "";
    alertBox.textContent = `HIGH-PRIORITY TRIAGE RED FLAGS${modeNote}: ${extracted.redFlags.join(
      " · "
    )}`;
    alertBox.classList.remove("hidden");
  } else {
    alertBox.classList.add("hidden");
  }

  const segList = el("segments-list");
  segList.innerHTML = "";
  const sampleOffset =
    provenance === "demo" && !el("patient-video").src.includes("/clips/")
      ? getSelectedSample().clipStartSec || 0
      : 0;

  state.currentSegments.forEach((seg) => {
    const li = document.createElement("li");
    li.className = "segment-item";
    const startSec = Number(seg.start) || 0;
    const endSec = Number(seg.end) || startSec + 2.5;
    li.dataset.start = String(startSec);
    li.dataset.end = String(endSec);

    const timeBtn = document.createElement("button");
    timeBtn.type = "button";
    timeBtn.className = "segment-time-btn";
    timeBtn.textContent = `${formatSeconds(startSec)} – ${formatSeconds(endSec)}`;
    timeBtn.setAttribute("aria-label", `Seek video to ${formatSeconds(startSec)}`);
    timeBtn.addEventListener("click", () => {
      const video = el("patient-video");
      if (!video.srcObject) {
        video.currentTime = startSec + sampleOffset;
        video.play().catch(() => {});
      }
      el("persistent-caption-text").textContent = `${prefix}${seg.text}`;
    });

    const span = document.createElement("span");
    span.className = "segment-text";
    span.textContent = seg.text || "";

    li.appendChild(timeBtn);
    li.appendChild(span);
    segList.appendChild(li);
  });

  const hasText = Boolean(state.currentTranscript);
  el("speak-transcript-btn").disabled = !hasText;
  el("download-vtt-btn").disabled = !hasText;
  el("copy-note-btn").disabled = !hasText;
}

// 5. Poll async translation job with 3-step live visual pipeline tracker (up to 77s)
async function pollTranslationJob(jobId, cacheKey = "", modelName = "IRIS 5") {
  const maxPolls = 55;
  const startedAt = Date.now();

  setPipelineProgress({
    visible: true,
    headline: `Running Live Sign-Speak ${modelName} Async Job...`,
    elapsedSec: 1,
    step: 2,
    jobLabel: `${jobId.slice(0, 14)}... (queued)`
  });

  for (let attempt = 1; attempt <= maxPolls; attempt += 1) {
    await new Promise((r) => setTimeout(r, 1400));
    const elapsedSec = Math.round((Date.now() - startedAt) / 1000);

    const query = new URLSearchParams({ id: jobId });
    if (cacheKey) query.set("cacheKey", cacheKey);
    const res = await fetch(`/api/translate?${query.toString()}`);
    const payload = await res.json();

    const jobStatus = payload.job?.status || "polling";
    setRecognitionStatus(
      `${modelName} ${jobStatus} (${elapsedSec}s · cold REST jobs take ~20–38s)`,
      "working"
    );
    setPipelineProgress({
      visible: true,
      headline: `Sign-Speak ${modelName} Processing (${jobStatus})...`,
      elapsedSec,
      step: 2,
      jobLabel: `${jobId.slice(0, 16)}... [${jobStatus}]`
    });
    el("persistent-caption-text").textContent = `Live Sign-Speak job ${jobId.slice(
      0,
      14
    )}... is ${jobStatus} (${elapsedSec}s elapsed). Subsequent clicks return instantly from server cache.`;

    updateTelemetry({
      endpoint: payload.endpoint || `GET /v1/sign/translations/${jobId}`,
      latencyMs: payload.latencyMs,
      jobId,
      modeFlag: `Status: ${jobStatus} (${elapsedSec}s)`
    });

    if (!res.ok || !payload.ok) {
      throw new Error(payload.error || "Failed polling Sign-Speak translation job.");
    }

    const job = payload.job;
    if (job.status === "completed") {
      setPipelineProgress({
        visible: true,
        headline: `Completed Live ${modelName} Translation`,
        elapsedSec,
        step: 3,
        jobLabel: `${jobId.slice(0, 16)}... [completed]`
      });
      setTimeout(() => setPipelineProgress({ visible: false }), 1200);
      return job;
    }
    if (job.status === "failed" || job.status === "canceled") {
      throw new Error(job.error?.message || `Translation job ${job.status}.`);
    }
  }
  throw new Error("Translation timed out after 75s waiting for Sign-Speak background job.");
}

function runSampleDemoFallback(sample, reasonNotice) {
  setPipelineProgress({ visible: false });
  setRecognitionStatus("Demo Data Loaded (Not Live API)", "done");
  renderTriageOutput(sample.demoResult.text, sample.demoResult.segments, "demo");
  updateTelemetry({
    endpoint: "Demo Preset Fallback (No live API call)",
    latencyMs: 0,
    jobId: sample.demoResult.id,
    modeFlag: reasonNotice || "DEMO DATA"
  });
}

async function runSingleUrlTranslation(url, model, sampleId, forceLive = false) {
  const started = Date.now();
  setPipelineProgress({
    visible: true,
    headline: `Submitting ASL Clip to ${model}...`,
    elapsedSec: 0,
    step: 1,
    jobLabel: "submitting..."
  });

  const res = await fetch("/api/translate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      inputType: "url",
      url,
      sampleId,
      forceLive,
      responseFormat: "vtt"
    })
  });
  const data = await res.json();
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  if (data.mode === "live_cached" && data.job?.status === "completed") {
    setPipelineProgress({ visible: false });
    return {
      job: data.job,
      elapsedMs: Date.now() - started,
      cached: true,
      endpoint: data.endpoint
    };
  }
  const completedJob =
    data.job?.status === "completed"
      ? data.job
      : await pollTranslationJob(data.job.id, data.cacheKey, model);
  return {
    job: completedJob,
    elapsedMs: Date.now() - started,
    cached: false,
    endpoint: data.endpoint
  };
}

// 6. Execute Sample Translation
async function handleTranslateSelectedSample() {
  const sample = getSelectedSample();
  const model = el("iris-model-select").value;
  const runBtn = el("run-sample-btn");
  const video = el("patient-video");
  video.play().catch(() => {});

  if (!state.serverConfigured) {
    runSampleDemoFallback(sample, "DEMO DATA (SIGN_SPEAK_API_KEY not set)");
    return;
  }

  const resolved = await resolvePlayableSampleUrl(sample);
  if (!resolved.isLocalTrim) {
    showBanner(
      "QUOTA GUARDRAIL — Trimmed Clip Missing in /public/clips/",
      `Live API key is active, but <code>${escapeHtml(
        sample.recommendedClipPath
      )}</code> was not found yet. Deploy the trimmed MP4 clip first so raw Wikimedia archives do not drain quota.`
    );
    runSampleDemoFallback(sample, "Quota Guardrail Protected");
    return;
  }

  runBtn.disabled = true;
  setRecognitionStatus(`Submitting clip to ${model}...`, "working");
  try {
    const result = await runSingleUrlTranslation(resolved.url, model, sample.id, false);
    setRecognitionStatus(
      result.cached
        ? `Verified Live (${model} · Cached 0s)`
        : `Verified Live (${model} · ${(result.elapsedMs / 1000).toFixed(1)}s)`,
      "done"
    );
    updateTelemetry({
      endpoint: result.endpoint,
      latencyMs: result.elapsedMs,
      jobId: result.job.id,
      modeFlag: result.cached ? "Live API Cached ($0 quota)" : `Verified Live (${model})`
    });
    renderTriageOutput(
      result.job.text,
      result.job.segments,
      result.cached ? "live_cached" : "live"
    );
  } catch (err) {
    setPipelineProgress({ visible: false });
    showBanner(
      "LIVE API ERROR — Showing Labeled Demo Fallback",
      `Sign-Speak API returned: <strong>${escapeHtml(
        err.message
      )}</strong>. Loaded clearly labeled Demo Data so workflow remains inspectable.`
    );
    runSampleDemoFallback(sample, `Fallback after error: ${err.message}`);
  } finally {
    runBtn.disabled = false;
  }
}

// 7. Side-by-Side IRIS 5 Dual-Model Comparison
async function handleCompareModels() {
  const sample = getSelectedSample();
  const cmpBtn = el("compare-models-btn");
  const card = el("model-compare-card");
  card.classList.remove("hidden");

  if (!state.serverConfigured) {
    el("compare-glimpse-meta").textContent = "DEMO MODE · Fast Tier Preview";
    el("compare-glimpse-text").textContent = `[DEMO] ${sample.demoResult.text}`;
    el("compare-gaze-meta").textContent = "DEMO MODE · Clinical Tier Preview";
    el("compare-gaze-text").textContent = `[DEMO] ${sample.demoResult.text}`;
    runSampleDemoFallback(sample, "DEMO Dual-Model Preview");
    return;
  }

  const resolved = await resolvePlayableSampleUrl(sample);
  if (!resolved.isLocalTrim) {
    el("compare-glimpse-meta").textContent = "Quota Guardrail Active";
    el("compare-glimpse-text").textContent = `Deploy ${sample.recommendedClipPath} first.`;
    return;
  }

  cmpBtn.disabled = true;
  el("compare-glimpse-meta").textContent = "Running iris.5.glimpse (~20–38s if uncached)...";
  el("compare-gaze-meta").textContent = "Running iris.5.gaze (~20–38s if uncached)...";

  try {
    const [glimpseRes, gazeRes] = await Promise.all([
      runSingleUrlTranslation(resolved.url, "iris.5.glimpse", sample.id, false),
      runSingleUrlTranslation(resolved.url, "iris.5.gaze", sample.id, false)
    ]);

    el("compare-glimpse-meta").textContent = `${
      glimpseRes.cached
        ? `Server Cache (${glimpseRes.elapsedMs} ms)`
        : `Live Batch (${(glimpseRes.elapsedMs / 1000).toFixed(1)} s)`
    } · Job ${glimpseRes.job.id}`;
    el("compare-glimpse-text").textContent = glimpseRes.job.text || "—";

    el("compare-gaze-meta").textContent = `${
      gazeRes.cached
        ? `Server Cache (${gazeRes.elapsedMs} ms)`
        : `Live Batch (${(gazeRes.elapsedMs / 1000).toFixed(1)} s)`
    } · Job ${gazeRes.job.id}`;
    el("compare-gaze-text").textContent = gazeRes.job.text || "—";

    renderTriageOutput(
      gazeRes.job.text,
      gazeRes.job.segments,
      gazeRes.cached ? "live_cached" : "live"
    );
  } catch (err) {
    setPipelineProgress({ visible: false });
    el("compare-glimpse-meta").textContent = "Comparison Error";
    el("compare-glimpse-text").textContent = err.message;
  } finally {
    cmpBtn.disabled = false;
  }
}

// 8. Execute Uploaded File Translation
function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Could not read local video file."));
    reader.readAsDataURL(file);
  });
}

async function handleTranslateUploadedFile() {
  const file = state.uploadedFile;
  if (!file) return;

  if (file.size > 25 * 1024 * 1024) {
    const alertBox = el("clinical-alert-box");
    alertBox.textContent =
      "Upload exceeds 25 MB safety limit. Please trim to a 10–30 second ASL clip.";
    alertBox.classList.remove("hidden");
    return;
  }

  if (!state.serverConfigured) {
    const alertBox = el("clinical-alert-box");
    alertBox.textContent =
      "Custom video upload requires SIGN_SPEAK_API_KEY on the server (SignIntake MD never fabricates transcripts for user-uploaded videos).";
    alertBox.classList.remove("hidden");
    return;
  }

  const model = el("iris-model-select").value;
  const deliveryMode = el("upload-delivery-mode").value;
  const uploadBtn = el("run-upload-btn");
  uploadBtn.disabled = true;

  setRecognitionStatus(`Uploading (${deliveryMode})...`, "working");
  setPipelineProgress({
    visible: true,
    headline: `Uploading Local ASL Clip (${deliveryMode})...`,
    elapsedSec: 0,
    step: 1,
    jobLabel: "uploading..."
  });

  try {
    const dataUrl = await fileToBase64(file);
    const res = await fetch("/api/translate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        inputType: deliveryMode,
        data: dataUrl,
        fileName: file.name,
        mimeType: file.type || "video/mp4",
        responseFormat: "vtt"
      })
    });
    const payload = await res.json();
    if (!res.ok || !payload.ok) {
      throw new Error(payload.error || `Upload failed with HTTP ${res.status}`);
    }

    updateTelemetry({
      endpoint: payload.endpoint,
      latencyMs: payload.latencyMs,
      jobId: payload.job?.id,
      modeFlag: `Uploaded via ${deliveryMode}`
    });

    const completedJob =
      payload.job?.status === "completed"
        ? payload.job
        : await pollTranslationJob(payload.job.id, "", model);

    setRecognitionStatus(`Verified Live (${model})`, "done");
    renderTriageOutput(completedJob.text, completedJob.segments, "live");
  } catch (err) {
    setPipelineProgress({ visible: false });
    setRecognitionStatus("Upload Translation Failed", "idle");
    const alertBox = el("clinical-alert-box");
    alertBox.textContent = `Upload translation error: ${err.message}`;
    alertBox.classList.remove("hidden");
  } finally {
    uploadBtn.disabled = false;
  }
}

// 9. Live WebRTC Streaming (v1.4.8: m=audio -> m=video SDP Order + Play-Before-Capture + 640x360 Bitrate/Resolution Lock + Full RTP/ICE Telemetry + Bounded 1/1 Self-Rescue)
export function inspectVideoElementVisibility(video, { autoUnhide = true } = {}) {
  if (!video) {
    return {
      visible: false,
      width: 0,
      height: 0,
      display: "missing",
      visibility: "missing",
      opacity: "0",
      reason: "video element missing"
    };
  }

  if (autoUnhide && video.classList && typeof video.classList.remove === "function") {
    video.classList.remove("hidden");
  }

  let display = video._cssDisplay || "block";
  let visibility = video._cssVisibility || "visible";
  let opacity = video._cssOpacity ?? "1";
  if (typeof globalThis.getComputedStyle === "function") {
    try {
      const cs = globalThis.getComputedStyle(video);
      if (cs) {
        display = cs.display || display;
        visibility = cs.visibility || visibility;
        opacity = cs.opacity ?? opacity;
      }
    } catch {}
  }

  let width = 0;
  let height = 0;
  if (typeof video.getBoundingClientRect === "function") {
    try {
      const rect = video.getBoundingClientRect();
      if (rect) {
        width = Math.round(Number(rect.width) || 0);
        height = Math.round(Number(rect.height) || 0);
      }
    } catch {}
  } else {
    width = Math.round(Number(video.clientWidth) || 0);
    height = Math.round(Number(video.clientHeight) || 0);
  }

  const notHiddenCss =
    display !== "none" && visibility !== "hidden" && Number(opacity) !== 0;
  const hasDimensions = width > 0 && height > 0;
  const visible = Boolean(notHiddenCss && hasDimensions);

  let reason = "ok";
  if (!notHiddenCss) {
    reason = `hidden by CSS (display=${display}, visibility=${visibility}, opacity=${opacity})`;
  } else if (!hasDimensions) {
    reason = `zero layout size (${width}x${height})`;
  }

  return { visible, width, height, display, visibility, opacity: String(opacity), reason };
}

export function captureVideoElementStream(
  video,
  fps = 30,
  { contentHint = DEFAULT_VIDEO_CONTENT_HINT } = {}
) {
  if (
    !video ||
    (typeof video.captureStream !== "function" &&
      typeof video.mozCaptureStream !== "function")
  ) {
    throw new Error(
      "This browser does not support HTMLVideoElement.captureStream(). Open SignIntake MD in desktop Chrome or Edge."
    );
  }

  const stream =
    typeof video.captureStream === "function"
      ? video.captureStream(fps)
      : video.mozCaptureStream(fps);

  const videoTracks =
    stream && typeof stream.getVideoTracks === "function" ? stream.getVideoTracks() : [];
  if (!stream || videoTracks.length === 0) {
    throw new Error(
      "video.captureStream(30) produced 0 video tracks; verify MP4/WebM video codec in desktop Chrome or Edge."
    );
  }

  const videoTrack = videoTracks[0];
  videoTrack.enabled = true;
  if (contentHint) {
    try {
      videoTrack.contentHint = contentHint;
    } catch {}
  }
  return { stream, videoTrack };
}

export function summarizeSdpMediaSections(sdpText) {
  const raw = String(sdpText || "");
  if (!raw.trim()) {
    return { sections: [], hasAudioFirstVideoSecond: false, videoCodecs: [], summary: "empty_sdp" };
  }

  const lines = raw.split(/\r?\n/);
  const sections = [];
  let current = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith("m=")) {
      if (current) sections.push(current);
      const parts = line.slice(2).split(/\s+/);
      current = {
        index: sections.length,
        kind: parts[0] || "unknown",
        port: Number(parts[1] ?? 0),
        proto: parts[2] || "",
        payloadTypes: parts.slice(3),
        mid: null,
        direction: "sendrecv",
        codecs: []
      };
      continue;
    }

    if (!current) continue;
    if (line.startsWith("a=mid:")) {
      current.mid = line.slice(6).trim();
    } else if (
      line === "a=sendonly" ||
      line === "a=recvonly" ||
      line === "a=sendrecv" ||
      line === "a=inactive"
    ) {
      current.direction = line.slice(2);
    } else if (line.startsWith("a=rtpmap:")) {
      const spaceIdx = line.indexOf(" ");
      if (spaceIdx !== -1) {
        const codecSpec = line.slice(spaceIdx + 1).trim();
        const codecName = codecSpec.split("/")[0];
        if (
          codecName &&
          !["rtx", "red", "ulpfec", "flexfec-03", "telephone-event", "cn"].includes(
            codecName.toLowerCase()
          ) &&
          !current.codecs.includes(codecName)
        ) {
          current.codecs.push(codecName);
        }
      }
    }
  }
  if (current) sections.push(current);

  const avSections = sections.filter((s) => s.kind === "audio" || s.kind === "video");
  const hasAudioFirstVideoSecond =
    avSections.length >= 2 &&
    avSections[0].kind === "audio" &&
    avSections[1].kind === "video";
  const videoSec = sections.find((s) => s.kind === "video") || null;
  const videoCodecs = videoSec ? videoSec.codecs : [];

  const summary = sections
    .map((s) => {
      const codecTxt = s.codecs.length ? ` codecs=[${s.codecs.join(",")}]` : "";
      return `m#${s.index}:${s.kind}(mid=${s.mid ?? "?"},port=${s.port},dir=${s.direction}${codecTxt})`;
    })
    .join(" | ");

  return {
    sections,
    videoSection: videoSec,
    hasAudioFirstVideoSecond,
    videoCodecs,
    summary
  };
}

// Applies ASL handshape-preserving encoding parameters on `RTCRtpSender` & `MediaStreamTrack`:
// 1. Sets `track.contentHint = "detail"` so Chromium's VideoStreamAdapter defaults to spatial clarity.
// 2. Mutates `sender.getParameters()` in-place (preserving `transactionId` and read-only `rid`/`ssrc` fields):
//    - `degradationPreference = "maintain-resolution"` (flexes FPS 30->22->18 on transient jitter instead of collapsing 640x360->320x180)
//    - `encodings[i] = { active: true, maxBitrate, maxFramerate, scaleResolutionDownBy: 1.0 }`
//      (`900 kbps` primary / `720 kbps` Stage-1 queue drain / `750 kbps` Stage-2 bounded retry)
export async function applyVideoSenderEncodingPolicy(
  sender,
  track = null,
  {
    profile = "primary",
    maxBitrate = undefined,
    maxFramerate = undefined,
    scaleResolutionDownBy = undefined,
    degradationPreference = undefined,
    contentHint = DEFAULT_VIDEO_CONTENT_HINT,
    logNote = null,
    tag = "sender.encoding_policy"
  } = {}
) {
  const preset = VIDEO_ENCODING_PROFILES[profile] || VIDEO_ENCODING_PROFILES.primary;
  const targetMaxBitrate =
    typeof maxBitrate === "number" && maxBitrate > 0 ? Math.round(maxBitrate) : preset.maxBitrate;
  const targetMaxFramerate =
    typeof maxFramerate === "number" && maxFramerate > 0
      ? Math.round(maxFramerate)
      : preset.maxFramerate;
  const targetScaleDown =
    typeof scaleResolutionDownBy === "number" && scaleResolutionDownBy >= 1.0
      ? scaleResolutionDownBy
      : preset.scaleResolutionDownBy;
  const targetDegPref = degradationPreference || preset.degradationPreference;

  const targetTrack = track || sender?.track || null;
  if (targetTrack) {
    targetTrack.enabled = true;
    if (contentHint) {
      try {
        targetTrack.contentHint = contentHint;
      } catch {}
    }
  }

  if (!sender || typeof sender.getParameters !== "function") {
    const summary = `profile=${preset.name} getParameters_unavailable hint=${
      targetTrack?.contentHint || "none"
    }`;
    if (typeof logNote === "function" && tag) logNote(tag, summary);
    return {
      applied: false,
      profileName: preset.name,
      degradationPreference: null,
      encodings: [],
      contentHint: targetTrack?.contentHint || null,
      maxBitrate: targetMaxBitrate,
      maxFramerate: targetMaxFramerate,
      scaleResolutionDownBy: targetScaleDown,
      summary
    };
  }

  let applied = false;
  let errorNote = "";
  try {
    const params = sender.getParameters() || {};
    params.degradationPreference = targetDegPref;

    const hasEncodings = Array.isArray(params.encodings) && params.encodings.length > 0;
    if (hasEncodings) {
      params.encodings.forEach((enc) => {
        if (!enc || typeof enc !== "object") return;
        enc.active = true;
        enc.maxBitrate = targetMaxBitrate;
        enc.maxFramerate = targetMaxFramerate;
        enc.scaleResolutionDownBy = targetScaleDown;
      });
    }

    if (typeof sender.setParameters === "function") {
      try {
        await sender.setParameters(params);
        applied = true;
      } catch (firstErr) {
        // Fallback if engine rejects degradationPreference combined with encodings or pre-negotiation fields
        try {
          const fallbackParams = sender.getParameters() || {};
          if (Array.isArray(fallbackParams.encodings) && fallbackParams.encodings.length > 0) {
            fallbackParams.encodings.forEach((enc) => {
              if (!enc || typeof enc !== "object") return;
              enc.active = true;
              enc.maxBitrate = targetMaxBitrate;
              enc.scaleResolutionDownBy = targetScaleDown;
            });
          }
          await sender.setParameters(fallbackParams);
          applied = true;
          errorNote = ` (partial_fallback:${firstErr?.name || "setParameters"})`;
        } catch (secondErr) {
          errorNote = ` (setParameters_err:${secondErr?.message || firstErr?.message || "unknown"})`;
        }
      }
    }
  } catch (err) {
    errorNote = ` (getParameters_err:${err?.message || "unknown"})`;
  }

  let finalParams = {};
  try {
    finalParams = sender.getParameters() || {};
  } catch {}
  const finalEncs = Array.isArray(finalParams.encodings) ? finalParams.encodings : [];
  const encTxt =
    finalEncs.length > 0
      ? finalEncs
          .map(
            (e, idx) =>
              `#${idx}(active=${e?.active !== false},maxBr=${e?.maxBitrate ?? "auto"},maxFps=${
                e?.maxFramerate ?? "auto"
              },scaleDown=${e?.scaleResolutionDownBy ?? 1})`
          )
          .join(",")
      : "[] (awaiting_negotiation)";

  const summary = `profile=${preset.name} degPref=${
    finalParams.degradationPreference || "default"
  } hint=${targetTrack?.contentHint || "none"} encodings=${encTxt}${errorNote}`;

  if (typeof logNote === "function" && tag) {
    logNote(tag, summary);
  }

  return {
    applied,
    profileName: preset.name,
    degradationPreference: finalParams.degradationPreference || null,
    encodings: finalEncs,
    contentHint: targetTrack?.contentHint || null,
    maxBitrate: targetMaxBitrate,
    maxFramerate: targetMaxFramerate,
    scaleResolutionDownBy: targetScaleDown,
    summary
  };
}

// Configures RTCPeerConnection media sections per official Sign-Speak `/v1/realtime/calls` spec:
// 1. Prepends `pc.addTransceiver("audio")` FIRST so m-line #0 is audio (when no audio track exists).
// 2. Attaches `primaryTrack` SECOND via `pc.addTrack()` so m-line #1 is video.
// 3. Sets video transceiver `direction = "sendonly"` and locks `maintain-resolution` + `maxBitrate` + `scaleResolutionDownBy: 1.0`.
export async function configurePeerMediaTransceivers(
  pc,
  mediaStream,
  logNote = () => {},
  {
    videoDirection = "sendonly",
    encodingProfile = "primary",
    maxBitrate = undefined,
    maxFramerate = undefined,
    scaleResolutionDownBy = undefined,
    degradationPreference = undefined
  } = {}
) {
  if (!pc || typeof pc.addTrack !== "function") {
    throw new Error("Invalid RTCPeerConnection: addTrack() is unavailable.");
  }
  const videoTracks =
    mediaStream && typeof mediaStream.getVideoTracks === "function"
      ? mediaStream.getVideoTracks()
      : [];
  if (videoTracks.length === 0) {
    throw new Error("MediaStream has 0 video tracks before RTCPeerConnection setup.");
  }

  // Official Sign-Speak §2 rule: m-line #0 MUST be audio, m-line #1 MUST be video!
  const audioTracks =
    mediaStream && typeof mediaStream.getAudioTracks === "function"
      ? mediaStream.getAudioTracks()
      : [];
  let audioTransceiver = null;
  if (audioTracks.length > 0) {
    pc.addTrack(audioTracks[0], mediaStream);
  } else if (typeof pc.addTransceiver === "function") {
    audioTransceiver = pc.addTransceiver("audio");
  }

  const primaryTrack = videoTracks[0];
  primaryTrack.enabled = true;
  const sender = pc.addTrack(primaryTrack, mediaStream);
  const sendersList = typeof pc.getSenders === "function" ? pc.getSenders() : [sender];

  if (
    !sender ||
    !sendersList.includes(sender) ||
    (sender.track && sender.track !== primaryTrack)
  ) {
    throw new Error(
      "RTCPeerConnection.addTrack() failed to attach an active video RTCRtpSender prior to session.admitted."
    );
  }

  let videoTransceiver = null;
  const transceivers = typeof pc.getTransceivers === "function" ? pc.getTransceivers() : [];
  for (const tr of transceivers) {
    if (tr && (tr.sender === sender || tr.receiver?.track?.kind === "video")) {
      videoTransceiver = tr;
      break;
    }
  }
  if (videoTransceiver && videoDirection) {
    try {
      videoTransceiver.direction = videoDirection;
    } catch {}
  }

  const encodingPolicy = await applyVideoSenderEncodingPolicy(sender, primaryTrack, {
    profile: encodingProfile,
    maxBitrate,
    maxFramerate,
    scaleResolutionDownBy,
    degradationPreference,
    logNote: null
  });

  const trSummary = transceivers.length
    ? transceivers
        .map(
          (t, idx) =>
            `t#${idx}:${
              t.sender === sender
                ? "video"
                : t.receiver?.track?.kind || (t === audioTransceiver ? "audio" : "media")
            }(dir=${t.direction || "?"})`
        )
        .join(",")
    : "transceivers=n/a";

  logNote(
    "sender.verified",
    `audio-first + video addTrack ok (track=${primaryTrack.id || "video-0"} state=${
      primaryTrack.readyState || "live"
    } muted=${Boolean(primaryTrack.muted)} enabled=${Boolean(
      primaryTrack.enabled
    )} ${trSummary} ${encodingPolicy.summary})`
  );

  return {
    sender,
    track: primaryTrack,
    audioTransceiver,
    videoTransceiver,
    encodingPolicy
  };
}

// Backwards-compatible synchronous wrapper for simple unit checks
export function attachVideoTrackAndVerifySender(pc, mediaStream, logNote = () => {}) {
  if (!pc || typeof pc.addTrack !== "function") {
    throw new Error("Invalid RTCPeerConnection: addTrack() is unavailable.");
  }
  const videoTracks =
    mediaStream && typeof mediaStream.getVideoTracks === "function"
      ? mediaStream.getVideoTracks()
      : [];
  if (videoTracks.length === 0) {
    throw new Error("MediaStream has 0 video tracks before RTCPeerConnection.addTrack().");
  }
  if (typeof pc.addTransceiver === "function") {
    pc.addTransceiver("audio");
  }
  const primaryTrack = videoTracks[0];
  primaryTrack.enabled = true;
  try {
    primaryTrack.contentHint = DEFAULT_VIDEO_CONTENT_HINT;
  } catch {}
  const sender = pc.addTrack(primaryTrack, mediaStream);
  const sendersList = typeof pc.getSenders === "function" ? pc.getSenders() : [sender];
  if (
    !sender ||
    !sendersList.includes(sender) ||
    (sender.track && sender.track !== primaryTrack)
  ) {
    throw new Error(
      "RTCPeerConnection.addTrack() failed to attach an active video RTCRtpSender prior to session.admitted."
    );
  }
  logNote(
    "sender.verified",
    `pre-admitted addTrack ok (track=${primaryTrack.id || "video-0"} state=${
      primaryTrack.readyState || "live"
    } enabled=${Boolean(primaryTrack.enabled)})`
  );
  return { sender, track: primaryTrack };
}

export function collectMediaPipelineDiagnostics({
  video = null,
  track = null,
  sender = null,
  pc = null,
  prevVideoTime = null
} = {}) {
  const curTime = video ? Number(video.currentTime || 0) : null;
  const timeDelta =
    curTime !== null && typeof prevVideoTime === "number"
      ? Number((curTime - prevVideoTime).toFixed(3))
      : null;

  const activeTrack = sender?.track || track || null;
  const transceivers =
    pc && typeof pc.getTransceivers === "function"
      ? pc.getTransceivers().map((t, i) => ({
          index: i,
          mid: t.mid ?? null,
          kind:
            t.sender?.track?.kind ||
            t.receiver?.track?.kind ||
            (i === 0 ? "audio" : "video"),
          direction: t.direction ?? null,
          currentDirection: t.currentDirection ?? null
        }))
      : [];

  let encodingsActive = null;
  let senderDegPref = null;
  let senderMaxBr = null;
  if (sender && typeof sender.getParameters === "function") {
    try {
      const p = sender.getParameters();
      senderDegPref = p?.degradationPreference || null;
      if (Array.isArray(p?.encodings) && p.encodings.length > 0) {
        encodingsActive = p.encodings.map((e) => e?.active !== false);
        senderMaxBr = p.encodings[0]?.maxBitrate || null;
      }
    } catch {}
  }

  const parts = [];
  if (video) {
    const dtStr =
      timeDelta !== null ? `(dt=${timeDelta >= 0 ? "+" : ""}${timeDelta.toFixed(2)}s)` : "";
    parts.push(
      `video[rs=${video.readyState} ${video.videoWidth || 0}x${
        video.videoHeight || 0
      } paused=${Boolean(video.paused)} rate=${Number(video.playbackRate || 1).toFixed(
        2
      )} t=${curTime.toFixed(2)}s${dtStr}]`
    );
  }
  if (activeTrack) {
    const hintStr = activeTrack.contentHint ? ` hint=${activeTrack.contentHint}` : "";
    parts.push(
      `track[id=${String(activeTrack.id || "vid").slice(0, 14)} state=${
        activeTrack.readyState || "?"
      } muted=${Boolean(activeTrack.muted)} enabled=${Boolean(activeTrack.enabled)}${hintStr}]`
    );
  }
  if (sender) {
    const dpStr = senderDegPref ? ` degPref=${senderDegPref}` : "";
    const mbStr = senderMaxBr ? ` maxBr=${Math.round(senderMaxBr / 1000)}k` : "";
    parts.push(
      `sender[trackId=${
        sender.track ? String(sender.track.id || "vid").slice(0, 14) : "null"
      }${
        encodingsActive ? ` encActive=${encodingsActive.join(",")}` : ""
      }${dpStr}${mbStr}]`
    );
  }
  if (transceivers.length > 0) {
    parts.push(
      `tr=[${transceivers
        .map((t) => `${t.kind}:mid=${t.mid ?? "?"}/${t.direction}->${t.currentDirection ?? "pending"}`)
        .join(", ")}]`
    );
  }

  return {
    currentTime: curTime,
    timeDelta,
    videoPaused: video ? Boolean(video.paused) : null,
    videoReadyState: video ? Number(video.readyState || 0) : null,
    videoWidth: video ? Number(video.videoWidth || 0) : 0,
    videoHeight: video ? Number(video.videoHeight || 0) : 0,
    trackId: activeTrack?.id || null,
    trackReadyState: activeTrack?.readyState || null,
    trackMuted: activeTrack ? Boolean(activeTrack.muted) : null,
    trackEnabled: activeTrack ? Boolean(activeTrack.enabled) : null,
    trackContentHint: activeTrack?.contentHint || null,
    senderTrackId: sender?.track?.id || null,
    degradationPreference: senderDegPref,
    maxBitrate: senderMaxBr,
    transceivers,
    summary: parts.join(" · ")
  };
}

// Enumerates ALL `outbound-rtp` entries individually PLUS active `codec` (VP8 vs H264), nominated ICE
// `candidate-pair` (`availableOutgoingBitrate`, `currentRoundTripTime`, `host/srflx/relay` path),
// `remote-inbound-rtp` (`packetsLost`, `fractionLost`, `jitter`), CPU `avgEncodeMs`, `qualityLimitationDurations`,
// `qualityLimitationResolutionChanges`, and instantaneous delta `measuredBitrateKbps` / `measuredFps`.
export async function readOutboundVideoStats(pc, prevSample = null) {
  const nowTs = Date.now();
  const snapshot = {
    timestampMs: nowTs,
    foundReport: false,
    framesSent: 0,
    bytesSent: 0,
    packetsSent: 0,
    framesEncoded: 0,
    frameWidth: null,
    frameHeight: null,
    framesPerSecond: null,
    targetBitrate: null,
    targetBitrateKbps: null,
    measuredBitrateBps: null,
    measuredBitrateKbps: null,
    measuredFps: null,
    qualityLimitationReason: null,
    qualityLimitationDurations: null,
    qualityLimitationResolutionChanges: null,
    encoderImplementation: null,
    codecMimeType: null,
    codecShortName: null,
    codecFmtp: null,
    keyFramesEncoded: null,
    nackCount: null,
    pliCount: null,
    firCount: null,
    retransmittedPacketsSent: null,
    totalEncodeTime: null,
    avgEncodeMs: null,
    availableOutgoingBitrate: null,
    availableOutgoingBitrateKbps: null,
    currentRoundTripTimeMs: null,
    localCandidateType: null,
    remoteCandidateType: null,
    candidateProtocol: null,
    packetsLost: null,
    fractionLostPct: null,
    jitterMs: null,
    allOutboundReports: [],
    networkSummary: "",
    perReportSummary: "0 outbound-rtp reports"
  };
  if (!pc || typeof pc.getStats !== "function") {
    return snapshot;
  }

  const stats = await pc.getStats();
  if (!stats || typeof stats.forEach !== "function") {
    return snapshot;
  }

  const codecsById = new Map();
  const localCandidatesById = new Map();
  const remoteCandidatesById = new Map();
  const candidatePairs = [];
  const remoteInboundVideo = [];
  const rawOutbound = [];
  let selectedPairId = null;

  stats.forEach((report) => {
    if (!report || !report.type) return;

    if (report.type === "codec") {
      const mime = String(report.mimeType || "");
      const shortName = mime.includes("/") ? mime.split("/")[1] : mime || null;
      codecsById.set(report.id, {
        id: report.id,
        mimeType: mime || null,
        shortName,
        clockRate: report.clockRate ?? null,
        sdpFmtpLine: report.sdpFmtpLine || null,
        payloadType: report.payloadType ?? null
      });
      return;
    }

    if (report.type === "local-candidate") {
      localCandidatesById.set(report.id, {
        candidateType: report.candidateType || null,
        protocol: report.protocol || null,
        relayProtocol: report.relayProtocol || null
      });
      return;
    }

    if (report.type === "remote-candidate") {
      remoteCandidatesById.set(report.id, {
        candidateType: report.candidateType || null,
        protocol: report.protocol || null
      });
      return;
    }

    if (report.type === "transport") {
      if (report.selectedCandidatePairId) {
        selectedPairId = report.selectedCandidatePairId;
      }
      return;
    }

    if (report.type === "candidate-pair") {
      candidatePairs.push(report);
      return;
    }

    if (report.type === "remote-inbound-rtp") {
      const rKind = report.kind || report.mediaType || "";
      if (rKind === "video" || (!rKind && typeof report.jitter === "number")) {
        remoteInboundVideo.push(report);
      }
      return;
    }

    if (report.type === "outbound-rtp" && !report.isRemote) {
      rawOutbound.push(report);
    }
  });

  // Resolve active / nominated ICE candidate pair
  let activePair = null;
  if (selectedPairId) {
    activePair = candidatePairs.find((p) => p.id === selectedPairId) || null;
  }
  if (!activePair) {
    activePair =
      candidatePairs.find((p) => p.nominated && p.state === "succeeded") ||
      candidatePairs.find((p) => p.selected === true) ||
      candidatePairs.find((p) => p.state === "succeeded") ||
      candidatePairs[0] ||
      null;
  }

  if (activePair) {
    if (typeof activePair.availableOutgoingBitrate === "number") {
      snapshot.availableOutgoingBitrate = activePair.availableOutgoingBitrate;
      snapshot.availableOutgoingBitrateKbps = Math.round(
        activePair.availableOutgoingBitrate / 1000
      );
    }
    if (typeof activePair.currentRoundTripTime === "number") {
      snapshot.currentRoundTripTimeMs = Number(
        (activePair.currentRoundTripTime * 1000).toFixed(1)
      );
    }
    const loc = activePair.localCandidateId
      ? localCandidatesById.get(activePair.localCandidateId)
      : null;
    const rem = activePair.remoteCandidateId
      ? remoteCandidatesById.get(activePair.remoteCandidateId)
      : null;
    snapshot.localCandidateType = loc?.candidateType || null;
    snapshot.remoteCandidateType = rem?.candidateType || null;
    snapshot.candidateProtocol = loc?.relayProtocol || loc?.protocol || rem?.protocol || null;
  }

  // Enumerate all outbound-rtp entries individually
  const videoSsrcs = new Set();
  let idx = 0;
  for (const report of rawOutbound) {
    const kind =
      report.kind ||
      report.mediaType ||
      (typeof report.framesSent === "number" || typeof report.framesEncoded === "number"
        ? "video"
        : "unknown");

    const codecObj = report.codecId ? codecsById.get(report.codecId) : null;
    const framesEncoded = Number(report.framesEncoded ?? 0);
    const totalEncodeTime =
      typeof report.totalEncodeTime === "number" ? report.totalEncodeTime : null;
    const avgEncodeMs =
      framesEncoded > 0 && totalEncodeTime !== null
        ? Number(((totalEncodeTime / framesEncoded) * 1000).toFixed(2))
        : null;
    const targetBitrate =
      typeof report.targetBitrate === "number" ? report.targetBitrate : null;
    const targetBitrateKbps =
      targetBitrate !== null ? Math.round(targetBitrate / 1000) : null;

    if (typeof report.timestamp === "number" && report.timestamp > 0) {
      snapshot.timestampMs = report.timestamp;
    }

    const entry = {
      index: idx++,
      id: report.id || `rtp_${idx}`,
      mid: report.mid ?? null,
      kind,
      ssrc: report.ssrc ?? null,
      active: report.active ?? null,
      codecMimeType: codecObj?.mimeType || null,
      codecShortName: codecObj?.shortName || null,
      codecFmtp: codecObj?.sdpFmtpLine || null,
      framesEncoded,
      framesSent: Number(report.framesSent ?? 0),
      packetsSent: Number(report.packetsSent ?? 0),
      bytesSent: Number(report.bytesSent ?? 0),
      frameWidth: report.frameWidth || null,
      frameHeight: report.frameHeight || null,
      framesPerSecond:
        typeof report.framesPerSecond === "number"
          ? Number(report.framesPerSecond.toFixed(1))
          : null,
      targetBitrate,
      targetBitrateKbps,
      keyFramesEncoded:
        typeof report.keyFramesEncoded === "number" ? report.keyFramesEncoded : null,
      nackCount: typeof report.nackCount === "number" ? report.nackCount : null,
      pliCount: typeof report.pliCount === "number" ? report.pliCount : null,
      firCount: typeof report.firCount === "number" ? report.firCount : null,
      retransmittedPacketsSent:
        typeof report.retransmittedPacketsSent === "number"
          ? report.retransmittedPacketsSent
          : null,
      qualityLimitationReason: report.qualityLimitationReason || null,
      qualityLimitationDurations: report.qualityLimitationDurations || null,
      qualityLimitationResolutionChanges:
        typeof report.qualityLimitationResolutionChanges === "number"
          ? report.qualityLimitationResolutionChanges
          : null,
      totalEncodeTime,
      avgEncodeMs,
      encoderImplementation: report.encoderImplementation || null
    };
    snapshot.allOutboundReports.push(entry);

    if (kind === "video" || (kind === "unknown" && (entry.framesSent > 0 || entry.framesEncoded > 0))) {
      snapshot.foundReport = true;
      if (entry.ssrc !== null) videoSsrcs.add(entry.ssrc);
      snapshot.framesSent += entry.framesSent;
      snapshot.bytesSent += entry.bytesSent;
      snapshot.packetsSent += entry.packetsSent;
      snapshot.framesEncoded += entry.framesEncoded;
      if (entry.frameWidth) snapshot.frameWidth = entry.frameWidth;
      if (entry.frameHeight) snapshot.frameHeight = entry.frameHeight;
      if (entry.framesPerSecond !== null) snapshot.framesPerSecond = entry.framesPerSecond;
      if (entry.targetBitrate !== null) {
        snapshot.targetBitrate = entry.targetBitrate;
        snapshot.targetBitrateKbps = entry.targetBitrateKbps;
      }
      if (entry.qualityLimitationReason) {
        snapshot.qualityLimitationReason = entry.qualityLimitationReason;
      }
      if (entry.qualityLimitationDurations) {
        snapshot.qualityLimitationDurations = entry.qualityLimitationDurations;
      }
      if (entry.qualityLimitationResolutionChanges !== null) {
        snapshot.qualityLimitationResolutionChanges = entry.qualityLimitationResolutionChanges;
      }
      if (entry.encoderImplementation) {
        snapshot.encoderImplementation = entry.encoderImplementation;
      }
      if (entry.codecMimeType) snapshot.codecMimeType = entry.codecMimeType;
      if (entry.codecShortName) snapshot.codecShortName = entry.codecShortName;
      if (entry.codecFmtp) snapshot.codecFmtp = entry.codecFmtp;
      if (entry.keyFramesEncoded !== null) snapshot.keyFramesEncoded = entry.keyFramesEncoded;
      if (entry.nackCount !== null) snapshot.nackCount = entry.nackCount;
      if (entry.pliCount !== null) snapshot.pliCount = entry.pliCount;
      if (entry.firCount !== null) snapshot.firCount = entry.firCount;
      if (entry.retransmittedPacketsSent !== null) {
        snapshot.retransmittedPacketsSent = entry.retransmittedPacketsSent;
      }
      if (entry.totalEncodeTime !== null) snapshot.totalEncodeTime = entry.totalEncodeTime;
      if (entry.avgEncodeMs !== null) snapshot.avgEncodeMs = entry.avgEncodeMs;
    }
  }

  // Match remote-inbound-rtp for video SSRC (if available)
  const matchedRemote =
    remoteInboundVideo.find((r) => r.ssrc && videoSsrcs.has(r.ssrc)) ||
    remoteInboundVideo[0] ||
    null;
  if (matchedRemote) {
    if (typeof matchedRemote.packetsLost === "number") {
      snapshot.packetsLost = matchedRemote.packetsLost;
    }
    if (typeof matchedRemote.fractionLost === "number") {
      snapshot.fractionLostPct = Number((matchedRemote.fractionLost * 100).toFixed(2));
    }
    if (typeof matchedRemote.jitter === "number") {
      snapshot.jitterMs = Number((matchedRemote.jitter * 1000).toFixed(1));
    }
    if (
      snapshot.currentRoundTripTimeMs === null &&
      typeof matchedRemote.roundTripTime === "number"
    ) {
      snapshot.currentRoundTripTimeMs = Number((matchedRemote.roundTripTime * 1000).toFixed(1));
    }
  }

  // Compute instantaneous outbound video bitrate & FPS delta from prevSample
  if (
    snapshot.foundReport &&
    prevSample &&
    typeof prevSample.timestampMs === "number" &&
    typeof prevSample.bytesSent === "number"
  ) {
    const dtMs = snapshot.timestampMs - prevSample.timestampMs;
    const dBytes = snapshot.bytesSent - prevSample.bytesSent;
    if (dtMs >= 200 && dBytes >= 0) {
      snapshot.measuredBitrateBps = Math.round((dBytes * 8 * 1000) / dtMs);
      snapshot.measuredBitrateKbps = Math.round(snapshot.measuredBitrateBps / 1000);
      if (typeof prevSample.framesSent === "number") {
        const dFrames = Math.max(0, snapshot.framesSent - prevSample.framesSent);
        snapshot.measuredFps = Number(((dFrames * 1000) / dtMs).toFixed(1));
      }
    }
  }

  const netParts = [];
  if (snapshot.measuredBitrateKbps !== null) netParts.push(`br=${snapshot.measuredBitrateKbps}kbps`);
  if (snapshot.targetBitrateKbps !== null) netParts.push(`targetBr=${snapshot.targetBitrateKbps}kbps`);
  if (snapshot.availableOutgoingBitrateKbps !== null) {
    netParts.push(`availBr=${snapshot.availableOutgoingBitrateKbps}kbps`);
  }
  if (snapshot.currentRoundTripTimeMs !== null) {
    netParts.push(`rtt=${snapshot.currentRoundTripTimeMs}ms`);
  }
  if (snapshot.packetsLost !== null) {
    const fracTxt =
      snapshot.fractionLostPct !== null && snapshot.fractionLostPct > 0
        ? `(${snapshot.fractionLostPct}%)`
        : "";
    netParts.push(`lost=${snapshot.packetsLost}${fracTxt}`);
  }
  if (snapshot.jitterMs !== null) netParts.push(`jit=${snapshot.jitterMs}ms`);
  if (snapshot.localCandidateType || snapshot.remoteCandidateType || snapshot.candidateProtocol) {
    const pathTxt = [snapshot.localCandidateType, snapshot.remoteCandidateType]
      .filter(Boolean)
      .join("->");
    const protoTxt = snapshot.candidateProtocol ? `/${snapshot.candidateProtocol}` : "";
    netParts.push(`ice=${pathTxt || "active"}${protoTxt}`);
  }
  snapshot.networkSummary = netParts.join(" ");

  if (snapshot.allOutboundReports.length > 0) {
    const perReportTxt = snapshot.allOutboundReports
      .map((r) => {
        if (r.kind === "audio") {
          return `[#${r.index} audio mid=${r.mid ?? "?"} pkts=${r.packetsSent} bytes=${r.bytesSent}]`;
        }
        const codecTxt = r.codecShortName ? ` codec=${r.codecShortName}` : "";
        const fpsVal = r.framesPerSecond ?? snapshot.measuredFps;
        const fpsTxt = fpsVal !== null && fpsVal !== undefined ? `@${fpsVal}fps` : "";
        const res = r.frameWidth && r.frameHeight ? ` ${r.frameWidth}x${r.frameHeight}${fpsTxt}` : "";
        let lim = "";
        if (r.qualityLimitationReason) {
          const d = r.qualityLimitationDurations;
          const durDetail =
            d && (Number(d.bandwidth) > 0 || Number(d.cpu) > 0)
              ? `(bw:${Number(d.bandwidth || 0).toFixed(1)}s,cpu:${Number(d.cpu || 0).toFixed(1)}s${
                  r.qualityLimitationResolutionChanges !== null
                    ? `,resChg:${r.qualityLimitationResolutionChanges}`
                    : ""
                })`
              : r.qualityLimitationResolutionChanges
              ? `(resChg:${r.qualityLimitationResolutionChanges})`
              : "";
          if (r.qualityLimitationReason !== "none" || durDetail) {
            lim = ` lim=${r.qualityLimitationReason}${durDetail}`;
          }
        }
        const encMsTxt = r.avgEncodeMs !== null ? ` encMs=${r.avgEncodeMs}ms` : "";
        const kfPliTxt =
          r.keyFramesEncoded !== null || r.pliCount !== null || r.nackCount !== null
            ? ` kf=${r.keyFramesEncoded ?? 0}/pli=${r.pliCount ?? 0}/nack=${r.nackCount ?? 0}`
            : "";
        const encImpl = r.encoderImplementation ? ` enc=${r.encoderImplementation}` : "";
        return `[#${r.index} ${r.kind} mid=${r.mid ?? "?"} ssrc=${r.ssrc ?? "?"}${codecTxt} framesEnc=${
          r.framesEncoded
        } framesSent=${r.framesSent} pkts=${r.packetsSent} bytes=${r.bytesSent}${res}${lim}${encMsTxt}${kfPliTxt}${encImpl}]`;
      })
      .join(" ");

    snapshot.perReportSummary = snapshot.networkSummary
      ? `${perReportTxt} · net[${snapshot.networkSummary}]`
      : perReportTxt;
  }

  return snapshot;
}

// Pure, deterministic 2-stage bounded bandwidth degradation & resolution self-rescue state machine:
// - Stage 1 (In-Place Encoding Stabilization, $0 extra quota):
//   Fires once when `frameWidth < targetMinWidth` (e.g. 320x180) OR `lim=bandwidth` persists for 2 consecutive polls (~3s).
//   Re-asserts `degradationPreference = "maintain-resolution"`, `scaleResolutionDownBy = 1.0`, and clamps `maxBitrate = 720 kbps`
//   so Chromium's GCC drains send-queue delay without collapsing spatial resolution.
// - Stage 2 (Bounded Single Auto-Reopen, STRICT max 1 retry per user run):
//   Fires ONLY if genuine degradation persists AFTER Stage 1 (`frameWidth < targetMinWidth` for 2 consecutive polls ~3s,
//   OR severe bandwidth starvation `lim=bandwidth` with `<180 kbps` / `<15 fps` for 3 consecutive polls ~4.5s).
//   If Loopback mode & `autoRetryCount < 1` & clip progress `< 75%`: aborts degraded stream early (saving remaining quota!)
//   and reopens ONCE (`1/1`) from 0.0s with `retry_conservative` (`750 kbps`, `maintain-resolution`).
//   Otherwise (retry `1/1` already used, live human webcam, or clip `>= 75%` near end): NEVER reopens again and latches an
//   honest UI bandwidth degradation banner.
export function createBandwidthDegradationMonitor({
  sourceVideoWidth = TARGET_MIN_SIGNING_WIDTH,
  targetMinWidth = null,
  allowAutoReopen = true,
  autoRetryCount = 0,
  maxAutoRetries = MAX_BANDWIDTH_AUTO_RETRIES,
  getClipProgressRatio = () => 0,
  maxReopenProgressRatio = 0.75,
  severeBitrateFloorKbps = 180,
  severeFpsFloor = 15,
  onStage1Stabilize = async () => {},
  onStage2AutoReopen = async () => {},
  onDegradationWarning = () => {},
  onDegradationRecovered = () => {},
  onLog = () => {}
} = {}) {
  const resolvedMinWidth =
    typeof targetMinWidth === "number" && targetMinWidth > 0
      ? targetMinWidth
      : typeof sourceVideoWidth === "number" && sourceVideoWidth > 0
      ? Math.min(TARGET_MIN_SIGNING_WIDTH, sourceVideoWidth)
      : TARGET_MIN_SIGNING_WIDTH;

  let lowResStreak = 0;
  let bwLimStreak = 0;
  let severeBwStreak = 0;
  let stage1Applied = false;
  let stage2Triggered = false;
  let reopenTriggered = false;
  let degradationLatched = false;
  let warningActive = false;
  let lastResolution = null;

  function getState() {
    return {
      resolvedMinWidth,
      lowResStreak,
      bwLimStreak,
      severeBwStreak,
      stage1Applied,
      stage2Triggered,
      reopenTriggered,
      degradationLatched,
      warningActive,
      autoRetryCount,
      maxAutoRetries,
      lastResolution
    };
  }

  async function evaluateSnapshot(snap) {
    if (!snap || !snap.foundReport || Number(snap.framesEncoded || 0) <= 0) {
      return { action: "awaiting_frames", state: getState() };
    }

    const fw = typeof snap.frameWidth === "number" ? snap.frameWidth : 0;
    const fh = typeof snap.frameHeight === "number" ? snap.frameHeight : 0;
    if (fw > 0 && fh > 0) {
      lastResolution = `${fw}x${fh}`;
    }

    const isLowRes = fw > 0 && fw < resolvedMinWidth;
    const isBwLimited = snap.qualityLimitationReason === "bandwidth";

    const refKbps =
      typeof snap.measuredBitrateKbps === "number" && snap.measuredBitrateKbps > 0
        ? snap.measuredBitrateKbps
        : typeof snap.targetBitrateKbps === "number" && snap.targetBitrateKbps > 0
        ? snap.targetBitrateKbps
        : typeof snap.availableOutgoingBitrateKbps === "number" &&
          snap.availableOutgoingBitrateKbps > 0
        ? snap.availableOutgoingBitrateKbps
        : null;

    const refFps =
      typeof snap.framesPerSecond === "number" && snap.framesPerSecond > 0
        ? snap.framesPerSecond
        : typeof snap.measuredFps === "number" && snap.measuredFps > 0
        ? snap.measuredFps
        : null;

    const isSevereStarvation =
      isBwLimited &&
      ((typeof refKbps === "number" && refKbps < severeBitrateFloorKbps) ||
        (typeof refFps === "number" && refFps < severeFpsFloor));

    lowResStreak = isLowRes ? lowResStreak + 1 : 0;
    bwLimStreak = isBwLimited ? bwLimStreak + 1 : 0;
    severeBwStreak = isSevereStarvation ? severeBwStreak + 1 : 0;

    const metricTag = `${lastResolution || "pending_res"} lim=${
      snap.qualityLimitationReason || "none"
    }${refKbps !== null ? ` br=${refKbps}kbps` : ""}${
      refFps !== null ? ` fps=${refFps}` : ""
    }`;

    // Stage 1: In-place sender encoding clamp ($0 extra quota)
    if (!stage1Applied && (lowResStreak >= 1 || bwLimStreak >= 2)) {
      stage1Applied = true;
      const triggerCause = isLowRes ? "resolution_below_640" : "sustained_lim_bandwidth";
      onLog(
        "rtp.bandwidth_stage1_clamp",
        `cause=${triggerCause} (${metricTag}) -> clamping maxBitrate=${Math.round(
          STAGE1_CLAMP_MAX_BITRATE_BPS / 1000
        )}kbps & re-asserting maintain-resolution`
      );
      await onStage1Stabilize({
        snap,
        cause: triggerCause,
        isLowRes,
        isBwLimited,
        isSevereStarvation,
        state: getState()
      });

      if (isLowRes || isSevereStarvation) {
        warningActive = true;
        onDegradationWarning({
          level: "stabilizing",
          frameWidth: fw || null,
          frameHeight: fh || null,
          reason: snap.qualityLimitationReason || "resolution_downscale",
          measuredBitrateKbps: refKbps,
          autoRetryCount,
          maxAutoRetries,
          message: `WebRTC Uplink Notice: Bandwidth congestion detected (${metricTag}) — applying maintain-resolution @ 720 kbps stabilization...`
        });
      }

      if (lowResStreak < 2 && severeBwStreak < 3) {
        return { action: "stage1_clamp", state: getState() };
      }
    }

    // Stage 2: Sustained genuine degradation (`frameWidth < 640` for >=2 polls ~3s OR severe starvation for >=3 polls ~4.5s)
    if (!stage2Triggered && (lowResStreak >= 2 || severeBwStreak >= 3)) {
      stage2Triggered = true;
      const progressRatio = Math.max(0, Number(getClipProgressRatio() || 0));
      const canAutoReopen = Boolean(
        allowAutoReopen &&
          autoRetryCount < maxAutoRetries &&
          progressRatio < maxReopenProgressRatio
      );

      if (canAutoReopen) {
        reopenTriggered = true;
        warningActive = true;
        const nextAttempt = autoRetryCount + 1;
        onLog(
          "rtp.bandwidth_stage2_reopen",
          `sustained degradation (${metricTag}, progress=${Math.round(
            progressRatio * 100
          )}%) -> closing degraded stream early & auto-reopening (${nextAttempt}/${maxAutoRetries} max) at 750kbps maintain-resolution`
        );
        onDegradationWarning({
          level: "reopening",
          retryAttempt: nextAttempt,
          maxAutoRetries,
          frameWidth: fw || null,
          frameHeight: fh || null,
          reason: snap.qualityLimitationReason || "resolution_downscale",
          measuredBitrateKbps: refKbps,
          message: `WebRTC Uplink Degraded (${metricTag}): Auto-reopening once (${nextAttempt}/${maxAutoRetries} max) from 0.0s with stabilized 640×360 @ 750 kbps profile to protect ASL handshape accuracy...`
        });
        await onStage2AutoReopen({
          snap,
          retryAttempt: nextAttempt,
          maxAutoRetries,
          progressRatio,
          metricTag
        });
        return { action: "stage2_reopen", state: getState() };
      }

      degradationLatched = true;
      warningActive = true;
      const skipReason =
        autoRetryCount >= maxAutoRetries
          ? "retry_cap_reached_1_of_1"
          : !allowAutoReopen
          ? "live_camera_no_interrupt"
          : "clip_past_75pct_threshold";

      onLog(
        "rtp.bandwidth_degraded_latched",
        `sustained degradation (${metricTag}) · reopen skipped (${skipReason}) -> keeping maintain-resolution & showing honest UI notice`
      );
      const retryNote =
        autoRetryCount >= maxAutoRetries
          ? `1/${maxAutoRetries} auto-recovery used`
          : !allowAutoReopen
          ? "live camera kept active"
          : "near clip end";
      onDegradationWarning({
        level: "latched",
        skipReason,
        autoRetryCount,
        maxAutoRetries,
        frameWidth: fw || null,
        frameHeight: fh || null,
        reason: snap.qualityLimitationReason || "bandwidth",
        measuredBitrateKbps: refKbps,
        message: `WebRTC Uplink Degraded (${metricTag} · ${retryNote}): Network bandwidth constrained video quality, which may reduce ASL recognition accuracy. If the transcript is incomplete, use "Public-Domain CDC Samples" or "Upload Short Clip" REST mode.`
      });
      return { action: "stage2_latched", skipReason, state: getState() };
    }

    // Recovery after Stage 1 / transient dip
    if (
      warningActive &&
      !reopenTriggered &&
      lowResStreak === 0 &&
      !isSevereStarvation &&
      fw >= resolvedMinWidth
    ) {
      warningActive = false;
      degradationLatched = false;
      onLog("rtp.bandwidth_recovered", `640x360 resolution restored (${metricTag})`);
      onDegradationRecovered({
        snap,
        frameWidth: fw,
        frameHeight: fh,
        message: `WebRTC Uplink Stabilized: ${fw}×${fh} ASL handshape resolution restored (${
          refKbps !== null ? `${refKbps} kbps` : "maintain-resolution active"
        }).`
      });
      return { action: "recovered", state: getState() };
    }

    return { action: "none", state: getState() };
  }

  return {
    evaluateSnapshot,
    getState
  };
}

export function createOutboundFramesWatchdog({
  pc,
  sender,
  video = null,
  track = null,
  isActive = () => true,
  recaptureTrack = null,
  onExtraStream = () => {},
  onLog = () => {},
  onZeroFramesWarning = () => {},
  onRecovered = () => {},
  sourceVideoWidth = TARGET_MIN_SIGNING_WIDTH,
  targetFps = DEFAULT_REALTIME_FPS,
  allowAutoReopen = false,
  autoRetryCount = 0,
  maxAutoRetries = MAX_BANDWIDTH_AUTO_RETRIES,
  getClipProgressRatio = () => 0,
  onBandwidthAutoReopen = async () => {},
  onBandwidthWarning = () => {},
  onBandwidthRecovered = () => {},
  watchdogDelayMs = 3_000,
  postReplaceCheckMs = 2_500,
  pollIntervalMs = 1_500,
  maxPollTicks = 30,
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (id) => clearTimeout(id),
  setTick = (fn, ms) => setInterval(fn, ms),
  clearTick = (id) => clearInterval(id)
}) {
  let stopped = false;
  let watchdogTimerId = null;
  let postReplaceTimerId = null;
  let pollIntervalId = null;
  let pollTicks = 0;
  let replaceAttempted = false;
  let replaceSucceeded = false;
  let recoveredAfterReplace = false;
  let lastFramesSent = 0;
  let prevVideoTime = video ? Number(video.currentTime || 0) : null;
  let prevStatsSample = null;

  const resolvedTargetFps = Number(targetFps) === 30 ? 30 : 15;
  const bandwidthMonitor = createBandwidthDegradationMonitor({
    sourceVideoWidth:
      video && Number(video.videoWidth) > 0 ? Number(video.videoWidth) : sourceVideoWidth,
    allowAutoReopen,
    autoRetryCount,
    maxAutoRetries,
    getClipProgressRatio,
    severeFpsFloor: resolvedTargetFps <= 15 ? 8 : 15,
    onStage1Stabilize: async () => {
      await applyVideoSenderEncodingPolicy(sender, sender?.track || track, {
        profile: "stabilize",
        maxFramerate: resolvedTargetFps,
        logNote: onLog,
        tag: "sender.stage1_stabilized"
      });
    },
    onStage2AutoReopen: async (ctx) => {
      await onBandwidthAutoReopen(ctx);
    },
    onDegradationWarning: onBandwidthWarning,
    onDegradationRecovered: onBandwidthRecovered,
    onLog
  });

  function updatePrevStats(snap) {
    if (snap && snap.foundReport) {
      prevStatsSample = {
        timestampMs: snap.timestampMs,
        bytesSent: snap.bytesSent,
        framesSent: snap.framesSent
      };
    }
  }

  function logPipelineAndStats(tag, snap) {
    const mediaDiag = collectMediaPipelineDiagnostics({
      video,
      track: sender?.track || track,
      sender,
      pc,
      prevVideoTime
    });
    if (mediaDiag.currentTime !== null) {
      prevVideoTime = mediaDiag.currentTime;
    }
    if (mediaDiag.summary) {
      onLog("media.probe", mediaDiag.summary);
    }
    onLog(
      tag,
      `videoFramesSent=${snap.framesSent} videoBytesSent=${snap.bytesSent} · ${snap.perReportSummary}`
    );
    return mediaDiag;
  }

  function stopPollingOnly() {
    if (pollIntervalId !== null) {
      clearTick(pollIntervalId);
      pollIntervalId = null;
    }
  }

  async function pollOnce() {
    if (stopped || !isActive()) return null;
    pollTicks += 1;
    if (pollTicks > maxPollTicks) {
      stopPollingOnly();
      return null;
    }
    try {
      const snap = await readOutboundVideoStats(pc, prevStatsSample);
      updatePrevStats(snap);
      if (stopped || !isActive()) return snap;
      lastFramesSent = snap.framesSent;
      logPipelineAndStats("rtp.outbound", snap);

      if (replaceAttempted && !recoveredAfterReplace && snap.framesSent > 0) {
        recoveredAfterReplace = true;
        onLog(
          "rtp.recovered",
          `framesSent=${snap.framesSent} climbing after sender.replaceTrack() fallback`
        );
        onRecovered(
          `Recovered via replaceTrack() — outbound framesSent=${snap.framesSent} actively streaming`
        );
      }

      if (!stopped && isActive()) {
        await bandwidthMonitor.evaluateSnapshot(snap);
      }
      return snap;
    } catch (err) {
      onLog("rtp.stats_error", err?.message || "pc.getStats() failed");
      return null;
    }
  }

  async function runPostReplaceVerification() {
    if (stopped || !isActive()) return null;
    try {
      const postSnap = await readOutboundVideoStats(pc, prevStatsSample);
      updatePrevStats(postSnap);
      if (stopped || !isActive()) return postSnap;
      lastFramesSent = postSnap.framesSent;
      const mediaDiag = logPipelineAndStats("rtp.post_replace_check", postSnap);

      if (postSnap.framesSent > 0) {
        if (!recoveredAfterReplace) {
          recoveredAfterReplace = true;
          onLog(
            "rtp.recovered",
            `framesSent=${postSnap.framesSent} bytesSent=${postSnap.bytesSent} confirmed after replaceTrack()`
          );
          onRecovered(
            `Recovered via replaceTrack() — outbound framesSent=${postSnap.framesSent} actively streaming`
          );
        }
      } else {
        const badTr = mediaDiag.transceivers.find(
          (t) =>
            t.kind === "video" &&
            t.currentDirection &&
            t.currentDirection !== "sendonly" &&
            t.currentDirection !== "sendrecv"
        );
        const reasonHint = badTr
          ? `video transceiver negotiated currentDirection=${badTr.currentDirection}`
          : "verify foreground desktop Chrome/Edge tab & H.264/VP8 codec";
        onLog(
          "rtp.still_zero_after_replace",
          `framesSent=0 bytesSent=${postSnap.bytesSent} (${reasonHint})`
        );
        onZeroFramesWarning(
          `WebRTC Diagnostic: framesSent is still 0 after replaceTrack() fallback (${reasonHint}).`
        );
      }
      return postSnap;
    } catch (err) {
      onLog("rtp.stats_error", err?.message || "post-replace getStats failed");
      return null;
    }
  }

  async function runThreeSecondCheck() {
    if (stopped || !isActive()) return null;
    let snap;
    try {
      snap = await readOutboundVideoStats(pc, prevStatsSample);
      updatePrevStats(snap);
    } catch (err) {
      onLog("rtp.stats_error", err?.message || "3s watchdog getStats failed");
      return null;
    }
    if (stopped || !isActive()) return snap;
    lastFramesSent = snap.framesSent;

    if (snap.framesSent > 0) {
      onLog(
        "rtp.watchdog_3s_ok",
        `Healthy at 3s: videoFramesSent=${snap.framesSent} videoBytesSent=${snap.bytesSent} · ${snap.perReportSummary}`
      );
      await bandwidthMonitor.evaluateSnapshot(snap);
      return snap;
    }

    replaceAttempted = true;
    const canReplace = Boolean(
      sender &&
        typeof sender.replaceTrack === "function" &&
        typeof recaptureTrack === "function"
    );

    onLog(
      "rtp.zero_frames_3s",
      `videoFramesSent=0 at 3.0s (${snap.perReportSummary}) -> ${
        canReplace ? "attempting sender.replaceTrack() fallback" : "replaceTrack unavailable"
      }`
    );
    onZeroFramesWarning(
      canReplace
        ? "WebRTC Diagnostic: 0 frames sent 3s after play() — auto-attempting RTCRtpSender.replaceTrack() fallback..."
        : "WebRTC Diagnostic: 0 frames sent 3s after play() and RTCRtpSender.replaceTrack() is unavailable."
    );

    if (!canReplace) {
      return snap;
    }

    try {
      const fresh = await recaptureTrack();
      if (stopped || !isActive()) return snap;
      const freshTrack = fresh?.videoTrack || fresh?.track || null;
      if (!freshTrack) {
        throw new Error("recaptureTrack() returned no videoTrack.");
      }
      if (fresh?.stream) {
        onExtraStream(fresh.stream);
      }
      freshTrack.enabled = true;
      try {
        freshTrack.contentHint = DEFAULT_VIDEO_CONTENT_HINT;
      } catch {}
      await sender.replaceTrack(freshTrack);
      replaceSucceeded = true;
      onLog(
        "rtp.replace_track_ok",
        `sender.replaceTrack(${freshTrack.id || "video-rebound"}) succeeded (state=${
          freshTrack.readyState || "live"
        } muted=${Boolean(freshTrack.muted)} hint=${freshTrack.contentHint || "none"})`
      );
    } catch (err) {
      onLog("rtp.replace_track_failed", err?.message || "sender.replaceTrack() rejected");
      onZeroFramesWarning(
        `WebRTC Diagnostic: framesSent=0 at 3s and replaceTrack() fallback failed (${
          err?.message || "unknown error"
        }).`
      );
      return snap;
    }

    postReplaceTimerId = setTimer(() => {
      runPostReplaceVerification().catch(() => {});
    }, postReplaceCheckMs);

    return snap;
  }

  return {
    start() {
      if (stopped) return;
      pollIntervalId = setTick(() => {
        pollOnce().catch(() => {});
      }, pollIntervalMs);
      watchdogTimerId = setTimer(() => {
        runThreeSecondCheck().catch(() => {});
      }, watchdogDelayMs);
    },
    stop() {
      stopped = true;
      stopPollingOnly();
      if (watchdogTimerId !== null) {
        clearTimer(watchdogTimerId);
        watchdogTimerId = null;
      }
      if (postReplaceTimerId !== null) {
        clearTimer(postReplaceTimerId);
        postReplaceTimerId = null;
      }
    },
    pollOnce,
    runThreeSecondCheck,
    runPostReplaceVerification,
    getBandwidthState: () => bandwidthMonitor.getState(),
    getState: () => ({
      stopped,
      replaceAttempted,
      replaceSucceeded,
      recoveredAfterReplace,
      lastFramesSent,
      bandwidth: bandwidthMonitor.getState()
    })
  };
}

// Official Sign-Speak §5 call hangup (`DELETE callUrl` with ephemeral `s8k_cs_...`) so the
// 2-session account slot frees immediately on session end or bounded 1/1 auto-reopen.
async function hangupWebRtcCallOnServer(timeoutMs = 450) {
  const callUrl = state.webrtcCallUrl;
  const clientSecret = state.webrtcEphemeralSecret;
  state.webrtcCallUrl = null;
  state.webrtcEphemeralSecret = null;
  if (!callUrl || !clientSecret || typeof globalThis.fetch !== "function") {
    return false;
  }
  try {
    await Promise.race([
      fetch(callUrl, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${clientSecret}` }
      }),
      new Promise((resolve) => setTimeout(resolve, timeoutMs))
    ]);
    return true;
  } catch {
    return false;
  }
}

function clearPendingAutoRetryTimer() {
  if (state.webrtcRetryTimer !== null) {
    clearTimeout(state.webrtcRetryTimer);
    state.webrtcRetryTimer = null;
  }
}

function teardownWebRtcTransport(restoreSamplePreview = false) {
  if (state.webrtcWatchdog) {
    state.webrtcWatchdog.stop();
    state.webrtcWatchdog = null;
  }

  // Fire non-blocking DELETE on active Sign-Speak call URL before closing RTCPeerConnection
  hangupWebRtcCallOnServer().catch(() => {});

  const video = el("patient-video");
  if (video && state.webrtcEndedHandler) {
    video.removeEventListener("ended", state.webrtcEndedHandler);
    state.webrtcEndedHandler = null;
  }
  if (video) {
    try {
      video.playbackRate = 1.0;
    } catch {}
    if (!video.srcObject) {
      video.pause();
    }
  }

  if (state.webrtcDc) {
    try {
      state.webrtcDc.close();
    } catch {}
    state.webrtcDc = null;
  }
  if (state.webrtcPc) {
    try {
      state.webrtcPc.close();
    } catch {}
    state.webrtcPc = null;
  }
  state.webrtcSender = null;

  const streamsToStop = [
    ...(state.webrtcStream ? [state.webrtcStream] : []),
    ...(Array.isArray(state.webrtcExtraStreams) ? state.webrtcExtraStreams : [])
  ];
  streamsToStop.forEach((s) => {
    if (s && typeof s.getTracks === "function") {
      s.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {}
      });
    }
  });
  state.webrtcStream = null;
  state.webrtcExtraStreams = [];

  if (video && video.srcObject) {
    video.srcObject = null;
    if (restoreSamplePreview) {
      loadSampleVideoPreview(getSelectedSample());
    }
  } else if (restoreSamplePreview && video) {
    loadSampleVideoPreview(getSelectedSample());
  }

  state.webrtcController = null;
  if (el("stop-webcam-btn")) el("stop-webcam-btn").classList.add("hidden");
  if (el("start-webcam-btn")) el("start-webcam-btn").disabled = false;
  refreshLoopbackSelectorUI();
}

function forceCancelLiveSession(
  statusLabel = "Idle · Ready",
  restoreSample = true,
  { cancelAutoRetry = true } = {}
) {
  if (cancelAutoRetry) {
    clearPendingAutoRetryTimer();
    state.webrtcRunToken += 1;
  }
  if (state.webrtcController) {
    state.webrtcController.forceAbort(statusLabel);
  }
  teardownWebRtcTransport(restoreSample);
  updateWebRtcStageUI({
    step: 0,
    detail: "WebRTC idle — choose Live Webcam (Beta) or a Loopback Self-Test source above."
  });
  setRecognitionStatus(statusLabel, "idle");
}

function requestGracefulStopLiveSession() {
  clearPendingAutoRetryTimer();
  state.webrtcRunToken += 1;
  if (state.webrtcController) {
    state.webrtcController.requestStop(
      "Stopping — sent slr.stop, awaiting final slr.transcript.done (up to 20s)..."
    );
  } else {
    forceCancelLiveSession("Live Session Stopped", false);
  }
}

// Unified direct `video.captureStream(30)` setup for BOTH built-in CDC clips and browser-only `blob:` Local Unseen Files:
// 1. Verifies `<video>` is visible with non-zero layout dimensions (`inspectVideoElementVisibility`).
// 2. Calls `await video.play()` at 1.0x FIRST (matching v1.4!) so Chromium activates its WebMediaPlayer frame sink
//    and keeps the track un-muted BEFORE `video.captureStream(30)` (`contentHint = "detail"`) is invoked.
// 3. Crawls at `playbackRate = 0.25` during the ~1.2–2.5s token+SDP+admission handshake (`<= 0.6s` advance, covered by
//    `preroll_frames: 30`) and restores `playbackRate = 1.0` on `session.admitted` with ZERO `currentTime` seek and
//    ZERO post-admission `replaceTrack` double-IDR keyframe spike!
export async function prepareLoopbackMediaStream(
  video,
  sourceDescriptor,
  {
    logMediaNote = () => {},
    checkAssetFn = checkLocalAssetExists,
    fps = DEFAULT_REALTIME_FPS,
    preAdmissionRate = PRE_ADMISSION_PLAYBACK_RATE,
    rewindThresholdSec = ADMITTED_REWIND_THRESHOLD_SEC,
    localFile = state.loopbackLocalFile,
    localBlobUrl = state.loopbackLocalBlobUrl,
    setLocalBlobUrl = (u) => {
      state.loopbackLocalBlobUrl = u;
    },
    onLocalDurationResolved = (dur) => {
      state.loopbackLocalDurationSec = dur;
      refreshLoopbackSelectorUI();
    }
  } = {}
) {
  const safeFps = Number(fps) === 30 ? 30 : 15;
  const vis = inspectVideoElementVisibility(video, { autoUnhide: true });
  logMediaNote(
    "media.visibility",
    `visible=${vis.visible} layout=${vis.width}x${vis.height} display=${vis.display} visibility=${vis.visibility} (${vis.reason})`
  );
  if (!vis.visible) {
    throw new Error(
      `Patient <video> element is not visible for captureStream (${vis.reason}). Keep the Triage Workstation video stage visible.`
    );
  }

  let playbackUrl;
  if (sourceDescriptor.isLocalFile) {
    let resolvedBlobUrl = localBlobUrl;
    if (!resolvedBlobUrl && localFile && typeof URL !== "undefined" && URL.createObjectURL) {
      resolvedBlobUrl = URL.createObjectURL(localFile);
      setLocalBlobUrl(resolvedBlobUrl);
    }
    if (!resolvedBlobUrl) {
      throw new Error("No local video file selected for Loopback Self-Test.");
    }
    playbackUrl = resolvedBlobUrl;
  } else {
    const hasClip = await checkAssetFn(sourceDescriptor.clipPath, "video/");
    if (!hasClip) {
      throw new Error(
        `Missing ${sourceDescriptor.clipPath}. Place the trimmed public-domain CDC MP4 in /public/clips/ first.`
      );
    }
    const baseOrigin =
      typeof window !== "undefined" && window.location?.origin
        ? window.location.origin
        : "https://signintake-md.vercel.app";
    playbackUrl = new URL(sourceDescriptor.clipPath, baseOrigin).href;
  }

  video.pause();
  video.srcObject = null;
  video.controls = true;
  video.muted = true;
  video.loop = false;
  video.playsInline = true;
  video.preload = "auto";
  video.playbackRate = 1.0;
  video.src = playbackUrl;
  if (typeof video.load === "function") {
    video.load();
  }

  await new Promise((resolve, reject) => {
    const isReady = () =>
      video.readyState >= 2 &&
      Number.isFinite(video.duration) &&
      video.duration > 0 &&
      (!("videoWidth" in video) || Number(video.videoWidth) > 0);

    if (isReady()) {
      resolve();
      return;
    }
    const onLoadedData = () => {
      if (isReady()) {
        cleanup();
        resolve();
      }
    };
    const onErr = () => {
      cleanup();
      reject(new Error("Failed decoding first frame of selected video clip."));
    };
    const cleanup = () => {
      video.removeEventListener("loadeddata", onLoadedData);
      video.removeEventListener("canplay", onLoadedData);
      video.removeEventListener("error", onErr);
    };
    video.addEventListener("loadeddata", onLoadedData);
    video.addEventListener("canplay", onLoadedData);
    video.addEventListener("error", onErr, { once: true });
  });

  const actualDuration = Number(video.duration);
  const recheck = resolveLoopbackSourceDescriptor({
    sourceKey: sourceDescriptor.key,
    localFile,
    detectedDurationSec: actualDuration
  });
  if (!recheck.ok) {
    throw new Error(recheck.error);
  }
  if (sourceDescriptor.isLocalFile) {
    onLocalDurationResolved(actualDuration);
  }

  const rawW = Number(video.videoWidth) || 0;
  const rawH = Number(video.videoHeight) || 0;
  if (rawW > 640) {
    logMediaNote(
      "media.resolution_notice",
      `source is ${rawW}x${rawH} (>640px; streaming direct video.captureStream(30) with maintain-resolution — ≤640px file recommended if uplink is slow)`
    );
  }

  // CRITICAL (exact v1.4 proven timing):
  // 1. Call `await video.play()` at 1.0x FIRST and wait briefly for the first rendered frame so
  //    `video.paused === false` and Chromium's WebMediaPlayer compositor sink is actively producing frames.
  // 2. ONLY THEN call `video.captureStream(30)` (`contentHint = "detail"`) — NEVER capture on a paused `<video>`!
  await video.play();
  await new Promise((resolve) => {
    if (Number(video.currentTime) > 0) {
      resolve();
      return;
    }
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      video.removeEventListener("timeupdate", finish);
      resolve();
    };
    video.addEventListener("timeupdate", finish, { once: true });
    if (typeof video.requestVideoFrameCallback === "function") {
      try {
        video.requestVideoFrameCallback(() => finish());
      } catch {}
    }
    setTimeout(finish, 60);
  });

  if (video.paused) {
    throw new Error("video.play() resolved but element remained paused; click Run Loopback Self-Test directly.");
  }

  const { stream, videoTrack } = captureVideoElementStream(video, safeFps, {
    contentHint: DEFAULT_VIDEO_CONTENT_HINT
  });

  // Slow-crawl at `0.25x` while token + SDP + waiting room complete so track stays alive without drifting far.
  if (typeof preAdmissionRate === "number" && preAdmissionRate > 0 && preAdmissionRate < 1.0) {
    try {
      video.playbackRate = preAdmissionRate;
    } catch {}
  }

  const dimLabel = rawW && rawH ? `${rawW}x${rawH}, ` : "";
  logMediaNote(
    "media.captured_after_play",
    `v1.4.9 play() -> captureStream(${safeFps}) (${dimLabel}${actualDuration.toFixed(
      1
    )}s, rs=${video.readyState}, paused=${Boolean(video.paused)}, preRate=${Number(
      video.playbackRate || 1
    ).toFixed(2)}x, t=${(Number(video.currentTime) || 0).toFixed(2)}s, track=${
      videoTrack.id || "video-0"
    }:${videoTrack.readyState || "live"} muted=${Boolean(videoTrack.muted)} hint=${
      videoTrack.contentHint || "none"
    })`
  );

  async function recaptureWhileActivelyPlaying() {
    try {
      video.playbackRate = 1.0;
    } catch {}
    if (video.paused && !video.ended) {
      await video.play();
    }
    await new Promise((r) => setTimeout(r, 45));
    if (video.paused) {
      throw new Error(`Cannot recapture captureStream(${safeFps}): <video> is still paused.`);
    }
    return captureVideoElementStream(video, safeFps, { contentHint: DEFAULT_VIDEO_CONTENT_HINT });
  }

  return {
    stream,
    videoTrack,
    durationSec: actualDuration,
    sourceWidth: rawW || TARGET_MIN_SIGNING_WIDTH,
    sourceHeight: rawH || 360,
    fps: safeFps,
    // On `session.admitted`:
    // - Restore `video.playbackRate = 1.0`.
    // - If handshake/waiting room drifted past `rewindThresholdSec` (0.35s default — e.g. t=1.83s),
    //   perform an IN-PLACE playing seek `video.currentTime = 0` (ZERO pause, ZERO replaceTrack!)
    //   and await `seeked` (max 160ms) so `slr.start` aligns cleanly to `0.00s @ 1.0x` with zero slow-mo preroll!
    startPlaybackOnAdmitted: async (senderToRebind = null, onReboundStream = () => {}) => {
      try {
        video.playbackRate = 1.0;
      } catch {}
      const driftedSec = Number(video.currentTime) || 0;
      if (driftedSec > rewindThresholdSec) {
        video.currentTime = 0;
        await new Promise((resolve) => {
          let settled = false;
          const finish = () => {
            if (settled) return;
            settled = true;
            if (typeof video.removeEventListener === "function") {
              video.removeEventListener("seeked", finish);
            }
            resolve();
          };
          if (typeof video.addEventListener === "function") {
            video.addEventListener("seeked", finish, { once: true });
          }
          setTimeout(finish, 160);
        });
        if (video.paused && !video.ended) {
          try {
            await video.play();
          } catch (err) {
            logMediaNote("media.play_error", err?.message || "video.play() rejected after seek");
          }
        }
        // Only fall back to replaceTrack if the existing track actually died during waiting room
        if (
          senderToRebind &&
          senderToRebind.track?.readyState === "ended" &&
          typeof senderToRebind.replaceTrack === "function"
        ) {
          const fresh = await recaptureWhileActivelyPlaying();
          if (fresh.stream) onReboundStream(fresh.stream);
          await senderToRebind.replaceTrack(fresh.videoTrack);
          logMediaNote(
            "media.admitted_rewound_rebound",
            `Ended waiting-room track -> aligned 0.00s & rebound (${fresh.videoTrack.id})`
          );
          return;
        }
        logMediaNote(
          "media.admitted_aligned_zero",
          `Aligned start from t=${driftedSec.toFixed(2)}s -> t=${(
            Number(video.currentTime) || 0
          ).toFixed(2)}s @ 1.00x (in-place playing seek, zero pause, zero replaceTrack)`
        );
        return;
      }
      if (video.paused && !video.ended) {
        try {
          await video.play();
        } catch (err) {
          logMediaNote("media.play_error", err?.message || "video.play() rejected");
        }
      }
    },
    recaptureFreshVideoTrack: recaptureWhileActivelyPlaying
  };
}

async function startRealtimeWebRtcSession(
  mode = "camera",
  { autoRetryAttempt = 0, preserveDiagLog = false } = {}
) {
  const isAutoRetry = autoRetryAttempt > 0;
  forceCancelLiveSession(
    isAutoRetry ? `Auto-reopening stabilized 640×360 session (${autoRetryAttempt}/${MAX_BANDWIDTH_AUTO_RETRIES})...` : "Preparing WebRTC...",
    false,
    { cancelAutoRetry: !isAutoRetry }
  );

  const activeRunToken = ++state.webrtcRunToken;
  const isLoopback = mode === "loopback";
  const targetFps = resolveRealtimeTargetFps(el("webrtc-fps-select")?.value);
  const stableProfileOn = isStableVideoProfileEnabled();
  const encodingProfileName = isAutoRetry ? "retry_conservative" : "primary";
  const activeProfile = VIDEO_ENCODING_PROFILES[encodingProfileName];
  let loopbackDesc = null;

  if (isLoopback) {
    const sourceKey = el("loopback-source-select")?.value || "sample-1";
    loopbackDesc = resolveLoopbackSourceDescriptor({
      sourceKey,
      localFile: state.loopbackLocalFile,
      detectedDurationSec:
        sourceKey === "local-file" ? state.loopbackLocalDurationSec : null
    });
    if (!loopbackDesc.ok) {
      const alertBox = el("clinical-alert-box");
      alertBox.textContent = `Loopback Guardrail: ${loopbackDesc.error}`;
      alertBox.classList.remove("hidden");
      refreshLoopbackSelectorUI();
      return;
    }
  }

  if (!state.serverConfigured) {
    const alertBox = el("clinical-alert-box");
    alertBox.textContent =
      "WebRTC streaming requires SIGN_SPEAK_API_KEY on the server to mint a 60-second s8k_cs_... session token.";
    alertBox.classList.remove("hidden");
    return;
  }

  const controllerMode = !isLoopback
    ? "camera"
    : loopbackDesc.isLocalFile
    ? "loopback_local"
    : "loopback";
  const disclaimerText = isLoopback ? loopbackDesc.disclaimerLabel : "";

  if (!preserveDiagLog) {
    clearUiDiagLog();
    setWebRtcBandwidthBanner("", "hidden");
  } else {
    appendUiDiagLine(
      `[retry] SYS · session.auto_reopen_separator · === AUTO-RECOVERY REOPEN (${autoRetryAttempt}/${MAX_BANDWIDTH_AUTO_RETRIES} MAX) · profile=${encodingProfileName} (${Math.round(
        activeProfile.maxBitrate / 1000
      )}kbps, ${activeProfile.degradationPreference}) ===`
    );
  }

  appendUiDiagLine(
    `[+0.00s] SYS · session.init · v1.4.9 mode=${controllerMode} attempt=${
      autoRetryAttempt + 1
    } fps=${targetFps} stable=${stableProfileOn ? "on" : "off(?rtcStable=0)"} profile=${encodingProfileName}(maxBr=${Math.round(
      activeProfile.maxBitrate / 1000
    )}kbps,degPref=${activeProfile.degradationPreference}) sdp=audio_first_video_sendonly${
      isLoopback ? ` (${disclaimerText})` : " (Live Webcam Beta)"
    }`
  );

  el("start-webcam-btn").disabled = true;
  el("start-loopback-btn").disabled = true;
  el("stop-webcam-btn").classList.remove("hidden");
  el("clinical-alert-box").classList.add("hidden");

  const video = el("patient-video");
  const noticeBanner = el("loopback-notice-banner");
  if (isLoopback) {
    noticeBanner.textContent = disclaimerText;
    noticeBanner.classList.remove("hidden");
  } else {
    noticeBanner.classList.add("hidden");
  }

  el("video-stage-label").textContent = isLoopback
    ? disclaimerText
    : "Live Webcam Feed (Beta · Real Camera)";

  if (isLoopback) {
    if (loopbackDesc.isLocalFile) {
      el("sample-attribution-line").innerHTML =
        `<strong>WebRTC Source:</strong> ${escapeHtml(disclaimerText)} · Browser-only <code>blob:</code> play-then-<code>captureStream(30)</code> of <code>${escapeHtml(
          loopbackDesc.fileName
        )}</code> (never uploaded to server storage).`;
    } else {
      el("sample-attribution-line").innerHTML =
        `<strong>WebRTC Source:</strong> ${escapeHtml(disclaimerText)} · Play-then-<code>captureStream(30)</code> of same-origin <code>${escapeHtml(
          loopbackDesc.clipPath
        )}</code> (U.S. CDC 17 U.S.C. § 105).`;
    }
  }

  updateWebRtcStageUI({
    step: 1,
    detail: isLoopback
      ? `Priming ${isAutoRetry ? "stabilized 750 kbps retry" : "900 kbps maintain-resolution"} stream (${disclaimerText})...`
      : "Requesting webcam (640×480 @ 30 fps) & minting 60s ephemeral token...",
    variant: "working"
  });
  setRecognitionStatus(
    isAutoRetry
      ? `Auto-Recovery (${autoRetryAttempt}/${MAX_BANDWIDTH_AUTO_RETRIES})...`
      : isLoopback
      ? "Priming Play-Then-Capture..."
      : "Starting Live Webcam (Beta)...",
    "working"
  );

  try {
    let mediaStream;
    let primaryVideoTrack = null;
    let streamDurationSec = 60;
    let sourceVideoWidth = TARGET_MIN_SIGNING_WIDTH;
    let startLoopbackPlayback = async () => {};
    let recaptureFreshTrackFn = null;

    if (isLoopback) {
      const prep = await prepareLoopbackMediaStream(video, loopbackDesc, {
        fps: targetFps,
        logMediaNote: (tag, summary) => {
          appendUiDiagLine(`[+0.05s] SYS · ${tag} · ${summary}`);
        }
      });
      mediaStream = prep.stream;
      primaryVideoTrack = prep.videoTrack;
      streamDurationSec = prep.durationSec || loopbackDesc.durationSec || 28;
      sourceVideoWidth = prep.sourceWidth || TARGET_MIN_SIGNING_WIDTH;
      startLoopbackPlayback = prep.startPlaybackOnAdmitted;
      recaptureFreshTrackFn = prep.recaptureFreshVideoTrack;
    } else {
      const vis = inspectVideoElementVisibility(video, { autoUnhide: true });
      appendUiDiagLine(
        `[+0.05s] SYS · media.visibility · visible=${vis.visible} layout=${vis.width}x${vis.height} (${vis.reason})`
      );
      mediaStream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: targetFps } }
      });
      primaryVideoTrack = mediaStream.getVideoTracks()[0] || null;
      if (primaryVideoTrack) {
        try {
          primaryVideoTrack.contentHint = DEFAULT_VIDEO_CONTENT_HINT;
        } catch {}
      }
      video.srcObject = mediaStream;
      video.muted = true;
      await video.play();
      sourceVideoWidth = Number(video.videoWidth) || 640;
      recaptureFreshTrackFn = async () => {
        const liveTrack = mediaStream.getVideoTracks()[0];
        if (!liveTrack) throw new Error("No active webcam video track to clone.");
        const cloned = typeof liveTrack.clone === "function" ? liveTrack.clone() : liveTrack;
        try {
          cloned.contentHint = DEFAULT_VIDEO_CONTENT_HINT;
        } catch {}
        return { stream: null, videoTrack: cloned };
      };
      appendUiDiagLine(`[+0.10s] SYS · media.webcam_ready · getUserMedia 640x480@${targetFps}fps contentHint=detail active`);
    }
    state.webrtcStream = mediaStream;

    const requestedModel = el("iris-model-select")?.value || DEFAULT_REALTIME_MODEL;
    const continuousChecked = el("webrtc-continuous-checkbox")
      ? Boolean(el("webrtc-continuous-checkbox").checked)
      : DEFAULT_LOOPBACK_CONTINUOUS;
    const tokenReqPayload = buildRealtimeTokenRequestPayload({
      requestedModel,
      fps: targetFps,
      continuous: continuousChecked
    });
    const est = estimateRealtimeWebRtcCost(streamDurationSec, tokenReqPayload.model);
    const rtModel = tokenReqPayload.model;
    setRecognitionStatus(
      `Minting 60s token (${rtModel}${tokenReqPayload.continuous ? " · continuous" : ""})...`,
      "working"
    );

    const tokenRes = await fetch("/api/realtime-token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(tokenReqPayload)
    });
    const tokenData = await tokenRes.json();
    if (!tokenRes.ok || !tokenData.ok || !tokenData.clientSecret?.value) {
      throw new Error(tokenData.error || "Could not mint ephemeral WebRTC client secret.");
    }
    if (activeRunToken !== state.webrtcRunToken) return;

    const ephemeralSecret = tokenData.clientSecret.value;
    const confirmedContinuous = Boolean(
      tokenData.session?.slr?.continuous ?? tokenReqPayload.continuous
    );
    appendUiDiagLine(
      `[+0.25s] SYS · token.minted · model=${rtModel} continuous=${confirmedContinuous} interim=iris.5.glimpse@3Hz (${tokenData.latencyMs}ms, secret redacted)`
    );

    updateTelemetry({
      endpoint: "POST /v1/realtime/client_secrets -> POST /v1/realtime/calls",
      latencyMs: tokenData.latencyMs,
      jobId: "ephemeral 60s WebRTC session (token hidden)",
      modeFlag: isLoopback
        ? `${disclaimerText} (${rtModel} · est ~$${est.usdFormatted})`
        : `WebRTC Live Camera Beta (${rtModel})`
    });

    const pc = new RTCPeerConnection({
      iceServers:
        Array.isArray(tokenData.iceServers) && tokenData.iceServers.length > 0
          ? tokenData.iceServers
          : [{ urls: "stun:stun.cloudflare.com:3478" }]
    });
    state.webrtcPc = pc;

    // Follow official Sign-Speak §2 ordering verbatim:
    // 1. DataChannel `sign-speak-events`
    // 2. `pc.addTransceiver("audio")` FIRST (m-line #0 = audio)
    // 3. `pc.addTrack(videoTrack, mediaStream)` SECOND (m-line #1 = video, direction = "sendonly")
    const dc = pc.createDataChannel("sign-speak-events");
    state.webrtcDc = dc;

    const { sender: videoSender, videoTransceiver } = await configurePeerMediaTransceivers(
      pc,
      mediaStream,
      (tag, summary) => {
        appendUiDiagLine(`[+0.28s] SYS · ${tag} · ${summary}`);
      },
      {
        videoDirection: "sendonly",
        encodingProfile: encodingProfileName,
        maxFramerate: targetFps,
        degradationPreference: stableProfileOn ? DEFAULT_DEGRADATION_PREFERENCE : "balanced"
      }
    );
    state.webrtcSender = videoSender;

    let hasServerReflexiveOrRelay = false;
    pc.oniceconnectionstatechange = () => {
      appendUiDiagLine(`[ice] SYS · ice.state · iceConnectionState=${pc.iceConnectionState}`);
    };

    let reopeningInFlight = false;
    const triggerBoundedAutoReopen = async ({ retryAttempt, maxAutoRetries, metricTag }) => {
      if (reopeningInFlight || activeRunToken !== state.webrtcRunToken) return;
      reopeningInFlight = true;
      appendUiDiagLine(
        `[auto-retry] SYS · session.reopen_scheduled · Closing degraded session (${metricTag}) via DELETE & relaunching (${retryAttempt}/${maxAutoRetries}) in 350ms...`
      );
      await hangupWebRtcCallOnServer(450);
      if (state.webrtcController) {
        state.webrtcController.forceAbort(
          `Auto-reopening (${retryAttempt}/${maxAutoRetries}) at 750 kbps maintain-resolution...`
        );
      }
      teardownWebRtcTransport(false);
      state.webrtcRetryTimer = setTimeout(() => {
        state.webrtcRetryTimer = null;
        if (activeRunToken !== state.webrtcRunToken) return;
        startRealtimeWebRtcSession(mode, {
          autoRetryAttempt: retryAttempt,
          preserveDiagLog: true
        }).catch(() => {});
      }, 350);
    };

    const controller = createRealtimeProtocolController({
      sourceMode: controllerMode,
      disclaimerLabel: disclaimerText,
      prerollFrames: isLoopback ? 0 : targetFps,
      deferStartUntilAdmittedReady: isLoopback,
      sendJson: (obj) => {
        if (dc.readyState === "open") {
          dc.send(JSON.stringify(obj));
        }
      },
      closeTransport: () => {
        teardownWebRtcTransport(!isLoopback);
      },
      onStageChange: ({ step, detail, variant }) => {
        updateWebRtcStageUI({ step, detail, variant });
        setRecognitionStatus(detail, variant === "error" ? "error" : variant);
      },
      onAdmitted: async () => {
        if (isLoopback) {
          state.webrtcEndedHandler = () => {
            if (state.webrtcController) {
              state.webrtcController.scheduleTailDrainStop(
                DEFAULT_TAIL_DRAIN_MS,
                `Loopback clip + 1.2s tail drain finished (${Math.round(
                  streamDurationSec
                )}s) — awaiting final slr.transcript.done (up to 20s)...`
              );
            }
          };
          video.addEventListener("ended", state.webrtcEndedHandler, { once: true });
          await startLoopbackPlayback(videoSender, (s) => state.webrtcExtraStreams.push(s));
        }

        const admitDiag = collectMediaPipelineDiagnostics({
          video,
          track: videoSender?.track || primaryVideoTrack,
          sender: videoSender,
          pc
        });
        appendUiDiagLine(`[admitted] SYS · admitted.pipeline · ${admitDiag.summary}`);

        const trackState = videoSender?.track?.readyState || "missing";
        if (
          (trackState === "ended" || trackState === "missing") &&
          typeof recaptureFreshTrackFn === "function"
        ) {
          recaptureFreshTrackFn()
            .then((fresh) => {
              if (fresh?.stream) state.webrtcExtraStreams.push(fresh.stream);
              if (fresh?.videoTrack) return videoSender.replaceTrack(fresh.videoTrack);
            })
            .then(() =>
              applyVideoSenderEncodingPolicy(videoSender, videoSender?.track, {
                profile: encodingProfileName,
                maxFramerate: targetFps,
                degradationPreference: stableProfileOn ? DEFAULT_DEGRADATION_PREFERENCE : "balanced"
              })
            )
            .then(() => {
              appendUiDiagLine(
                "[admitted] SYS · admitted.track_rebound · replaced ended waiting-room track via replaceTrack() & re-locked maintain-resolution"
              );
            })
            .catch(() => {});
        }

        const watchdog = createOutboundFramesWatchdog({
          pc,
          sender: videoSender,
          video,
          track: primaryVideoTrack,
          sourceVideoWidth,
          targetFps,
          allowAutoReopen: isLoopback,
          autoRetryCount: autoRetryAttempt,
          maxAutoRetries: MAX_BANDWIDTH_AUTO_RETRIES,
          getClipProgressRatio: () =>
            isLoopback && streamDurationSec > 0
              ? Math.min(1, Number(video.currentTime || 0) / streamDurationSec)
              : 0,
          onBandwidthAutoReopen: triggerBoundedAutoReopen,
          onBandwidthWarning: ({ level, message }) => {
            setWebRtcBandwidthBanner(message, level === "latched" ? "latched" : "warn");
            if (el("webrtc-detail-text")) {
              el("webrtc-detail-text").textContent = message;
            }
          },
          onBandwidthRecovered: ({ message }) => {
            setWebRtcBandwidthBanner(message, "recovered");
          },
          isActive: () =>
            Boolean(
              !reopeningInFlight &&
                state.webrtcController &&
                state.webrtcPc === pc &&
                state.webrtcController.getPhase() === "active_signing" &&
                !(isLoopback && video && video.ended)
            ),
          recaptureTrack: recaptureFreshTrackFn,
          onExtraStream: (extraStream) => {
            state.webrtcExtraStreams.push(extraStream);
          },
          onLog: (tag, summary) => {
            if (state.webrtcController) {
              state.webrtcController.logSystemNote(tag, summary);
            } else {
              appendUiDiagLine(`[rtp] SYS · ${tag} · ${summary}`);
            }
          },
          onZeroFramesWarning: (warnMsg) => {
            if (el("webrtc-detail-text")) {
              el("webrtc-detail-text").textContent = warnMsg;
            }
            const alertBox = el("clinical-alert-box");
            if (alertBox) {
              alertBox.textContent = warnMsg;
              alertBox.classList.remove("hidden");
            }
          },
          onRecovered: (recMsg) => {
            if (el("webrtc-detail-text")) {
              el("webrtc-detail-text").textContent = recMsg;
            }
            const alertBox = el("clinical-alert-box");
            if (alertBox && alertBox.textContent.startsWith("WebRTC Diagnostic:")) {
              alertBox.classList.add("hidden");
            }
          }
        });
        state.webrtcWatchdog = watchdog;
        watchdog.start();
      },
      onStopCapture: () => {
        if (state.webrtcWatchdog) {
          state.webrtcWatchdog.stop();
        }
        readOutboundVideoStats(pc)
          .then((snap) => {
            if (state.webrtcController) {
              state.webrtcController.logSystemNote(
                "rtp.final_snapshot",
                `videoFramesSent=${snap.framesSent} videoBytesSent=${snap.bytesSent} · ${snap.perReportSummary}`
              );
            }
          })
          .catch(() => {});
        if (isLoopback && video) {
          try {
            video.playbackRate = 1.0;
          } catch {}
          video.pause();
        }
      },
      onTranscriptUpdate: ({ text, segments, isFinal, provenance, disclaimerLabel }) => {
        if (reopeningInFlight) return;
        const tag = isLoopback ? `[${disclaimerLabel}] ` : "";
        el("persistent-caption-text").textContent = text
          ? `${tag}${text}`
          : "Signing activity detected — decoding...";
        if (isFinal || text || segments.length > 0) {
          renderTriageOutput(text, segments, provenance, isFinal);
        }
        if (isFinal && isAutoRetry) {
          const banner = el("webrtc-bandwidth-banner");
          if (banner && !banner.classList.contains("bw-latched")) {
            setWebRtcBandwidthBanner(
              `Auto-Recovery (1/${MAX_BANDWIDTH_AUTO_RETRIES}) Completed: Stabilized 640×360 @ 750 kbps maintain-resolution stream finished cleanly.`,
              "recovered"
            );
          }
        }
      },
      onDiagnosticLog: (entry) => {
        appendUiDiagLine(entry.line);
      },
      onError: ({ code, message }) => {
        const alertBox = el("clinical-alert-box");
        alertBox.textContent = `WebRTC session error (${code}): ${message}`;
        alertBox.classList.remove("hidden");
      }
    });
    state.webrtcController = controller;

    dc.onopen = () => controller.onDataChannelOpen();
    dc.onmessage = (evt) => controller.onDataChannelMessage(evt.data);
    dc.onerror = () => {
      controller.logSystemNote("datachannel.error", "RTCDataChannel transport error event");
      const alertBox = el("clinical-alert-box");
      alertBox.textContent = "WebRTC DataChannel transport error.";
      alertBox.classList.remove("hidden");
    };

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);

    const offerInfo = summarizeSdpMediaSections(pc.localDescription?.sdp || offer?.sdp || "");
    controller.logSystemNote(
      "sdp.offer_m_lines",
      `audioFirst=${offerInfo.hasAudioFirstVideoSecond} · ${offerInfo.summary}`
    );

    await new Promise((resolve) => {
      if (pc.iceGatheringState === "complete") {
        resolve();
        return;
      }
      let settled = false;
      let quietTimer = null;
      const done = () => {
        if (settled) return;
        settled = true;
        clearTimeout(hardCap);
        if (quietTimer !== null) clearTimeout(quietTimer);
        resolve();
      };
      const hardCap = setTimeout(done, 2500);
      pc.onicecandidate = (evt) => {
        if (!evt || !evt.candidate) {
          done();
          return;
        }
        const candStr = String(evt.candidate.candidate || "");
        if (/\btyp\s+(?:srflx|relay)\b/i.test(candStr)) {
          hasServerReflexiveOrRelay = true;
        }
        if (hasServerReflexiveOrRelay) {
          if (quietTimer !== null) clearTimeout(quietTimer);
          quietTimer = setTimeout(done, 450);
        }
      };
      pc.onicegatheringstatechange = () => {
        if (pc.iceGatheringState === "complete") {
          done();
        }
      };
    });
    if (activeRunToken !== state.webrtcRunToken) return;

    const callsUrl = tokenData.callsUrl || "https://api.sign-speak.com/v1/realtime/calls";
    const sdpStarted = Date.now();
    const sdpRes = await fetch(callsUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${ephemeralSecret}`,
        "Content-Type": "application/sdp"
      },
      body: pc.localDescription.sdp
    });

    if (!sdpRes.ok) {
      const errTxt = redactSecretsInDiagText(await sdpRes.text());
      throw new Error(`POST /v1/realtime/calls failed (${sdpRes.status}): ${errTxt.slice(0, 180)}`);
    }

    const locHeader =
      typeof sdpRes.headers?.get === "function"
        ? sdpRes.headers.get("Location") || sdpRes.headers.get("location")
        : null;
    if (locHeader) {
      try {
        state.webrtcCallUrl = new URL(locHeader, callsUrl).href;
        state.webrtcEphemeralSecret = ephemeralSecret;
      } catch {}
    }

    const answerSdp = await sdpRes.text();
    const answerInfo = summarizeSdpMediaSections(answerSdp);
    let appliedHintedAnswer = false;
    if (stableProfileOn) {
      const hinted = applyVideoBitrateHintsToSdp(answerSdp, SDP_BITRATE_HINTS_900K);
      if (hinted.bandwidthLines.length > 0) {
        controller.logSystemNote(
          "sdp.answer_bandwidth_cap",
          `server video section declares ${hinted.bandwidthLines.join(" ")} (kept as-is)`
        );
      }
      if (hinted.modified) {
        try {
          await pc.setRemoteDescription({ type: "answer", sdp: hinted.sdp });
          appliedHintedAnswer = true;
          controller.logSystemNote(
            "sdp.bitrate_hints",
            `x-google min/start/max=${SDP_BITRATE_HINTS_900K.minKbps}/${SDP_BITRATE_HINTS_900K.startKbps}/${SDP_BITRATE_HINTS_900K.maxKbps}kbps on PT ${hinted.payloadTypes.join(",")}`
          );
        } catch (err) {
          controller.logSystemNote(
            "sdp.bitrate_hints_rejected",
            `${err?.message || "setRemoteDescription rejected hinted answer"} -> fallback to raw answer`
          );
        }
      }
    }
    if (!appliedHintedAnswer) {
      await pc.setRemoteDescription({ type: "answer", sdp: answerSdp });
    }

    // Re-apply & verify sender encoding policy AFTER setRemoteDescription in case browser populated encodings during SDP negotiation
    await applyVideoSenderEncodingPolicy(videoSender, primaryVideoTrack, {
      profile: encodingProfileName,
      maxFramerate: targetFps,
      degradationPreference: stableProfileOn ? DEFAULT_DEGRADATION_PREFERENCE : "balanced",
      logNote: (t, s) => controller.logSystemNote(t, s),
      tag: "sender.post_answer_verified"
    });

    const negotiatedVideoDir =
      videoTransceiver?.currentDirection || answerInfo.videoSection?.direction || "unknown";
    controller.logSystemNote(
      "sdp.answer_m_lines",
      `HTTP ${sdpRes.status} (${Date.now() - sdpStarted}ms) videoNegotiated=${negotiatedVideoDir} callDeleteReady=${Boolean(
        state.webrtcCallUrl
      )} · ${answerInfo.summary}`
    );

    if (
      answerInfo.videoSection &&
      (answerInfo.videoSection.port === 0 || answerInfo.videoSection.direction === "inactive")
    ) {
      controller.logSystemNote(
        "sdp.video_rejected_warning",
        `Server answered m=video with port=${answerInfo.videoSection.port} dir=${answerInfo.videoSection.direction}`
      );
    }

    updateTelemetry({
      endpoint: "POST /v1/realtime/calls (WebRTC Connected · Awaiting Admission)",
      latencyMs: Date.now() - sdpStarted,
      modeFlag: isLoopback
        ? `${disclaimerText} (~$${est.usdFormatted}${isAutoRetry ? " · Retry 1/1" : ""})`
        : `WebRTC Live Camera Beta (${rtModel})`
    });
  } catch (err) {
    const safeMsg = redactSecretsInDiagText(err.message);
    appendUiDiagLine(`[error] SYS · session.failed · ${safeMsg}`);
    teardownWebRtcTransport(!isLoopback);
    updateWebRtcStageUI({
      step: 1,
      detail: `WebRTC failed: ${safeMsg}`,
      variant: "error"
    });
    setRecognitionStatus("WebRTC Blocked / Failed", "error");
    const alertBox = el("clinical-alert-box");
    alertBox.textContent = `WebRTC error: ${safeMsg}`;
    alertBox.classList.remove("hidden");
  }
}

// 10. Nurse Audio Readout (/api/speech)
async function handleSpeakTranscript() {
  if (!state.currentTranscript) return;
  const btn = el("speak-transcript-btn");
  btn.disabled = true;
  btn.textContent = "Synthesizing Speech...";

  try {
    if (state.serverConfigured) {
      const res = await fetch("/api/speech", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ input: state.currentTranscript })
      });
      const data = await res.json();
      if (res.ok && data.ok && data.audioBase64) {
        const audio = el("nurse-tts-audio");
        audio.src = `data:${data.mimeType || "audio/mpeg"};base64,${data.audioBase64}`;
        audio.classList.remove("hidden");
        await audio.play();
        updateTelemetry({
          endpoint: data.endpoint,
          latencyMs: data.latencyMs,
          modeFlag:
            data.mode === "live_cached" ? "Sign-Speak MP3 (Cached)" : "Sign-Speak MP3 TTS"
        });
        return;
      }
    }

    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(state.currentTranscript);
      utter.lang = "en-US";
      utter.rate = 0.98;
      window.speechSynthesis.speak(utter);
      updateTelemetry({
        endpoint: "Browser Web Speech Fallback",
        latencyMs: 0,
        modeFlag: "Local Speech Synthesis"
      });
    }
  } finally {
    btn.disabled = false;
    btn.textContent = "2. Read Aloud to Nurse (TTS)";
  }
}

// 11. Nurse Follow-Up -> Instant Pre-Rendered SLG Preset OR Live POST /v1/sign/generations
async function submitNurseAvatarPrompt(
  promptText,
  { presetPrompt = null, forceLive = false } = {}
) {
  const cleanText = (promptText || "").trim();
  if (!cleanText) return;
  state.lastAvatarPromptText = cleanText;

  const avatarId = el("avatar-signer-select").value;
  const avatarTag = el("avatar-mode-tag");
  const rerenderBtn = el("rerender-live-avatar-btn");
  const avatarVideo = el("avatar-video");
  const avatarPlaceholder = el("avatar-placeholder");
  const captionEl = el("avatar-prompt-caption");
  const sendBtn = el("send-avatar-btn");

  captionEl.textContent = `Nurse Follow-Up: "${cleanText}"`;

  const matchedPreset =
    presetPrompt ||
    NURSE_QUICK_PROMPTS.find((p) => p.text.toLowerCase() === cleanText.toLowerCase()) ||
    null;

  if (
    !forceLive &&
    matchedPreset?.prerenderedPath &&
    avatarId === "default-female" &&
    (await checkLocalAssetExists(matchedPreset.prerenderedPath, "video/"))
  ) {
    avatarVideo.src = matchedPreset.prerenderedPath;
    avatarVideo.classList.remove("hidden");
    avatarPlaceholder.classList.remove("hidden");
    avatarVideo.play().catch(() => {});
    avatarTag.textContent = "PRE-RENDERED VIA SIGN-SPEAK SLG (Instant Clinical Preset)";
    avatarTag.className = "data-badge badge-live";
    rerenderBtn.classList.toggle("hidden", !state.serverConfigured);
    updateTelemetry({
      endpoint: `Static SLG Preset (${matchedPreset.prerenderedPath} · $0 quota)`,
      latencyMs: 2,
      jobId: `preset_${matchedPreset.id}`,
      modeFlag: "Pre-rendered Sign-Speak SLG MP4"
    });
    return;
  }

  rerenderBtn.classList.add("hidden");

  if (!state.serverConfigured) {
    avatarVideo.classList.add("hidden");
    avatarPlaceholder.classList.remove("hidden");
    avatarTag.textContent = "DEMO MODE · Large-Print Visual Card";
    avatarTag.className = "data-badge badge-demo";
    captionEl.textContent = `[DEMO VISUAL PROMPT]: "${cleanText}"`;
    return;
  }

  sendBtn.disabled = true;
  const startedAt = Date.now();
  avatarTag.textContent = `Rendering Live via Sign-Speak SLG (${avatarId}, ~8–13s)...`;
  avatarTag.className = "data-badge badge-neutral";

  try {
    const res = await fetch("/api/avatar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: cleanText, avatar: avatarId, forceLive })
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }

    const genId = data.job?.id;
    const cacheKey = data.cacheKey || "";
    updateTelemetry({
      endpoint: data.endpoint,
      latencyMs: data.latencyMs,
      jobId: genId,
      modeFlag: data.mode === "live_cached" ? "Avatar Reused ($0)" : `Live SLG (${avatarId})`
    });

    let completed = data.job?.status === "completed" ? data.job : null;
    for (let i = 1; !completed && i <= 45; i += 1) {
      await new Promise((r) => setTimeout(r, 1400));
      const elapsed = Math.round((Date.now() - startedAt) / 1000);
      avatarTag.textContent = `Rendering Live ${avatarId} (${elapsed}s)...`;
      const q = new URLSearchParams({ id: genId });
      if (cacheKey) q.set("cacheKey", cacheKey);
      const pollRes = await fetch(`/api/avatar?${q.toString()}`);
      const pollData = await pollRes.json();
      if (!pollRes.ok || !pollData.ok) {
        throw new Error(pollData.error || "Failed polling avatar generation.");
      }
      if (pollData.job?.status === "completed") {
        completed = pollData.job;
      } else if (pollData.job?.status === "failed" || pollData.job?.status === "canceled") {
        throw new Error(pollData.job?.error?.message || `Avatar job ${pollData.job.status}`);
      }
    }

    const videoUrl = completed?.output?.url || completed?.url;
    if (!videoUrl) {
      throw new Error("Avatar generation completed without an MP4 output.url.");
    }

    avatarVideo.src = videoUrl;
    avatarVideo.classList.remove("hidden");
    avatarPlaceholder.classList.remove("hidden");
    avatarVideo.play().catch(() => {});
    avatarTag.textContent =
      data.mode === "live_cached"
        ? `VERIFIED LIVE · ${avatarId} (Server Cache)`
        : `VERIFIED LIVE · POST /v1/sign/generations`;
    avatarTag.className = "data-badge badge-live";
  } catch (err) {
    avatarVideo.classList.add("hidden");
    avatarPlaceholder.classList.remove("hidden");
    avatarTag.textContent = "Large-Print Clinical Card (Avatar Fallback)";
    avatarTag.className = "data-badge badge-demo";
    captionEl.textContent = `Nurse Question for Patient: "${cleanText}"`;
    updateTelemetry({
      endpoint: "POST /v1/sign/generations (Graceful Large-Print Fallback)",
      modeFlag: err.message
    });
  } finally {
    sendBtn.disabled = false;
  }
}

// 12. Export VTT & Copy Clinical Triage Summary
function handleDownloadVtt() {
  const vtt = buildVttFromSegments(state.currentSegments, state.currentTranscript);
  const blob = new Blob([vtt], { type: "text/vtt;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `signintake-triage-${Date.now()}.vtt`;
  a.click();
  URL.revokeObjectURL(url);
}

async function handleCopySummary() {
  const extracted = extractStructuredTriage(state.currentTranscript, state.selectedPainLevel);
  let provenanceLine = state.currentProvenance.toUpperCase();
  if (state.currentProvenance === "live_loopback") {
    provenanceLine = `LIVE_WEBRTC (${LOOPBACK_DISCLAIMER_CDC})`;
  } else if (state.currentProvenance === "live_loopback_local") {
    provenanceLine = `LIVE_WEBRTC (${LOOPBACK_DISCLAIMER_LOCAL})`;
  }
  const summaryLines = [
    `SIGNINTAKE MD — FIRST-10-MINUTE ASL TRIAGE INTAKE`,
    `Data Provenance: ${provenanceLine}`,
    `Patient Read-Back Verification: ${state.patientVerification.toUpperCase()}`,
    `Timestamp: ${new Date().toISOString()}`,
    `Red Flags: ${extracted.redFlags.length ? extracted.redFlags.join(" | ") : "None detected"}`,
    `Symptoms & Clinical Context: ${extracted.chiefComplaint.value}`,
    `Location: ${extracted.bodyLocation.value}`,
    `Pain Severity: ${extracted.painSeverity.value}`,
    `Duration / Onset: ${extracted.durationOnset.value}`,
    `Allergies: ${extracted.allergies.value}`,
    `Verbatim English Translation: ${state.currentTranscript}`
  ];
  await navigator.clipboard.writeText(summaryLines.join("\n"));
  const btn = el("copy-note-btn");
  const orig = btn.textContent;
  btn.textContent = "Copied!";
  setTimeout(() => {
    btn.textContent = orig;
  }, 1600);
}

// 13. Accessible Tab Switching & Event Wiring
function setupTabs() {
  const tabs = [
    { btn: "tab-samples", pane: "pane-samples" },
    { btn: "tab-upload", pane: "pane-upload" },
    { btn: "tab-live", pane: "pane-live" }
  ];

  const activateTab = (targetBtnId) => {
    forceCancelLiveSession("Idle · Ready", true);
    tabs.forEach((t) => {
      const active = t.btn === targetBtnId;
      const b = el(t.btn);
      b.classList.toggle("active", active);
      b.setAttribute("aria-selected", active ? "true" : "false");
      b.tabIndex = active ? 0 : -1;
      el(t.pane).classList.toggle("hidden", !active);
    });
    if (targetBtnId === "tab-live") {
      refreshLoopbackSelectorUI();
    }
  };

  tabs.forEach(({ btn }) => {
    el(btn).addEventListener("click", () => activateTab(btn));
  });

  const tablist = document.querySelector(".input-tabs");
  tablist.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    const idx = tabs.findIndex((t) => el(t.btn) === document.activeElement);
    if (idx === -1) return;
    e.preventDefault();
    const dir = e.key === "ArrowRight" ? 1 : -1;
    const next = tabs[(idx + dir + tabs.length) % tabs.length];
    el(next.btn).focus();
    activateTab(next.btn);
  });
}

function bindEvents() {
  setupTabs();

  el("toggle-diagnostics-btn").addEventListener("click", () => {
    const drawer = el("diagnostics-drawer");
    const hidden = drawer.classList.toggle("hidden");
    el("toggle-diagnostics-btn").setAttribute("aria-expanded", hidden ? "false" : "true");
  });

  el("copy-rtc-log-btn").addEventListener("click", async () => {
    const text = el("webrtc-diag-log")?.textContent || "";
    await navigator.clipboard.writeText(redactSecretsInDiagText(text));
    const btn = el("copy-rtc-log-btn");
    const orig = btn.textContent;
    btn.textContent = "Copied!";
    setTimeout(() => {
      btn.textContent = orig;
    }, 1400);
  });

  el("clear-rtc-log-btn").addEventListener("click", () => clearUiDiagLog());

  el("iris-model-select").addEventListener("change", () => {
    refreshLoopbackSelectorUI();
  });

  if (el("webrtc-continuous-checkbox")) {
    el("webrtc-continuous-checkbox").addEventListener("change", () => {
      refreshLoopbackSelectorUI();
    });
  }

  if (el("webrtc-fps-select")) {
    el("webrtc-fps-select").addEventListener("change", () => {
      refreshLoopbackSelectorUI();
    });
  }

  el("loopback-source-select").addEventListener("change", () => {
    if (state.webrtcController) {
      forceCancelLiveSession("Switched loopback source — canceled active session", false);
    }
    el("clinical-alert-box").classList.add("hidden");
    const key = el("loopback-source-select").value;
    if (key !== "local-file") {
      const preset = LOOPBACK_SOURCES[key];
      const matchedSample = PUBLIC_DOMAIN_ASL_SAMPLES.find((s) => s.id === preset?.sampleId);
      if (matchedSample) {
        loadSampleVideoPreview(matchedSample);
      }
    } else if (state.loopbackLocalBlobUrl && state.loopbackLocalFile) {
      const video = el("patient-video");
      video.pause();
      video.srcObject = null;
      video.src = state.loopbackLocalBlobUrl;
      el("video-stage-label").textContent = LOOPBACK_DISCLAIMER_LOCAL;
      const notice = el("loopback-notice-banner");
      notice.textContent = LOOPBACK_DISCLAIMER_LOCAL;
      notice.classList.remove("hidden");
    }
    refreshLoopbackSelectorUI();
  });

  el("loopback-file-input").addEventListener("change", async (e) => {
    if (state.webrtcController) {
      forceCancelLiveSession("Selected new local file — canceled active session", false);
    }
    const file = e.target.files?.[0] || null;
    if (state.loopbackLocalBlobUrl) {
      URL.revokeObjectURL(state.loopbackLocalBlobUrl);
      state.loopbackLocalBlobUrl = null;
    }
    state.loopbackLocalFile = file;
    state.loopbackLocalDurationSec = null;
    el("clinical-alert-box").classList.add("hidden");

    if (!file) {
      refreshLoopbackSelectorUI();
      return;
    }

    const prelim = resolveLoopbackSourceDescriptor({
      sourceKey: "local-file",
      localFile: file,
      detectedDurationSec: null
    });
    if (!prelim.ok) {
      const alertBox = el("clinical-alert-box");
      alertBox.textContent = `Loopback Guardrail: ${prelim.error}`;
      alertBox.classList.remove("hidden");
      refreshLoopbackSelectorUI();
      return;
    }

    const blobUrl = URL.createObjectURL(file);
    state.loopbackLocalBlobUrl = blobUrl;
    refreshLoopbackSelectorUI();

    try {
      const dur = await probeVideoDurationFromBlobUrl(blobUrl);
      state.loopbackLocalDurationSec = dur;
      const fullCheck = resolveLoopbackSourceDescriptor({
        sourceKey: "local-file",
        localFile: file,
        detectedDurationSec: dur
      });

      if (!fullCheck.ok) {
        const alertBox = el("clinical-alert-box");
        alertBox.textContent = `Loopback Guardrail: ${fullCheck.error}`;
        alertBox.classList.remove("hidden");
      } else {
        const video = el("patient-video");
        video.pause();
        video.srcObject = null;
        video.controls = true;
        video.src = blobUrl;
        el("video-stage-label").textContent = LOOPBACK_DISCLAIMER_LOCAL;
        const notice = el("loopback-notice-banner");
        notice.textContent = LOOPBACK_DISCLAIMER_LOCAL;
        notice.classList.remove("hidden");
        el("sample-attribution-line").innerHTML =
          `<strong>WebRTC Local Source:</strong> ${escapeHtml(
            LOOPBACK_DISCLAIMER_LOCAL
          )} · <code>${escapeHtml(file.name)}</code> (${dur.toFixed(1)}s, ${(
            file.size /
            (1024 * 1024)
          ).toFixed(2)} MB · browser-only blob, never uploaded).`;
      }
    } catch (err) {
      const alertBox = el("clinical-alert-box");
      alertBox.textContent = `Local video metadata error: ${err.message}`;
      alertBox.classList.remove("hidden");
    }
    refreshLoopbackSelectorUI();
  });

  el("run-sample-btn").addEventListener("click", handleTranslateSelectedSample);
  el("compare-models-btn").addEventListener("click", handleCompareModels);
  el("close-compare-btn").addEventListener("click", () =>
    el("model-compare-card").classList.add("hidden")
  );

  el("patient-approve-btn").addEventListener("click", () =>
    updatePatientVerificationUI("confirmed")
  );
  el("patient-flag-btn").addEventListener("click", () =>
    updatePatientVerificationUI("flagged")
  );

  el("rerender-live-avatar-btn").addEventListener("click", () => {
    if (state.lastAvatarPromptText) {
      submitNurseAvatarPrompt(state.lastAvatarPromptText, { forceLive: true });
    }
  });

  el("asl-file-input").addEventListener("change", (e) => {
    const file = e.target.files?.[0] || null;
    state.uploadedFile = file;
    el("run-upload-btn").disabled = !file;
    if (file) {
      const video = el("patient-video");
      video.pause();
      video.srcObject = null;
      video.src = URL.createObjectURL(file);
      el("video-stage-label").textContent = "Uploaded ASL Clip Preview";
      el("loopback-notice-banner").classList.add("hidden");
      el("sample-attribution-line").textContent = `Local uploaded clip: ${file.name} (${(
        file.size /
        (1024 * 1024)
      ).toFixed(2)} MB)`;
    }
  });

  el("run-upload-btn").addEventListener("click", handleTranslateUploadedFile);
  el("start-webcam-btn").addEventListener("click", () =>
    startRealtimeWebRtcSession("camera")
  );
  el("start-loopback-btn").addEventListener("click", () =>
    startRealtimeWebRtcSession("loopback")
  );
  el("stop-webcam-btn").addEventListener("click", requestGracefulStopLiveSession);

  el("speak-transcript-btn").addEventListener("click", handleSpeakTranscript);
  el("download-vtt-btn").addEventListener("click", handleDownloadVtt);
  el("copy-note-btn").addEventListener("click", handleCopySummary);

  el("nurse-followup-form").addEventListener("submit", (e) => {
    e.preventDefault();
    submitNurseAvatarPrompt(el("nurse-followup-input").value, { forceLive: true });
  });
}

if (typeof document !== "undefined") {
  document.addEventListener("DOMContentLoaded", () => {
    initStaticControls();
    bindEvents();
    checkServerHealth();
  });
}
