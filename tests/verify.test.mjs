// Automated verification suite for SignIntake MD (v1.4.2 Protocol & Capture Fix)

import test from "node:test";
import assert from "node:assert/strict";

import {
  extractStructuredTriage,
  buildVttFromSegments
} from "../public/triage-extractor.js";
import {
  createRealtimeProtocolController,
  createClientEventIdGenerator,
  redactSecretsInDiagText,
  resolveLoopbackSourceDescriptor,
  estimateRealtimeWebRtcCost,
  LOOPBACK_SOURCES,
  LOOPBACK_DISCLAIMER_CDC,
  LOOPBACK_DISCLAIMER_LOCAL,
  MAX_LOOPBACK_DURATION_SEC,
  MAX_LOOPBACK_FILE_BYTES
} from "../public/app.js";
import { PUBLIC_DOMAIN_ASL_SAMPLES, NURSE_QUICK_PROMPTS } from "../public/samples.js";

import healthHandler from "../api/health.js";
import translateHandler from "../api/translate.js";
import speechHandler from "../api/speech.js";
import avatarHandler from "../api/avatar.js";
import realtimeTokenHandler from "../api/realtime-token.js";

function createMockRes() {
  return {
    statusCode: 200,
    headers: {},
    bodyText: "",
    setHeader(k, v) {
      this.headers[k.toLowerCase()] = v;
    },
    end(payload) {
      this.bodyText = payload || "";
    },
    json() {
      return JSON.parse(this.bodyText);
    }
  };
}

// 1. CDC Emergency Quartet (Sample 1 + qo9CbXNvNRw phrasing variants)
test("v1.4.2 CDC Emergency Quartet triggers all 4 clinical red flags (Sample 1 & qo9CbXNvNRw variants)", () => {
  const sample1Res = extractStructuredTriage(PUBLIC_DOMAIN_ASL_SAMPLES[0].demoResult.text, 8);
  assert.equal(sample1Res.redFlags.length, 4);
  assert.match(sample1Res.chiefComplaint.value, /Respiratory Distress/i);
  assert.match(sample1Res.chiefComplaint.value, /Chest Pain/i);
  assert.match(sample1Res.chiefComplaint.value, /Altered Mental Status/i);
  assert.match(sample1Res.chiefComplaint.value, /Cyanosis/i);
  assert.match(sample1Res.painSeverity.value, /8 \/ 10/);

  const variantText =
    "Seek emergency care for trouble breathing, on-going pain or pressure in the chest, difficulty thinking or hard time staying awake, and if lips or face look blue.";
  const variantRes = extractStructuredTriage(variantText, null);
  assert.equal(variantRes.redFlags.length, 4);
});

// 2. Expanded P0 High-Acuity Red Flags
test("v1.4.2 P0 emergency lexicon detects Stroke FAST, Seizure/Concussion, Airway Anaphylaxis, and Severe Bleeding", () => {
  const strokeRes = extractStructuredTriage(
    "Patient developed sudden face drooping, arm weakness, numbness, and slurred speech for 20 minutes.",
    null
  );
  assert.ok(strokeRes.redFlags.some((r) => /Stroke \/ Acute Neuro Deficit/i.test(r)));

  const traumaRes = extractStructuredTriage(
    "He hit his head, passed out, had a seizure, and was diagnosed with a concussion.",
    null
  );
  assert.ok(traumaRes.redFlags.some((r) => /Seizure \/ Syncope \/ Head Trauma/i.test(r)));

  const airwayRes = extractStructuredTriage(
    "Allergic to peanuts; throat is swelling, swollen tongue, and cannot swallow.",
    null
  );
  assert.ok(airwayRes.redFlags.some((r) => /Airway Swelling \/ Anaphylaxis/i.test(r)));
  assert.match(airwayRes.allergies.value, /ALERT: peanuts/i);

  const bleedRes = extractStructuredTriage(
    "Patient has uncontrolled bleeding and is coughing up blood.",
    null
  );
  assert.ok(bleedRes.redFlags.some((r) => /Severe \/ Internal Bleeding/i.test(r)));
  assert.ok(!/Open Wound \/ Minor Bleeding/i.test(bleedRes.chiefComplaint.value));
});

// 3. Expanded P1 Chief Complaints & P2 History
test("v1.4.2 P1 & P2 lexicon extracts headache + stomach ache / GI nausea-vomiting and P2 history with zero false red flags", () => {
  const stressSomatic = extractStructuredTriage(
    "When I feel stressed and anxious, I get headaches and stomach aches, sometimes feeling nauseous.",
    4
  );
  assert.equal(stressSomatic.redFlags.length, 0);
  assert.equal(stressSomatic.chiefComplaint.extracted, true);
  assert.match(stressSomatic.chiefComplaint.value, /Headache \/ Migraine/i);
  assert.match(stressSomatic.chiefComplaint.value, /GI Symptoms/i);

  const p1p2 = extractStructuredTriage(
    "I am pregnant and have asthma, diabetes, heart disease, and high blood pressure. Today I have a sore throat, muscle aches, very tired, loss of smell, runny nose, and a sprained ankle.",
    3
  );
  assert.equal(p1p2.redFlags.length, 0);
  assert.equal(p1p2.clinicalContext.length, 5);
  assert.match(p1p2.chiefComplaint.value, /High-risk context:/i);
});

