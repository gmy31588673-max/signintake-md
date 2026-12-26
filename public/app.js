// SignIntake MD — Main Frontend Controller (v1.4.2 Protocol & Zero-Freeze Capture Fix)
//
// Verified against official Sign-Speak WebRTC docs (https://docs.sign-speak.com/guides/realtime):
// 1. Top-level unique `event_id` (`crypto.randomUUID()`) automatically attached to every client event
//    (`{ event_id, type: "slr.start" }` and `{ event_id, type: "slr.stop" }`), matching server
//    `client_event_id` acknowledgements (`slr.started`, `slr.stopped`).
// 2. Zero-Freeze Loopback Capture (`prepareLoopbackMediaStream` + `onAdmitted`):
//    - Freshly loads video paused at `0.0s` (`loadeddata`) BEFORE minting token / SDP / Waiting Room.
//    - Streams via a `<=640px` even-dimension `canvas.captureStream(30)` frame bridge (with fallback to
//      `video.captureStream(30)`), eliminating Chromium's `HTMLVideoElement.captureStream` pause/seek
//      track freeze and normalizing 1080p local files to Sign-Speak's recommended 640px WebRTC size.
//    - On `session.admitted`, calls `video.play()` directly from `0.0s` with ZERO `currentTime` seeking.
//      Applies identically to built-in CDC clips and browser-only `blob:` Local Unseen Files.
// 3. Generous Finalization Grace (`20,000 ms` after `slr.stop` / `slr.stopped`) so `iris.5.gaze` and
//    longer 28s utterances across international RTT never get cut off prematurely at 5s.
// 4. Token-Redacted Raw DataChannel & Outbound RTP Diagnostics Panel (`redactSecretsInDiagText`):
//    - Logs every `OUT ->`, `IN <-` (including payload keys, `event_id`, `client_event_id`, `item_id`,
//      and errors), and `RTP · framesSent` snapshot while scrubbing any `s8k_sk_` / `s8k_cs_` / `Bearer` secrets.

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
  admissionTimeoutMs = 25_000,
  finalizeTimeoutMs = 20_000,
  maxActiveDurationMs = 60_000,
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (id) => clearTimeout(id)
}) {
  let phase = "connecting"; // connecting | waiting_admission | active_signing | stopping_awaiting_final | completed | error | aborted
  let admissionTimer = null;
  let finalizeTimer = null;
  let quotaCapTimer = null;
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
    appendDiag("OUT ->", packet.type, `event_id=${packet.event_id.slice(0, 12)}`);
    sendJson(packet);
    return packet;
  }

  function clearAllTimers() {
    if (admissionTimer !== null) {
      clearTimer(admissionTimer);
      admissionTimer = null;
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
    if (!resolvedText && rawSegs.length > 0) {
      resolvedText = rawSegs
        .map((s) =>
          s && typeof (s.text ?? s.transcript ?? s.delta) === "string"
            ? String(s.text ?? s.transcript ?? s.delta).trim()
            : ""
        )
        .filter(Boolean)
        .join(" ");
    }
    return { text: resolvedText, segments: rawSegs };
  }

  return {
    getPhase: () => phase,
    getSourceMode: () => sourceMode,
    getProvenance: () => provenance,
    getDisclaimerLabel: () => resolvedDisclaimer,
    getDeltaCount: () => deltaCount,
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
          detail: `In Sign-Speak waiting room (${qPos}) — video paused at 0.0s until session.admitted...`,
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
        appendDiag("IN <-", "session.admitted", "Worker ready -> starting video.play() & slr.start");
        phase = "active_signing";
        onAdmitted();
        emitClientEvent({ type: "slr.start" });
        onStageChange({
          phase,
          step: 2,
          detail: isLoopback
            ? `Admitted · Sent slr.start (${resolvedDisclaimer})`
            : "Admitted · Sent slr.start (Live Webcam 60s cap)",
          variant: "working",
          sourceMode
        });
        quotaCapTimer = setTimer(() => {
          if (phase === "active_signing" && !closed) {
            this.requestStop("Auto-finalizing at 60s cap to protect account quota...");
          }
        }, maxActiveDurationMs);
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

        const keysList = Object.keys(msg).join(",");
        const preview = text ? `"${text.slice(0, 72)}${text.length > 72 ? "..." : ""}"` : `(empty delta · keys=${keysList})`;
        appendDiag(
          "IN <-",
          `slr.transcript.delta#${deltaCount}`,
          `segs=${segments.length} ${preview}`
        );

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
            ? `Live Deltas (${deltaCount}) · ${resolvedDisclaimer}`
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
          ? `"${latestText.slice(0, 80)}${latestText.length > 80 ? "..." : ""}"`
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
        if (fatal || phase === "waiting_admission" || phase === "stopping_awaiting_final") {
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

    requestStop(reason = "Finalizing session (sent slr.stop, awaiting slr.transcript.done up to 20s)...") {
      if (closed) return;
      if (phase === "active_signing") {
        phase = "stopping_awaiting_final";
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
          return;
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
        return;
      }

      if (phase === "stopping_awaiting_final") {
        shutdown("aborted", 4, "Session force-closed by user while awaiting final transcript.", "idle");
        return;
      }

      shutdown("aborted", 0, "Session canceled before worker admission.", "idle");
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
  webrtcController: null,
  webrtcEndedHandler: null,
  webrtcCanvasPumpId: null,
  webrtcRtpStatsTimerId: null,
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
  if (state.webrtcDiagLines.length > 120) {
    state.webrtcDiagLines = state.webrtcDiagLines.slice(-120);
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
  const sourceKey = el("loopback-source-select")?.value || "sample-1";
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
      costBox.textContent = `${srcNote} · Est. WebRTC cost: ~$${est.usdFormatted} (${est.creditsFormatted} credits) on ${est.effectiveModel} · ≤60s guardrail active`;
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

// 9. Live WebRTC Streaming (Real Camera Beta + Zero-Seek Paused-to-Admitted Loopback Self-Test)
function stopCanvasPump() {
  if (state.webrtcCanvasPumpId !== null) {
    clearInterval(state.webrtcCanvasPumpId);
    state.webrtcCanvasPumpId = null;
  }
}

function stopRtpStatsTimer() {
  if (state.webrtcRtpStatsTimerId !== null) {
    clearInterval(state.webrtcRtpStatsTimerId);
    state.webrtcRtpStatsTimerId = null;
  }
}

function teardownWebRtcTransport(restoreSamplePreview = false) {
  stopCanvasPump();
  stopRtpStatsTimer();

  const video = el("patient-video");
  if (video && state.webrtcEndedHandler) {
    video.removeEventListener("ended", state.webrtcEndedHandler);
    state.webrtcEndedHandler = null;
  }
  if (video && !video.srcObject) {
    video.pause();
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
  if (state.webrtcStream) {
    state.webrtcStream.getTracks().forEach((t) => {
      try {
        t.stop();
      } catch {}
    });
    state.webrtcStream = null;
  }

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

function forceCancelLiveSession(statusLabel = "Idle · Ready", restoreSample = true) {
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
  if (state.webrtcController) {
    state.webrtcController.requestStop(
      "Stopping — sent slr.stop, awaiting final slr.transcript.done (up to 20s)..."
    );
  } else {
    forceCancelLiveSession("Live Session Stopped", false);
  }
}

// Loads loopback clip cleanly at 0.0s in PAUSED state (`loadeddata`) — NEVER plays before session.admitted
// and NEVER calls `video.currentTime = 0` seek after captureStream is wired!
// Uses a `<=640px` even-dimension canvas.captureStream(30) bridge (falling back to video.captureStream(30))
// so Chromium never freezes on paused/blob media elements and 1080p local files stream cleanly at 30fps.
async function prepareLoopbackMediaStream(video, sourceDescriptor, logMediaNote) {
  let playbackUrl;
  if (sourceDescriptor.isLocalFile) {
    if (!state.loopbackLocalBlobUrl && state.loopbackLocalFile) {
      state.loopbackLocalBlobUrl = URL.createObjectURL(state.loopbackLocalFile);
    }
    if (!state.loopbackLocalBlobUrl) {
      throw new Error("No local video file selected for Loopback Self-Test.");
    }
    playbackUrl = state.loopbackLocalBlobUrl;
  } else {
    const hasClip = await checkLocalAssetExists(sourceDescriptor.clipPath, "video/");
    if (!hasClip) {
      throw new Error(
        `Missing ${sourceDescriptor.clipPath}. Place the trimmed public-domain CDC MP4 in /public/clips/ first.`
      );
    }
    playbackUrl = new URL(sourceDescriptor.clipPath, window.location.origin).href;
  }

  // Freshly reset decoder to 0.0s BEFORE captureStream is ever created (zero post-capture seeking)
  stopCanvasPump();
  video.pause();
  video.srcObject = null;
  video.controls = true;
  video.muted = true;
  video.loop = false;
  video.preload = "auto";
  video.removeAttribute("src");
  video.load();
  video.src = playbackUrl;
  video.load();

  await new Promise((resolve, reject) => {
    const isReady = () =>
      video.readyState >= 2 && Number.isFinite(video.duration) && video.duration > 0;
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

  // Strictly paused at initial frame (0.0s) prior to session.admitted
  video.pause();

  const actualDuration = Number(video.duration);
  const recheck = resolveLoopbackSourceDescriptor({
    sourceKey: sourceDescriptor.key,
    localFile: state.loopbackLocalFile,
    detectedDurationSec: actualDuration
  });
  if (!recheck.ok) {
    throw new Error(recheck.error);
  }
  if (sourceDescriptor.isLocalFile) {
    state.loopbackLocalDurationSec = actualDuration;
    refreshLoopbackSelectorUI();
  }

  const canvasProbe = document.createElement("canvas");
  if (typeof canvasProbe.captureStream === "function") {
    const rawW = video.videoWidth || 640;
    const rawH = video.videoHeight || 360;
    const scale = rawW > 640 ? 640 / rawW : 1;
    canvasProbe.width = Math.max(2, Math.round(rawW * scale) & ~1);
    canvasProbe.height = Math.max(2, Math.round(rawH * scale) & ~1);
    const ctx = canvasProbe.getContext("2d");
    ctx.drawImage(video, 0, 0, canvasProbe.width, canvasProbe.height);

    const canvasStream = canvasProbe.captureStream(30);
    if (canvasStream && canvasStream.getVideoTracks().length > 0) {
      logMediaNote(
        "media.paused_ready",
        `zero-seek 30fps frame bridge primed while paused at ${video.currentTime.toFixed(2)}s (${
          canvasProbe.width
        }x${canvasProbe.height}, ${actualDuration.toFixed(1)}s)`
      );
      return {
        stream: canvasStream,
        durationSec: actualDuration,
        startPlaybackOnAdmitted: () => {
          stopCanvasPump();
          const drawFrame = () => {
            if (!video.paused && !video.ended) {
              try {
                ctx.drawImage(video, 0, 0, canvasProbe.width, canvasProbe.height);
              } catch {}
            }
          };
          state.webrtcCanvasPumpId = setInterval(drawFrame, 33);
          // Play directly from paused 0.0s WITHOUT seeking currentTime!
          video.play().then(drawFrame).catch((err) => {
            logMediaNote("media.play_error", err?.message || "video.play() rejected");
          });
        }
      };
    }
  }

  if (
    typeof video.captureStream !== "function" &&
    typeof video.mozCaptureStream !== "function"
  ) {
    throw new Error(
      "This browser does not support captureStream(). Open SignIntake MD in desktop Chrome or Edge."
    );
  }

  const nativeStream =
    typeof video.captureStream === "function"
      ? video.captureStream(30)
      : video.mozCaptureStream(30);

  if (!nativeStream || nativeStream.getVideoTracks().length === 0) {
    throw new Error("captureStream(30) produced 0 video tracks; open in desktop Chrome or Edge.");
  }

  logMediaNote(
    "media.paused_ready",
    `native video.captureStream(30) ready while paused at ${video.currentTime.toFixed(2)}s`
  );
  return {
    stream: nativeStream,
    durationSec: actualDuration,
    startPlaybackOnAdmitted: () => {
      video.play().catch((err) => {
        logMediaNote("media.play_error", err?.message || "video.play() rejected");
      });
    }
  };
}

function startOutboundRtpTelemetryProbe(pc) {
  if (!pc || typeof pc.getStats !== "function") return;
  stopRtpStatsTimer();
  let ticks = 0;
  state.webrtcRtpStatsTimerId = setInterval(async () => {
    const activeCtrl = state.webrtcController;
    if (!state.webrtcPc || state.webrtcPc !== pc || !activeCtrl) return;
    const phase = activeCtrl.getPhase();
    if (phase !== "active_signing" && phase !== "stopping_awaiting_final") return;
    ticks += 1;
    if (ticks > 15) return;
    try {
      const stats = await pc.getStats();
      stats.forEach((report) => {
        if (report.type === "outbound-rtp" && report.kind === "video") {
          const frames = report.framesSent ?? report.packetsSent ?? 0;
          const res =
            report.frameWidth && report.frameHeight
              ? ` ${report.frameWidth}x${report.frameHeight}`
              : "";
          activeCtrl.logSystemNote("rtp.outbound", `framesSent=${frames}${res}`);
        }
      });
    } catch {}
  }, 2500);
}

async function startRealtimeWebRtcSession(mode = "camera") {
  forceCancelLiveSession("Preparing WebRTC...", false);

  const isLoopback = mode === "loopback";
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

  clearUiDiagLog();
  appendUiDiagLine(
    `[+0.00s] SYS · session.init · mode=${controllerMode}${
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
        `<strong>WebRTC Source:</strong> ${escapeHtml(disclaimerText)} · Browser-only <code>blob:</code> stream of <code>${escapeHtml(
          loopbackDesc.fileName
        )}</code> (never uploaded to server storage).`;
    } else {
      el("sample-attribution-line").innerHTML =
        `<strong>WebRTC Source:</strong> ${escapeHtml(disclaimerText)} · Streaming same-origin <code>${escapeHtml(
          loopbackDesc.clipPath
        )}</code> (U.S. CDC 17 U.S.C. § 105).`;
    }
  }

  updateWebRtcStageUI({
    step: 1,
    detail: isLoopback
      ? `Loading clip paused at 0.0s (${disclaimerText})...`
      : "Requesting webcam (640×480 @ 30 fps) & minting 60s ephemeral token...",
    variant: "working"
  });
  setRecognitionStatus(
    isLoopback ? "Preparing Paused Loopback Clip..." : "Starting Live Webcam (Beta)...",
    "working"
  );

  try {
    let mediaStream;
    let streamDurationSec = 60;
    let startLoopbackPlayback = () => {};

    if (isLoopback) {
      const prep = await prepareLoopbackMediaStream(video, loopbackDesc, (tag, summary) => {
        appendUiDiagLine(`[+0.05s] SYS · ${tag} · ${summary}`);
      });
      mediaStream = prep.stream;
      streamDurationSec = prep.durationSec || loopbackDesc.durationSec || 28;
      startLoopbackPlayback = prep.startPlaybackOnAdmitted;
    } else {
      mediaStream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } }
      });
      video.srcObject = mediaStream;
      video.muted = true;
      await video.play();
      appendUiDiagLine("[+0.10s] SYS · media.webcam_ready · getUserMedia 640x480@30fps active");
    }
    state.webrtcStream = mediaStream;

    const requestedModel = el("iris-model-select").value;
    const est = estimateRealtimeWebRtcCost(streamDurationSec, requestedModel);
    const rtModel = est.effectiveModel;
    setRecognitionStatus("Minting 60s ephemeral token...", "working");

    const tokenRes = await fetch("/api/realtime-token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: rtModel, fps: 30 })
    });
    const tokenData = await tokenRes.json();
    if (!tokenRes.ok || !tokenData.ok || !tokenData.clientSecret?.value) {
      throw new Error(tokenData.error || "Could not mint ephemeral WebRTC client secret.");
    }

    const ephemeralSecret = tokenData.clientSecret.value;
    appendUiDiagLine(
      `[+0.25s] SYS · token.minted · model=${rtModel} interim=iris.5.glimpse@3Hz (${tokenData.latencyMs}ms, secret redacted)`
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
    mediaStream.getVideoTracks().forEach((track) => pc.addTrack(track, mediaStream));

    const dc = pc.createDataChannel("sign-speak-events");
    state.webrtcDc = dc;

    const controller = createRealtimeProtocolController({
      sourceMode: controllerMode,
      disclaimerLabel: disclaimerText,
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
      onAdmitted: () => {
        if (isLoopback) {
          state.webrtcEndedHandler = () => {
            if (state.webrtcController) {
              state.webrtcController.logSystemNote(
                "media.ended",
                `Clip finished (${streamDurationSec.toFixed(1)}s) -> requesting slr.stop`
              );
              state.webrtcController.requestStop(
                `Loopback clip finished (${Math.round(
                  streamDurationSec
                )}s) — awaiting final slr.transcript.done (up to 20s)...`
              );
            }
          };
          video.addEventListener("ended", state.webrtcEndedHandler, { once: true });
          startLoopbackPlayback();
          appendUiDiagLine(
            `[admitted] SYS · media.play_no_seek · video.play() started from ${video.currentTime.toFixed(
              2
            )}s`
          );
        }
        startOutboundRtpTelemetryProbe(pc);
      },
      onStopCapture: () => {
        stopCanvasPump();
        if (isLoopback && video) {
          video.pause();
        }
      },
      onTranscriptUpdate: ({ text, segments, isFinal, provenance, disclaimerLabel }) => {
        const tag = isLoopback ? `[${disclaimerLabel}] ` : "";
        el("persistent-caption-text").textContent = text
          ? `${tag}${text}`
          : "Signing activity detected — decoding...";
        if (isFinal || text || segments.length > 0) {
          renderTriageOutput(text, segments, provenance, isFinal);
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

    await new Promise((resolve) => {
      if (pc.iceGatheringState === "complete") {
        resolve();
        return;
      }
      const timeout = setTimeout(resolve, 1500);
      pc.onicegatheringstatechange = () => {
        if (pc.iceGatheringState === "complete") {
          clearTimeout(timeout);
          resolve();
        }
      };
    });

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

    const answerSdp = await sdpRes.text();
    await pc.setRemoteDescription({ type: "answer", sdp: answerSdp });
    controller.logSystemNote(
      "sdp.connected",
      `POST /v1/realtime/calls 200 (${Date.now() - sdpStarted}ms)`
    );

    updateTelemetry({
      endpoint: "POST /v1/realtime/calls (WebRTC Connected · Awaiting Admission)",
      latencyMs: Date.now() - sdpStarted,
      modeFlag: isLoopback
        ? `${disclaimerText} (~$${est.usdFormatted})`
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

  el("loopback-source-select").addEventListener("change", () => {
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
