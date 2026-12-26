// Automated verification suite for SignIntake MD (v1.4 Release)

import test from "node:test";
import assert from "node:assert/strict";

import {
  extractStructuredTriage,
  buildVttFromSegments
} from "../public/triage-extractor.js";
import {
  createRealtimeProtocolController,
  LOOPBACK_DISCLAIMER_LABEL,
  LOOPBACK_CLIP_PATH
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
test("v1.4 CDC Emergency Quartet triggers all 4 clinical red flags (both Sample 1 and qo9CbXNvNRw variants)", () => {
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
  assert.match(variantRes.chiefComplaint.value, /Respiratory Distress/i);
  assert.match(variantRes.chiefComplaint.value, /Chest Pain/i);
  assert.match(variantRes.chiefComplaint.value, /Altered Mental Status/i);
  assert.match(variantRes.chiefComplaint.value, /Cyanosis/i);
});

// 2. Expanded P0 High-Acuity Red Flags (Stroke FAST, Seizure/Syncope/Concussion, Anaphylaxis, Severe Bleeding)
test("v1.4 P0 emergency lexicon detects Stroke FAST, Seizure/Concussion, Airway Anaphylaxis, and Severe Bleeding", () => {
  const strokeRes = extractStructuredTriage(
    "Patient developed sudden face drooping, arm weakness, numbness, and slurred speech for 20 minutes.",
    null
  );
  assert.ok(strokeRes.redFlags.some((r) => /Stroke \/ Acute Neuro Deficit/i.test(r)));
  assert.match(strokeRes.durationOnset.value, /for 20 minutes/i);

  const traumaRes = extractStructuredTriage(
    "He hit his head, passed out, had a seizure, and was diagnosed with a concussion.",
    null
  );
  assert.ok(traumaRes.redFlags.some((r) => /Seizure \/ Syncope \/ Head Trauma/i.test(traumaRes.redFlags.join(" "))));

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
  // Ensure minor wound pattern did not falsely duplicate uncontrolled bleeding
  assert.ok(!/Open Wound \/ Minor Bleeding/i.test(bleedRes.chiefComplaint.value));
});

// 3. Expanded P1 Chief Complaints & P2 High-Risk Clinical Context (including fixed GI nausea/vomiting extraction)
test("v1.4 P1 & P2 lexicon extracts GI nausea/vomiting, ENT/ortho symptoms, and P2 pregnancy/chronic history without false red flags", () => {
  const giOnly = extractStructuredTriage(
    "I have been feeling nauseous with vomiting, diarrhea, and stomach aches since last night.",
    5
  );
  assert.equal(giOnly.redFlags.length, 0);
  assert.equal(giOnly.chiefComplaint.extracted, true);
  assert.match(giOnly.chiefComplaint.value, /GI Symptoms/i);
  assert.match(giOnly.bodyLocation.value, /Abdomen \/ Stomach/i);
  assert.match(giOnly.durationOnset.value, /since last night/i);

  const p1p2 = extractStructuredTriage(
    "I am pregnant and have asthma, diabetes, heart disease, and high blood pressure. Today I have a headache, sore throat, muscle aches, very tired, loss of smell, runny nose, and a sprained ankle.",
    4
  );
  assert.equal(p1p2.redFlags.length, 0);
  assert.equal(p1p2.clinicalContext.length, 5);
  assert.match(p1p2.chiefComplaint.value, /Headache \/ Migraine/i);
  assert.match(p1p2.chiefComplaint.value, /ENT \/ Upper Respiratory/i);
  assert.match(p1p2.chiefComplaint.value, /Body Aches \/ Fatigue/i);
  assert.match(p1p2.chiefComplaint.value, /Musculoskeletal Injury/i);
  assert.match(p1p2.chiefComplaint.value, /High-risk context:/i);
});

// 4. Clause-Level Coordinated Negation, Affirmative Reset, and Post-Position ASL Negation
test("v1.4 negation guardrail blocks coordinated list negations and post-position none/gone/resolved while preserving affirmative resets", () => {
  const coordinated =
    "Patient has a dry cough, but no fever, chest pain, shortness of breath, dizziness, numbness, seizures, or vomiting. Allergies: none. Headache: gone. Bleeding resolved.";
  const res = extractStructuredTriage(coordinated, null);

  assert.equal(res.redFlags.length, 0);
  assert.match(res.chiefComplaint.value, /^Cough \("dry cough"\)/);
  assert.ok(res.negatedFindings.length >= 9);
  assert.match(res.allergies.value, /None reported/i);

  // Affirmative reset inside same sentence must still trigger P0 red flag
  const affirmativeReset =
    "No fever, chills, or nausea, and patient has persistent pain in the chest.";
  const resetRes = extractStructuredTriage(affirmativeReset, null);
  assert.equal(resetRes.redFlags.length, 1);
  assert.match(resetRes.redFlags[0], /Chest Pain/i);
  assert.ok(resetRes.negatedFindings.some((n) => /fever/i.test(n)));
  assert.ok(resetRes.negatedFindings.some((n) => /gi symptoms/i.test(n)));
});

// 5. Sample 3 Zero-Symptom Control Check
test("v1.4 Sample 3 zero-symptom control clip raises zero red flags and zero hallucinated complaints", () => {
  const handwashing = PUBLIC_DOMAIN_ASL_SAMPLES[2].demoResult.text;
  const res = extractStructuredTriage(handwashing, null);

  assert.equal(res.redFlags.length, 0);
  assert.equal(res.chiefComplaint.extracted, false);
  assert.match(res.chiefComplaint.value, /tap an ASL Quick Prompt below/i);
  assert.equal(NURSE_QUICK_PROMPTS.length, 4);
  const vtt = buildVttFromSegments(PUBLIC_DOMAIN_ASL_SAMPLES[0].demoResult.segments);
  assert.match(vtt, /^WEBVTT/);
});

// 6. WebRTC Handshake & Loopback Self-Test Protocol State Machine
test("v1.4 WebRTC Loopback Self-Test state machine waits for session.admitted before slr.start and waits for slr.transcript.done after slr.stop", () => {
  assert.equal(
    LOOPBACK_DISCLAIMER_LABEL,
    "Loopback Self-Test · CDC Public Domain · Not a live camera"
  );
  assert.equal(LOOPBACK_CLIP_PATH, "/clips/cdc-emergency-redflags-28s.mp4");

  const sentPackets = [];
  let transportClosed = false;
  let admittedCallbackCount = 0;
  const transcriptUpdates = [];
  const stageLog = [];

  const controller = createRealtimeProtocolController({
    sourceMode: "loopback",
    sendJson: (pkt) => sentPackets.push(pkt),
    closeTransport: () => {
      transportClosed = true;
    },
    onStageChange: (st) => stageLog.push(st),
    onAdmitted: () => {
      admittedCallbackCount += 1;
    },
    onTranscriptUpdate: (upd) => transcriptUpdates.push(upd),
    setTimer: () => 101,
    clearTimer: () => {}
  });

  // Step A: DataChannel opens -> enters waiting_admission, MUST NOT send slr.start yet!
  controller.onDataChannelOpen();
  assert.equal(controller.getPhase(), "waiting_admission");
  assert.equal(sentPackets.length, 0);

  // Step B: Waiting room events arrive -> still MUST NOT send slr.start
  controller.onDataChannelMessage(JSON.stringify({ type: "session.created" }));
  controller.onDataChannelMessage(
    JSON.stringify({ type: "session.waiting", queue_position: 1 })
  );
  assert.equal(sentPackets.length, 0);
  assert.ok(stageLog.some((s) => /Queue #1/.test(s.detail)));

  // Step C: session.admitted arrives -> resets loopback video & sends slr.start
  controller.onDataChannelMessage(JSON.stringify({ type: "session.admitted" }));
  assert.equal(controller.getPhase(), "active_signing");
  assert.equal(admittedCallbackCount, 1);
  assert.deepEqual(sentPackets, [{ type: "slr.start" }]);

  // Step D: Interim delta arrives -> tagged as live_loopback (never disguised as live webcam)
  controller.onDataChannelMessage(
    JSON.stringify({
      type: "slr.transcript.delta",
      segments: [{ id: "s1", start: 0, end: 5, text: "difficulty breathing and chest pain" }]
    })
  );
  assert.equal(transcriptUpdates.length, 1);
  assert.equal(transcriptUpdates[0].provenance, "live_loopback");
  assert.equal(transcriptUpdates[0].isFinal, false);
  assert.match(transcriptUpdates[0].text, /difficulty breathing/);

  // Step E: Clip ends / Stop requested -> sends slr.stop, keeps transport OPEN waiting for slr.transcript.done
  controller.requestStop("28s CDC clip ended");
  assert.equal(controller.getPhase(), "stopping_awaiting_final");
  assert.deepEqual(sentPackets, [{ type: "slr.start" }, { type: "slr.stop" }]);
  assert.equal(transportClosed, false);

  // Step F: slr.transcript.done arrives -> locks final transcript & closes transport cleanly
  controller.onDataChannelMessage(
    JSON.stringify({
      type: "slr.transcript.done",
      text: "Emergency warning signs include difficulty breathing and persistent pain in the chest.",
      confidence: 0.94,
      segments: [
        {
          id: "s1",
          start: 0,
          end: 9.2,
          text: "Emergency warning signs include difficulty breathing and persistent pain in the chest."
        }
      ]
    })
  );
  assert.equal(controller.getPhase(), "completed");
  assert.equal(transportClosed, true);
  assert.equal(transcriptUpdates.length, 2);
  assert.equal(transcriptUpdates[1].isFinal, true);
  assert.equal(transcriptUpdates[1].provenance, "live_loopback");
});

test("v1.4 WebRTC state machine handles admission timeout, finalization timeout fallback, and fatal errors cleanly", () => {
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
  // Fire admission timeout callback
  const [admitFn] = timers.values();
  admitFn();
  assert.equal(ctrlTimeout.getPhase(), "error");
  assert.equal(closedA, true);
  assert.equal(errorsA[0].code, "admission_timeout");

  // Finalization grace timeout locks interim delta when done packet never arrives
  timers.clear();
  let closedB = false;
  const updatesB = [];
  const ctrlFinalize = createRealtimeProtocolController({
    sourceMode: "loopback",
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
    JSON.stringify({ type: "slr.transcript.delta", text: "bluish lips or face" })
  );
  ctrlFinalize.requestStop();
  assert.equal(closedB, false);
  for (const fn of timers.values()) fn();
  assert.equal(ctrlFinalize.getPhase(), "completed");
  assert.equal(closedB, true);
  assert.equal(updatesB[updatesB.length - 1].isFinal, true);
  assert.equal(updatesB[updatesB.length - 1].text, "bluish lips or face");
});

// 7. Backend API Handlers Transparent Demo Fallback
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