// 4. Clause-Level Coordinated Negation & Post-Position ASL Negation
test("v1.4.2 negation guardrail blocks coordinated list negations and post-position none/gone/resolved while preserving affirmative resets", () => {
  const coordinated =
    "Patient has a dry cough, but no fever, chest pain, shortness of breath, dizziness, numbness, seizures, or vomiting. Allergies: none. Headache: gone. Bleeding resolved.";
  const res = extractStructuredTriage(coordinated, null);

  assert.equal(res.redFlags.length, 0);
  assert.match(res.chiefComplaint.value, /^Cough \("dry cough"\)/);
  assert.ok(res.negatedFindings.length >= 9);
  assert.match(res.allergies.value, /None reported/i);

  const resetRes = extractStructuredTriage(
    "No fever, chills, or nausea, and patient has persistent pain in the chest.",
    null
  );
  assert.equal(resetRes.redFlags.length, 1);
  assert.match(resetRes.redFlags[0], /Chest Pain/i);
});

// 5. Sample 3 Zero-Symptom Control Check
test("v1.4.2 Sample 3 zero-symptom control clip raises zero red flags and zero hallucinated complaints", () => {
  const handwashing = PUBLIC_DOMAIN_ASL_SAMPLES[2].demoResult.text;
  const res = extractStructuredTriage(handwashing, null);

  assert.equal(res.redFlags.length, 0);
  assert.equal(res.chiefComplaint.extracted, false);
  assert.match(res.chiefComplaint.value, /tap an ASL Quick Prompt below/i);
  assert.equal(NURSE_QUICK_PROMPTS.length, 4);
  assert.match(buildVttFromSegments(PUBLIC_DOMAIN_ASL_SAMPLES[0].demoResult.segments), /^WEBVTT/);
});

// 6. Loopback Clip Selector, Local Unseen File Guardrails (<=60s, <=25MB), and Credit Cost Estimator
test("v1.4.2 Loopback selector resolves Sample 1/2/3 and validates Local Unseen File size/duration fuses & cost estimates", () => {
  assert.deepEqual(Object.keys(LOOPBACK_SOURCES), [
    "sample-1",
    "sample-2",
    "sample-3",
    "local-file"
  ]);

  const s1 = resolveLoopbackSourceDescriptor({ sourceKey: "sample-1" });
  assert.equal(s1.ok, true);
  assert.equal(s1.durationSec, 28);
  assert.equal(s1.disclaimerLabel, LOOPBACK_DISCLAIMER_CDC);

  const hugeLocal = resolveLoopbackSourceDescriptor({
    sourceKey: "local-file",
    localFile: { name: "long.mp4", size: MAX_LOOPBACK_FILE_BYTES + 1024, type: "video/mp4" }
  });
  assert.equal(hugeLocal.ok, false);
  assert.equal(hugeLocal.code, "file_too_large");

  const longLocal = resolveLoopbackSourceDescriptor({
    sourceKey: "local-file",
    localFile: { name: "stress-90s.mp4", size: 4 * 1024 * 1024, type: "video/mp4" },
    detectedDurationSec: MAX_LOOPBACK_DURATION_SEC + 10
  });
  assert.equal(longLocal.ok, false);
  assert.equal(longLocal.code, "duration_exceeded");

  const validLocal = resolveLoopbackSourceDescriptor({
    sourceKey: "local-file",
    localFile: { name: "stress-headache-22s.mp4", size: 3.2 * 1024 * 1024, type: "video/mp4" },
    detectedDurationSec: 22
  });
  assert.equal(validLocal.ok, true);
  assert.equal(validLocal.disclaimerLabel, LOOPBACK_DISCLAIMER_LOCAL);
  assert.equal(validLocal.provenance, "live_loopback_local");

  const estGaze = estimateRealtimeWebRtcCost(28, "iris.5.gaze");
  assert.equal(estGaze.usdFormatted, "0.28");
  assert.equal(estGaze.creditsFormatted, "1.12");
});

