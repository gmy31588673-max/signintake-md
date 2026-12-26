// Automated verification suite for SignIntake MD (v1.4.1 Release)

import test from "node:test";
import assert from "node:assert/strict";

import {
  extractStructuredTriage,
  buildVttFromSegments
} from "../public/triage-extractor.js";
import {
  createRealtimeProtocolController,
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
test("v1.4.1 CDC Emergency Quartet triggers all 4 clinical red flags (Sample 1 & qo9CbXNvNRw variants)", () => {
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
test("v1.4.1 P0 emergency lexicon detects Stroke FAST, Seizure/Concussion, Airway Anaphylaxis, and Severe Bleeding", () => {
  const strokeRes = extractStructuredTriage(
    "Patient developed sudden face drooping, arm weakness, numbness, and slurred speech for 20 minutes.",
    null
  );
  assert.ok(strokeRes.redFlags.some((r) => /Stroke \/ Acute Neuro Deficit/i.test(r)));

  const traumaRes = extractStructuredTriage(
    "He hit his head, passed out, had a seizure, and was diagnosed with a concussion.",
    null
  );
  assert.ok(
    traumaRes.redFlags.some((r) => /Seizure \/ Syncope \/ Head Trauma/i.test(r))
  );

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

// 3. Expanded P1 Chief Complaints (including out-of-sample stress headache + stomach ache) & P2 History
test("v1.4.1 P1 & P2 lexicon extracts headache + stomach ache / GI nausea-vomiting and P2 history with zero false red flags", () => {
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
test("v1.4.1 negation guardrail blocks coordinated list negations and post-position none/gone/resolved while preserving affirmative resets", () => {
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
test("v1.4.1 Sample 3 zero-symptom control clip raises zero red flags and zero hallucinated complaints", () => {
  const handwashing = PUBLIC_DOMAIN_ASL_SAMPLES[2].demoResult.text;
  const res = extractStructuredTriage(handwashing, null);

  assert.equal(res.redFlags.length, 0);
  assert.equal(res.chiefComplaint.extracted, false);
  assert.match(res.chiefComplaint.value, /tap an ASL Quick Prompt below/i);
  assert.equal(NURSE_QUICK_PROMPTS.length, 4);
  assert.match(buildVttFromSegments(PUBLIC_DOMAIN_ASL_SAMPLES[0].demoResult.segments), /^WEBVTT/);
});

// 6. v1.4.1 Loopback Clip Selector, Local Unseen File Guardrails (<=60s, <=25MB), and Credit Cost Estimator
test("v1.4.1 Loopback selector resolves Sample 1/2/3 and validates Local Unseen File size/duration fuses & cost estimates", () => {
  assert.equal(
    LOOPBACK_DISCLAIMER_CDC,
    "Loopback Self-Test · CDC Public Domain · Not a live camera"
  );
  assert.equal(
    LOOPBACK_DISCLAIMER_LOCAL,
    "Loopback Self-Test · Local Unseen File · Not a live camera"
  );
  assert.deepEqual(Object.keys(LOOPBACK_SOURCES), [
    "sample-1",
    "sample-2",
    "sample-3",
    "local-file"
  ]);

  // Built-in Sample 1, 2, 3 descriptors
  const s1 = resolveLoopbackSourceDescriptor({ sourceKey: "sample-1" });
  assert.equal(s1.ok, true);
  assert.equal(s1.clipPath, "/clips/cdc-emergency-redflags-28s.mp4");
  assert.equal(s1.durationSec, 28);
  assert.equal(s1.disclaimerLabel, LOOPBACK_DISCLAIMER_CDC);

  const s2 = resolveLoopbackSourceDescriptor({ sourceKey: "sample-2" });
  assert.equal(s2.ok, true);
  assert.equal(s2.clipPath, "/clips/cdc-symptom-care-18s.mp4");
  assert.equal(s2.durationSec, 18);

  const s3 = resolveLoopbackSourceDescriptor({ sourceKey: "sample-3" });
  assert.equal(s3.ok, true);
  assert.equal(s3.clipPath, "/clips/cdc-handwashing-15s.mp4");
  assert.equal(s3.durationSec, 15);

  // Missing local file blocked
  const missingLocal = resolveLoopbackSourceDescriptor({
    sourceKey: "local-file",
    localFile: null
  });
  assert.equal(missingLocal.ok, false);
  assert.equal(missingLocal.code, "missing_local_file");

  // Oversized local file (>25 MB) blocked
  const hugeLocal = resolveLoopbackSourceDescriptor({
    sourceKey: "local-file",
    localFile: { name: "long.mp4", size: MAX_LOOPBACK_FILE_BYTES + 1024, type: "video/mp4" }
  });
  assert.equal(hugeLocal.ok, false);
  assert.equal(hugeLocal.code, "file_too_large");

  // Over-60s local file blocked by duration fuse
  const longLocal = resolveLoopbackSourceDescriptor({
    sourceKey: "local-file",
    localFile: { name: "stress-90s.mp4", size: 4 * 1024 * 1024, type: "video/mp4" },
    detectedDurationSec: MAX_LOOPBACK_DURATION_SEC + 12.5
  });
  assert.equal(longLocal.ok, false);
  assert.equal(longLocal.code, "duration_exceeded");

  // Valid 22s local unseen file passes with Local Unseen File disclaimer & provenance
  const validLocal = resolveLoopbackSourceDescriptor({
    sourceKey: "local-file",
    localFile: { name: "stress-headache-22s.mp4", size: 3.2 * 1024 * 1024, type: "video/mp4" },
    detectedDurationSec: 22
  });
  assert.equal(validLocal.ok, true);
  assert.equal(validLocal.isLocalFile, true);
  assert.equal(validLocal.disclaimerLabel, LOOPBACK_DISCLAIMER_LOCAL);
  assert.equal(validLocal.provenance, "live_loopback_local");

  // Cost estimator accuracy (glimpse upgrades to glance @ $0.25/min; gaze @ $0.60/min)
  const estGlance = estimateRealtimeWebRtcCost(30, "iris.5.glimpse");
  assert.equal(estGlance.effectiveModel, "iris.5.glance");
  assert.equal(estGlance.usdFormatted, "0.13");
  assert.equal(estGlance.creditsFormatted, "0.50");

  const estGaze = estimateRealtimeWebRtcCost(28, "iris.5.gaze");
  assert.equal(estGaze.effectiveModel, "iris.5.gaze");
  assert.equal(estGaze.usdFormatted, "0.28");
  assert.equal(estGaze.creditsFormatted, "1.12");
});

// 7. WebRTC Handshake & Local Unseen File Loopback State Machine
test("v1.4.1 WebRTC state machine enforces session.admitted before slr.start, tags Local Unseen File provenance, and awaits slr.transcript.done", () => {
  const sentPackets = [];
  let transportClosed = false;
  let admittedCallbackCount = 0;
  const transcriptUpdates = [];

  const controller = createRealtimeProtocolController({
    sourceMode: "loopback_local",
    sendJson: (pkt) => sentPackets.push(pkt),
    closeTransport: () => {
      transportClosed = true;
    },
    onAdmitted: () => {
      admittedCallbackCount += 1;
    },
    onTranscriptUpdate: (upd) => transcriptUpdates.push(upd),
    setTimer: () => 201,
    clearTimer: () => {}
  });

  assert.equal(controller.getDisclaimerLabel(), LOOPBACK_DISCLAIMER_LOCAL);
  assert.equal(controller.getProvenance(), "live_loopback_local");

  controller.onDataChannelOpen();
  controller.onDataChannelMessage(JSON.stringify({ type: "session.waiting", queue_position: 1 }));
  assert.equal(sentPackets.length, 0);

  controller.onDataChannelMessage(JSON.stringify({ type: "session.admitted" }));
  assert.equal(admittedCallbackCount, 1);
  assert.deepEqual(sentPackets, [{ type: "slr.start" }]);

  controller.onDataChannelMessage(
    JSON.stringify({
      type: "slr.transcript.delta",
      text: "Stress can cause headaches and stomach aches."
    })
  );
  assert.equal(transcriptUpdates[0].provenance, "live_loopback_local");
  assert.equal(transcriptUpdates[0].disclaimerLabel, LOOPBACK_DISCLAIMER_LOCAL);

  controller.requestStop("Local clip ended");
  assert.equal(transportClosed, false);
  assert.deepEqual(sentPackets, [{ type: "slr.start" }, { type: "slr.stop" }]);

  controller.onDataChannelMessage(
    JSON.stringify({
      type: "slr.transcript.done",
      text: "Stress and anxiety can cause headaches and stomach aches.",
      confidence: 0.92
    })
  );
  assert.equal(controller.getPhase(), "completed");
  assert.equal(transportClosed, true);
  assert.equal(transcriptUpdates[1].isFinal, true);
  assert.equal(transcriptUpdates[1].provenance, "live_loopback_local");
});

// 8. Timeout & Error Handling in WebRTC State Machine
test("v1.4.1 WebRTC state machine handles 20s admission timeout, 5s finalization timeout fallback, and fatal errors", () => {
  const timers = new Map();
  let nextId = 1;
  let closedA = false;
  const errorsA = [];

  const ctrlTimeout = createRealtimeProtocolController({
    sourceMode: "camera",
    sendJson: () => {},
    closeTransport: () => {
      closedA = true;
    },
    onError: (e) => errorsA.push(e),
    setTimer: (fn) => {
      const id = nextId++;
      timers.set(id, fn);
      return id;
    },
    clearTimer: (id) => timers.delete(id)
  });

  ctrlTimeout.onDataChannelOpen();
  const [admitFn] = timers.values();
  admitFn();
  assert.equal(ctrlTimeout.getPhase(), "error");
  assert.equal(closedA, true);
  assert.equal(errorsA[0].code, "admission_timeout");

  timers.clear();
  let closedB = false;
  const updatesB = [];
  const ctrlFinalize = createRealtimeProtocolController({
    sourceMode: "loopback_local",
    sendJson: () => {},
    closeTransport: () => {
      closedB = true;
    },
    onTranscriptUpdate: (u) => updatesB.push(u),
    setTimer: (fn) => {
      const id = nextId++;
      timers.set(id, fn);
      return id;
    },
    clearTimer: (id) => timers.delete(id)
  });

  ctrlFinalize.onDataChannelOpen();
  ctrlFinalize.onDataChannelMessage(JSON.stringify({ type: "session.admitted" }));
  ctrlFinalize.onDataChannelMessage(
    JSON.stringify({ type: "slr.transcript.delta", text: "headache and stomach ache" })
  );
  ctrlFinalize.requestStop();
  assert.equal(closedB, false);
  for (const fn of timers.values()) fn();
  assert.equal(ctrlFinalize.getPhase(), "completed");
  assert.equal(closedB, true);
  assert.equal(updatesB[updatesB.length - 1].isFinal, true);
  assert.equal(updatesB[updatesB.length - 1].provenance, "live_loopback_local");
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