// 7. v1.4.2 Protocol Fix: Unique top-level event_id, paused-until-admitted sequencing, slr.stopped -> slr.transcript.done
test("v1.4.2 WebRTC protocol attaches unique top-level event_id to slr.start/slr.stop, keeps video paused until session.admitted, and awaits slr.transcript.done", () => {
  const genId = createClientEventIdGenerator();
  const idA = genId();
  const idB = genId();
  assert.equal(typeof idA, "string");
  assert.ok(idA.length >= 12);
  assert.notEqual(idA, idB);

  const sentPackets = [];
  const callOrder = [];
  let transportClosed = false;
  let videoPlaying = false;
  const transcriptUpdates = [];
  const diagStream = [];

  const controller = createRealtimeProtocolController({
    sourceMode: "loopback_local",
    sendJson: (pkt) => {
      callOrder.push(`send:${pkt.type}`);
      sentPackets.push(pkt);
    },
    closeTransport: () => {
      transportClosed = true;
    },
    onAdmitted: () => {
      videoPlaying = true;
      callOrder.push("video.play_no_seek");
    },
    onStopCapture: () => {
      videoPlaying = false;
      callOrder.push("video.pause");
    },
    onTranscriptUpdate: (upd) => transcriptUpdates.push(upd),
    onDiagnosticLog: (entry) => diagStream.push(entry),
    setTimer: () => 301,
    clearTimer: () => {}
  });

  // Before admitted: video MUST stay paused and 0 events sent
  controller.onDataChannelOpen();
  controller.onDataChannelMessage(JSON.stringify({ type: "session.created", event_id: "srv_1" }));
  controller.onDataChannelMessage(
    JSON.stringify({ type: "session.waiting", queue_position: 1 })
  );
  assert.equal(videoPlaying, false);
  assert.equal(sentPackets.length, 0);

  // On session.admitted: video.play() triggers first (from paused 0.0s, no seek), then slr.start with top-level unique event_id
  controller.onDataChannelMessage(JSON.stringify({ type: "session.admitted" }));
  assert.equal(videoPlaying, true);
  assert.equal(sentPackets.length, 1);
  assert.equal(sentPackets[0].type, "slr.start");
  assert.equal(typeof sentPackets[0].event_id, "string");
  assert.ok(sentPackets[0].event_id.length >= 12);
  assert.deepEqual(Object.keys(sentPackets[0]).sort(), ["event_id", "type"]);
  assert.deepEqual(callOrder, ["video.play_no_seek", "send:slr.start"]);

  // Server acknowledges slr.started with client_event_id
  controller.onDataChannelMessage(
    JSON.stringify({
      type: "slr.started",
      event_id: "srv_2",
      client_event_id: sentPackets[0].event_id,
      item_id: "item_abc123"
    })
  );

  // Interim delta arrives -> Stage 3 delta count increments
  controller.onDataChannelMessage(
    JSON.stringify({
      type: "slr.transcript.delta",
      item_id: "item_abc123",
      segments: [{ id: "s1", start: 0, end: 4.5, text: "Stress causes headaches" }]
    })
  );
  assert.equal(controller.getDeltaCount(), 1);
  assert.equal(transcriptUpdates[0].text, "Stress causes headaches");
  assert.equal(transcriptUpdates[0].provenance, "live_loopback_local");

  // Clip ends -> pauses capture, sends slr.stop with a NEW unique top-level event_id, keeps transport open across slr.stopped
  controller.requestStop("Clip ended");
  assert.equal(videoPlaying, false);
  assert.equal(sentPackets.length, 2);
  assert.equal(sentPackets[1].type, "slr.stop");
  assert.equal(typeof sentPackets[1].event_id, "string");
  assert.notEqual(sentPackets[1].event_id, sentPackets[0].event_id);
  assert.deepEqual(Object.keys(sentPackets[1]).sort(), ["event_id", "type"]);
  assert.equal(transportClosed, false);

  controller.onDataChannelMessage(
    JSON.stringify({
      type: "slr.stopped",
      event_id: "srv_3",
      client_event_id: sentPackets[1].event_id
    })
  );
  assert.equal(transportClosed, false);
  assert.equal(controller.getPhase(), "stopping_awaiting_final");

  // Final slr.transcript.done arrives (even if >5s later!) -> locks transcript & closes cleanly
  controller.onDataChannelMessage(
    JSON.stringify({
      type: "slr.transcript.done",
      item_id: "item_abc123",
      model: "iris.5.glance",
      text: "Stress and anxiety can cause headaches and stomach aches.",
      confidence: 0.93
    })
  );
  assert.equal(controller.getPhase(), "completed");
  assert.equal(transportClosed, true);
  assert.equal(transcriptUpdates[1].isFinal, true);
  assert.match(transcriptUpdates[1].text, /headaches and stomach aches/);
  assert.ok(diagStream.some((d) => d.type === "slr.started"));
  assert.ok(diagStream.some((d) => d.type === "slr.stopped"));
  assert.ok(diagStream.some((d) => d.type === "slr.transcript.done"));
});

// 8. v1.4.2 Diagnostics Logger Secret Redaction & Timeout / Error Coverage
test("v1.4.2 diagnostics logger scrubs all s8k_sk_ / s8k_cs_ / Bearer secrets and records server errors & 20s timeout fallback", () => {
  const dirty =
    "Auth failed for s8k_sk_LIVE1234567890abcdef and client s8k_cs_TEMP987654321 with Bearer s8k_cs_TEMP987654321";
  const clean = redactSecretsInDiagText(dirty);
  assert.ok(!clean.includes("s8k_sk_"));
  assert.ok(!clean.includes("s8k_cs_"));
  assert.match(clean, /\[REDACTED_TOKEN\]/);

  const timers = new Map();
  let nextId = 1;
  const errors = [];

  const ctrlErr = createRealtimeProtocolController({
    sourceMode: "loopback",
    sendJson: () => {},
    closeTransport: () => {},
    onError: (e) => errors.push(e),
    setTimer: (fn) => {
      const id = nextId++;
      timers.set(id, fn);
      return id;
    },
    clearTimer: (id) => timers.delete(id)
  });

  ctrlErr.onDataChannelOpen();
  ctrlErr.logSystemNote("token.check", "minted s8k_cs_secret_should_never_leak");
  ctrlErr.onDataChannelMessage(
    JSON.stringify({
      type: "error",
      fatal: true,
      error: {
        code: "invalid_parameter",
        param: "event_id",
        message: "Every event needs an event_id (token s8k_cs_abc123)"
      }
    })
  );

  assert.equal(ctrlErr.getPhase(), "error");
  assert.equal(errors[0].code, "invalid_parameter");
  const fullLogText = ctrlErr
    .getDiagnosticsLog()
    .map((e) => e.line)
    .join("\n");
  assert.ok(!fullLogText.includes("s8k_cs_"));
  assert.match(fullLogText, /error \(invalid_parameter\)/);
  assert.match(fullLogText, /\[param=event_id\]/);

  // 20s finalization grace timeout fallback preserves interim delta text
  timers.clear();
  let closedGrace = false;
  const updatesGrace = [];
  const ctrlGrace = createRealtimeProtocolController({
    sourceMode: "loopback",
    sendJson: () => {},
    closeTransport: () => {
      closedGrace = true;
    },
    onTranscriptUpdate: (u) => updatesGrace.push(u),
    setTimer: (fn) => {
      const id = nextId++;
      timers.set(id, fn);
      return id;
    },
    clearTimer: (id) => timers.delete(id)
  });

  ctrlGrace.onDataChannelOpen();
  ctrlGrace.onDataChannelMessage(JSON.stringify({ type: "session.admitted" }));
  ctrlGrace.onDataChannelMessage(
    JSON.stringify({ type: "slr.transcript.delta", text: "difficulty breathing and bluish lips" })
  );
  ctrlGrace.requestStop();
  assert.equal(closedGrace, false);
  for (const fn of timers.values()) fn();
  assert.equal(ctrlGrace.getPhase(), "completed");
  assert.equal(closedGrace, true);
  assert.equal(updatesGrace[updatesGrace.length - 1].isFinal, true);
  assert.match(updatesGrace[updatesGrace.length - 1].text, /bluish lips/);
});

// 9. Backend API Handlers Transparent Demo Fallback
test("API handlers degrade cleanly to transparent Demo Mode when SIGN_SPEAK_API_KEY is unset", async () => {
  delete process.env.SIGN_SPEAK_API_KEY;

  const rHealth = createMockRes();
  await healthHandler({ method: "GET", url: "/api/health", headers: {} }, rHealth);
  assert.equal(rHealth.statusCode, 200);
  assert.equal(rHealth.json().configured, false);

  const rTrans = createMockRes();
  await translateHandler(
    {
      method: "POST",
      url: "/api/translate",
      headers: {},
      body: { inputType: "url", url: "https://example.com/a.mp4" }
    },
    rTrans
  );
  assert.equal(rTrans.statusCode, 503);

  const rSpeech = createMockRes();
  await speechHandler(
    { method: "POST", url: "/api/speech", headers: {}, body: { input: "Hello nurse" } },
    rSpeech
  );
  assert.equal(rSpeech.statusCode, 503);

  const rAvatar = createMockRes();
  await avatarHandler(
    { method: "POST", url: "/api/avatar", headers: {}, body: { text: "Any allergies?" } },
    rAvatar
  );
  assert.equal(rAvatar.statusCode, 503);

  const rRt = createMockRes();
  await realtimeTokenHandler(
    { method: "POST", url: "/api/realtime-token", headers: {}, body: {} },
    rRt
  );
  assert.equal(rRt.statusCode, 503);
});
