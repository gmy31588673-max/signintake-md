// Automated verification suite for SignIntake MD (v1.4.5 Continuous Multi-Sentence Mode, 1.2s Tail Drain & Preroll Fix)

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
  buildRealtimeTokenRequestPayload,
  inspectVideoElementVisibility,
  captureVideoElementStream,
  prepareLoopbackMediaStream,
  configurePeerMediaTransceivers,
  summarizeSdpMediaSections,
  collectMediaPipelineDiagnostics,
  readOutboundVideoStats,
  createOutboundFramesWatchdog,
  LOOPBACK_SOURCES,
  LOOPBACK_DISCLAIMER_CDC,
  LOOPBACK_DISCLAIMER_LOCAL,
  MAX_LOOPBACK_DURATION_SEC,
  MAX_LOOPBACK_FILE_BYTES,
  DEFAULT_REALTIME_MODEL,
  DEFAULT_LOOPBACK_CONTINUOUS,
  DEFAULT_TAIL_DRAIN_MS,
  DEFAULT_PREROLL_FRAMES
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

function createMockVideoElement({
  duration = 28,
  videoWidth = 640,
  videoHeight = 360,
  rectWidth = 640,
  rectHeight = 360,
  cssDisplay = "block"
} = {}) {
  let currentTimeVal = 0;
  let seekWriteCount = 0;
  let playCalls = 0;
  let pauseCalls = 0;
  let captureCalls = 0;
  let paused = true;
  const callHistory = [];
  const listeners = new Map();

  const video = {
    src: "",
    srcObject: null,
    controls: false,
    muted: false,
    loop: false,
    playsInline: false,
    preload: "metadata",
    playbackRate: 1.0,
    readyState: 4,
    duration,
    videoWidth,
    videoHeight,
    clientWidth: rectWidth,
    clientHeight: rectHeight,
    ended: false,
    _cssDisplay: cssDisplay,
    getBoundingClientRect() {
      return { width: rectWidth, height: rectHeight };
    },
    get paused() {
      return paused;
    },
    get currentTime() {
      return currentTimeVal;
    },
    set currentTime(v) {
      seekWriteCount += 1;
      currentTimeVal = v;
    },
    advanceClock(deltaSec) {
      if (!paused) {
        currentTimeVal = Number((currentTimeVal + deltaSec * this.playbackRate).toFixed(3));
      }
    },
    load() {
      callHistory.push("load");
      paused = true;
      currentTimeVal = 0;
    },
    pause() {
      callHistory.push("pause");
      pauseCalls += 1;
      paused = true;
    },
    async play() {
      callHistory.push("play");
      playCalls += 1;
      paused = false;
      currentTimeVal = Number((currentTimeVal + 0.033).toFixed(3));
    },
    captureStream(fps) {
      callHistory.push("captureStream");
      captureCalls += 1;
      const track = {
        id: `vid_track_${captureCalls}_fps${fps}`,
        kind: "video",
        readyState: "live",
        muted: paused,
        enabled: true,
        capturedWhilePlaying: !paused,
        stop() {
          this.readyState = "ended";
        }
      };
      return {
        id: `stream_${captureCalls}`,
        getAudioTracks: () => [],
        getVideoTracks: () => [track],
        getTracks: () => [track]
      };
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = listeners.get(type) || [];
      listeners.set(
        type,
        arr.filter((f) => f !== fn)
      );
    },
    _stats: () => ({
      seekWriteCount,
      playCalls,
      pauseCalls,
      captureCalls,
      callHistory: [...callHistory]
    })
  };

  return video;
}

// 1. CDC Emergency Quartet
test("v1.4.5 CDC Emergency Quartet triggers all 4 clinical red flags (Sample 1 & qo9CbXNvNRw variants)", () => {
  const sample1Res = extractStructuredTriage(PUBLIC_DOMAIN_ASL_SAMPLES[0].demoResult.text, 8);
  assert.equal(sample1Res.redFlags.length, 4);
  assert.match(sample1Res.chiefComplaint.value, /Respiratory Distress/i);
  assert.match(sample1Res.chiefComplaint.value, /Chest Pain/i);
  assert.match(sample1Res.chiefComplaint.value, /Altered Mental Status/i);
  assert.match(sample1Res.chiefComplaint.value, /Cyanosis/i);

  const variantText =
    "Seek emergency care for trouble breathing, on-going pain or pressure in the chest, difficulty thinking or hard time staying awake, and if lips or face look blue.";
  const variantRes = extractStructuredTriage(variantText, null);
  assert.equal(variantRes.redFlags.length, 4);
});

// 2. Expanded P0 High-Acuity Red Flags
test("v1.4.5 P0 emergency lexicon detects Stroke FAST, Seizure/Concussion, Airway Anaphylaxis, and Severe Bleeding", () => {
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

  const bleedRes = extractStructuredTriage(
    "Patient has uncontrolled bleeding and is coughing up blood.",
    null
  );
  assert.ok(bleedRes.redFlags.some((r) => /Severe \/ Internal Bleeding/i.test(r)));
});

// 3. Expanded P1 Chief Complaints (Stress/Anxiety -> Headache + Stomach Ache) & P2 History
test("v1.4.5 P1 & P2 lexicon extracts multi-sentence stress/anxiety headache + stomach ache with zero false red flags", () => {
  const stressMultiSentence = extractStructuredTriage(
    "This is a time when adults and children may feel anxious, angry, sad, or overwhelmed. How can you help? Stress can cause headaches and stomach aches.",
    4
  );
  assert.equal(stressMultiSentence.redFlags.length, 0);
  assert.equal(stressMultiSentence.chiefComplaint.extracted, true);
  assert.match(stressMultiSentence.chiefComplaint.value, /Headache \/ Migraine/i);
  assert.match(stressMultiSentence.chiefComplaint.value, /GI Symptoms/i);

  const p1p2 = extractStructuredTriage(
    "I am pregnant and have asthma, diabetes, heart disease, and high blood pressure. Today I have a sore throat, muscle aches, very tired, loss of smell, runny nose, and a sprained ankle.",
    3
  );
  assert.equal(p1p2.redFlags.length, 0);
  assert.equal(p1p2.clinicalContext.length, 5);
});

// 4. Clause-Level Coordinated Negation & Post-Position ASL Negation
test("v1.4.5 negation guardrail blocks coordinated list negations and post-position none/gone/resolved while preserving affirmative resets", () => {
  const coordinated =
    "Patient has a dry cough, but no fever, chest pain, shortness of breath, dizziness, numbness, seizures, or vomiting. Allergies: none. Headache: gone. Bleeding resolved.";
  const res = extractStructuredTriage(coordinated, null);
  assert.equal(res.redFlags.length, 0);
  assert.ok(res.negatedFindings.length >= 9);

  const resetRes = extractStructuredTriage(
    "No fever, chills, or nausea, and patient has persistent pain in the chest.",
    null
  );
  assert.equal(resetRes.redFlags.length, 1);
});

// 5. Sample 3 Zero-Symptom Control Check
test("v1.4.5 Sample 3 zero-symptom control clip raises zero red flags and zero hallucinated complaints", () => {
  const handwashing = PUBLIC_DOMAIN_ASL_SAMPLES[2].demoResult.text;
  const res = extractStructuredTriage(handwashing, null);
  assert.equal(res.redFlags.length, 0);
  assert.equal(res.chiefComplaint.extracted, false);
  assert.equal(NURSE_QUICK_PROMPTS.length, 4);
  assert.match(buildVttFromSegments(PUBLIC_DOMAIN_ASL_SAMPLES[0].demoResult.segments), /^WEBVTT/);
});

// 6. Loopback Clip Selector & Guardrails
test("v1.4.5 Loopback selector resolves Sample 1/2/3 and validates Local Unseen File size/duration fuses & cost estimates", () => {
  assert.deepEqual(Object.keys(LOOPBACK_SOURCES), [
    "sample-1",
    "sample-2",
    "sample-3",
    "local-file"
  ]);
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

  const estGaze = estimateRealtimeWebRtcCost(28, "iris.5.gaze");
  assert.equal(estGaze.usdFormatted, "0.28");
});

// 7. NEW v1.4.5 Test: Continuous Mode Token Request Payload + Backend `Sign-Speak-Beta: slr-continuous` End-to-End Verification
test("v1.4.5 defaults to iris.5.gaze + continuous:true, upgrades glimpse->glance, and backend /api/realtime-token sends Sign-Speak-Beta: slr-continuous header", async () => {
  assert.equal(DEFAULT_REALTIME_MODEL, "iris.5.gaze");
  assert.equal(DEFAULT_LOOPBACK_CONTINUOUS, true);

  // Default token payload: iris.5.gaze + continuous: true + fps: 30
  const defPayload = buildRealtimeTokenRequestPayload();
  assert.deepEqual(defPayload, {
    model: "iris.5.gaze",
    fps: 30,
    continuous: true
  });

  // Guardrail: iris.5.glimpse is automatically upgraded to iris.5.glance so continuous: true never 400s
  const upgradedPayload = buildRealtimeTokenRequestPayload({
    requestedModel: "iris.5.glimpse",
    continuous: true
  });
  assert.equal(upgradedPayload.model, "iris.5.glance");
  assert.equal(upgradedPayload.continuous, true);

  // Verify untouched backend `api/realtime-token.js` forwards `Sign-Speak-Beta: slr-continuous` and `session.slr.continuous = true`
  const origFetch = globalThis.fetch;
  const origKey = process.env.SIGN_SPEAK_API_KEY;
  let capturedUrl = null;
  let capturedHeaders = null;
  let capturedBody = null;

  process.env.SIGN_SPEAK_API_KEY = "s8k_sk_unit_test_mock_only";
  globalThis.fetch = async (url, opts) => {
    capturedUrl = url;
    capturedHeaders = opts.headers;
    capturedBody = JSON.parse(opts.body);
    return {
      ok: true,
      status: 200,
      headers: { get: () => "application/json" },
      text: async () =>
        JSON.stringify({
          object: "realtime.client_secret",
          client_secret: { value: "s8k_cs_mock123", expires_at: 1999999999 },
          session: capturedBody.session,
          ice_servers: []
        })
    };
  };

  try {
    const mockRes = createMockRes();
    await realtimeTokenHandler(
      {
        method: "POST",
        url: "/api/realtime-token",
        headers: { "x-forwarded-for": "127.0.0.77" },
        body: defPayload
      },
      mockRes
    );
    assert.equal(mockRes.statusCode, 200);
    assert.match(capturedUrl, /\/v1\/realtime\/client_secrets$/);
    assert.equal(capturedHeaders["Sign-Speak-Beta"], "slr-continuous");
    assert.equal(capturedBody.session.slr.model, "iris.5.gaze");
    assert.equal(capturedBody.session.slr.continuous, true);
    assert.equal(capturedBody.session.slr.interim.model, "iris.5.glimpse");
    assert.equal(capturedBody.session.slr.fps, 30);
  } finally {
    globalThis.fetch = origFetch;
    if (origKey === undefined) delete process.env.SIGN_SPEAK_API_KEY;
    else process.env.SIGN_SPEAK_API_KEY = origKey;
  }
});

// 8. NEW v1.4.5 Test: `slr.start` sends `preroll_frames: 30` + unique top-level `event_id` while `slr.stop` sends strictly `["event_id", "type"]`
test("v1.4.5 slr.start carries top-level unique event_id and preroll_frames:30 while slr.stop carries unique event_id and handles multi-segment continuous deltas", () => {
  assert.equal(DEFAULT_PREROLL_FRAMES, 30);
  const sentPackets = [];
  const updates = [];
  let closed = false;

  const controller = createRealtimeProtocolController({
    sourceMode: "loopback_local",
    sendJson: (p) => sentPackets.push(p),
    closeTransport: () => {
      closed = true;
    },
    onTranscriptUpdate: (u) => updates.push(u),
    setTimer: () => 1,
    clearTimer: () => {}
  });

  controller.onDataChannelOpen();
  controller.onDataChannelMessage(JSON.stringify({ type: "session.admitted" }));

  assert.equal(sentPackets.length, 1);
  assert.deepEqual(Object.keys(sentPackets[0]).sort(), ["event_id", "preroll_frames", "type"]);
  assert.equal(sentPackets[0].type, "slr.start");
  assert.equal(sentPackets[0].preroll_frames, 30);
  assert.ok(sentPackets[0].event_id.length >= 12);

  // Simulate Continuous Mode multi-phrase deltas (`final` + `tentative` segments)
  controller.onDataChannelMessage(
    JSON.stringify({
      type: "slr.transcript.delta",
      item_id: "item_cont_1",
      model: "iris.5.gaze",
      text: "This is a time when adults and children may feel anxious, angry, sad, or overwhelmed. How can you help?",
      segments: [
        {
          id: "seg_1",
          start: 0.0,
          end: 11.4,
          status: "final",
          text: "This is a time when adults and children may feel anxious, angry, sad, or overwhelmed."
        },
        {
          id: "seg_2",
          start: 12.1,
          end: 15.6,
          status: "final",
          text: "How can you help?"
        },
        {
          id: "seg_3",
          start: 16.0,
          end: 21.8,
          status: "tentative",
          text: "Stress can cause headaches and stomach aches."
        }
      ]
    })
  );
  // Multi-segment safeguard ensures seg_3 is never lost even if partial text lagged
  assert.match(updates[0].text, /headaches and stomach aches/i);

  controller.requestStop("done");
  assert.equal(sentPackets.length, 2);
  assert.deepEqual(Object.keys(sentPackets[1]).sort(), ["event_id", "type"]);
  assert.equal(sentPackets[1].type, "slr.stop");
  assert.notEqual(sentPackets[0].event_id, sentPackets[1].event_id);

  controller.onDataChannelMessage(
    JSON.stringify({
      type: "slr.transcript.done",
      item_id: "item_cont_1",
      model: "iris.5.gaze",
      confidence: 0.91,
      text: "This is a time when adults and children may feel anxious, angry, sad, or overwhelmed. How can you help? Stress can cause headaches and stomach aches."
    })
  );
  assert.equal(controller.getPhase(), "completed");
  assert.equal(closed, true);
});

// 9. NEW v1.4.5 Test: 1.2s (`1200ms`) `ended` Tail Drain Before `slr.stop` + Single-Stop Idempotency Under Manual Stop / Source Switch / Quota Timeout
test("v1.4.5 scheduleTailDrainStop waits 1200ms after ended before sending slr.stop and guarantees single-stop idempotency on manual stop, source switch, or timeout", () => {
  assert.equal(DEFAULT_TAIL_DRAIN_MS, 1200);

  // Case A: Normal 1200ms tail drain waits full 1200ms before emitting slr.stop once
  const timersA = new Map();
  let nextTimerId = 1;
  const sentA = [];
  let stopCaptureCallsA = 0;

  const ctrlA = createRealtimeProtocolController({
    sourceMode: "loopback_local",
    sendJson: (p) => sentA.push(p),
    closeTransport: () => {},
    onStopCapture: () => {
      stopCaptureCallsA += 1;
    },
    setTimer: (fn, ms) => {
      const id = nextTimerId++;
      timersA.set(id, { fn, ms });
      return id;
    },
    clearTimer: (id) => timersA.delete(id)
  });

  ctrlA.onDataChannelOpen();
  ctrlA.onDataChannelMessage(JSON.stringify({ type: "session.admitted" }));
  assert.equal(sentA.length, 1); // slr.start

  // Clip ends -> enters draining_tail for 1200ms, does NOT send slr.stop immediately!
  const scheduled = ctrlA.scheduleTailDrainStop();
  assert.equal(scheduled, true);
  assert.equal(ctrlA.getPhase(), "draining_tail");
  assert.equal(sentA.length, 1); // still only slr.start!
  assert.equal(stopCaptureCallsA, 0);

  // Duplicate `ended` event during drain is ignored
  assert.equal(ctrlA.scheduleTailDrainStop(), false);

  // Find the 1200ms timer and fire it
  const drainEntry = [...timersA.entries()].find(([, v]) => v.ms === 1200);
  assert.ok(drainEntry, "1200ms tail drain timer must be scheduled");
  drainEntry[1].fn();

  assert.equal(ctrlA.getPhase(), "stopping_awaiting_final");
  assert.equal(ctrlA.getStopSentCount(), 1);
  assert.equal(stopCaptureCallsA, 1);
  assert.equal(sentA.length, 2);
  assert.equal(sentA[1].type, "slr.stop");

  // Case B: User clicks Manual Stop (or 60s quota cap fires) AT +400ms mid-drain -> sends slr.stop immediately ONCE, and stale timer CANNOT re-send!
  const timersB = new Map();
  const sentB = [];
  const ctrlB = createRealtimeProtocolController({
    sourceMode: "loopback",
    sendJson: (p) => sentB.push(p),
    closeTransport: () => {},
    setTimer: (fn, ms) => {
      const id = nextTimerId++;
      timersB.set(id, { fn, ms });
      return id;
    },
    clearTimer: (id) => timersB.delete(id)
  });

  ctrlB.onDataChannelOpen();
  ctrlB.onDataChannelMessage(JSON.stringify({ type: "session.admitted" }));
  ctrlB.scheduleTailDrainStop(1200);
  const drainCallbacksSnapshot = [...timersB.values()].filter((t) => t.ms === 1200);
  assert.equal(drainCallbacksSnapshot.length, 1);

  // Manual stop mid-drain:
  ctrlB.requestStop("Manual stop mid-drain");
  assert.equal(ctrlB.getStopSentCount(), 1);
  assert.equal(sentB.filter((p) => p.type === "slr.stop").length, 1);
  assert.equal([...timersB.values()].filter((t) => t.ms === 1200).length, 0, "drain timer cleared");

  // Even if stale timer callback somehow executed, stopSentCount latch blocks a 2nd slr.stop!
  drainCallbacksSnapshot[0].fn();
  assert.equal(ctrlB.getStopSentCount(), 1);
  assert.equal(sentB.filter((p) => p.type === "slr.stop").length, 1);

  // Case C: User switches clip source (`forceAbort`) mid-drain -> cancels drain timer cleanly without sending slr.stop
  const timersC = new Map();
  const sentC = [];
  let transportClosedC = false;
  const ctrlC = createRealtimeProtocolController({
    sourceMode: "loopback",
    sendJson: (p) => sentC.push(p),
    closeTransport: () => {
      transportClosedC = true;
    },
    setTimer: (fn, ms) => {
      const id = nextTimerId++;
      timersC.set(id, { fn, ms });
      return id;
    },
    clearTimer: (id) => timersC.delete(id)
  });

  ctrlC.onDataChannelOpen();
  ctrlC.onDataChannelMessage(JSON.stringify({ type: "session.admitted" }));
  ctrlC.scheduleTailDrainStop(1200);
  ctrlC.forceAbort("Switched loopback source");
  assert.equal(transportClosedC, true);
  assert.equal(timersC.size, 0);
  assert.equal(sentC.filter((p) => p.type === "slr.stop").length, 0);
});

// 10. Secret Redaction
test("v1.4.5 diagnostics logger scrubs all s8k_sk_ / s8k_cs_ / Bearer secrets", () => {
  const clean = redactSecretsInDiagText(
    "s8k_sk_SECRET123 and s8k_cs_CLIENT456 Bearer s8k_cs_CLIENT456"
  );
  assert.ok(!clean.includes("s8k_sk_"));
  assert.ok(!clean.includes("s8k_cs_"));
  assert.match(clean, /\[REDACTED_TOKEN\]/);
});

// 11. Preserved v1.4.4 Invariant: Video Visibility & `await video.play()` BEFORE `video.captureStream(30)`
test("v1.4.5 preserves v1.4.4 video visibility check and executes video.play() BEFORE video.captureStream(30) with zero seek", async () => {
  const zeroSizeVideo = createMockVideoElement({ rectWidth: 0, rectHeight: 0 });
  assert.equal(inspectVideoElementVisibility(zeroSizeVideo).visible, false);

  const displayNoneVideo = createMockVideoElement({ rectWidth: 640, rectHeight: 360, cssDisplay: "none" });
  assert.equal(inspectVideoElementVisibility(displayNoneVideo).visible, false);

  const visibleVideo = createMockVideoElement({
    duration: 28,
    videoWidth: 640,
    videoHeight: 360,
    rectWidth: 640,
    rectHeight: 360
  });
  const prep = await prepareLoopbackMediaStream(
    visibleVideo,
    resolveLoopbackSourceDescriptor({ sourceKey: "sample-1" }),
    { checkAssetFn: async () => true }
  );

  const history = visibleVideo._stats().callHistory;
  const playIdx = history.lastIndexOf("play");
  const captureIdx = history.lastIndexOf("captureStream");
  assert.ok(playIdx !== -1 && captureIdx !== -1 && playIdx < captureIdx, "play() MUST run before captureStream(30)");
  assert.equal(prep.videoTrack.capturedWhilePlaying, true);
  assert.equal(prep.videoTrack.muted, false);
  assert.equal(visibleVideo.paused, false);
  assert.equal(visibleVideo._stats().seekWriteCount, 0);
});

// 12. Preserved v1.4.4 Invariant: `pc.addTransceiver("audio")` BEFORE `m=video` (`sendonly` + active encodings)
test("v1.4.5 preserves v1.4.4 audio-before-video SDP transceiver order, direction=sendonly, and active encodings", async () => {
  const operations = [];
  const transceivers = [];
  const senders = [];

  const mockPc = {
    addTransceiver(kind) {
      operations.push(`addTransceiver:${kind}`);
      const tr = {
        mid: String(transceivers.length),
        direction: "sendrecv",
        currentDirection: null,
        sender: { track: null },
        receiver: { track: { kind } }
      };
      transceivers.push(tr);
      return tr;
    },
    addTrack(track) {
      operations.push(`addTrack:${track.kind}`);
      const sender = {
        track,
        _params: { encodings: [{ active: false }] },
        getParameters() {
          return this._params;
        },
        async setParameters(next) {
          this._params = next;
        }
      };
      senders.push(sender);
      const tr = {
        mid: String(transceivers.length),
        direction: "sendrecv",
        currentDirection: "sendonly",
        sender,
        receiver: { track: { kind: track.kind } }
      };
      transceivers.push(tr);
      return sender;
    },
    getSenders: () => senders,
    getTransceivers: () => transceivers
  };

  const mockTrack = { id: "track_v", kind: "video", readyState: "live", muted: false, enabled: false };
  const { sender, videoTransceiver } = await configurePeerMediaTransceivers(
    mockPc,
    { getAudioTracks: () => [], getVideoTracks: () => [mockTrack] },
    () => {},
    { videoDirection: "sendonly" }
  );

  assert.deepEqual(operations, ["addTransceiver:audio", "addTrack:video"]);
  assert.equal(videoTransceiver.direction, "sendonly");
  assert.equal(sender.getParameters().encodings[0].active, true);

  const sampleSdp = [
    "v=0",
    "m=audio 9 UDP/TLS/RTP/SAVPF 111",
    "a=mid:0",
    "a=sendrecv",
    "m=video 9 UDP/TLS/RTP/SAVPF 96 102",
    "a=mid:1",
    "a=sendonly",
    "a=rtpmap:96 VP8/90000",
    "a=rtpmap:102 H264/90000"
  ].join("\r\n");
  const parsed = summarizeSdpMediaSections(sampleSdp);
  assert.equal(parsed.hasAudioFirstVideoSecond, true);
  assert.deepEqual(parsed.videoCodecs, ["VP8", "H264"]);
});

// 13. Preserved v1.4.4 Invariant: Multi-Entry `outbound-rtp` Enumeration & Pipeline Probe
test("v1.4.5 preserves per-entry outbound-rtp enumeration without false-zeroing on audio mid=0 and tracks currentTime delta", async () => {
  const mockPc = {
    getTransceivers: () => [
      { mid: "0", direction: "sendrecv", currentDirection: "inactive", receiver: { track: { kind: "audio" } } },
      { mid: "1", direction: "sendonly", currentDirection: "sendonly", sender: { track: { kind: "video" } } }
    ],
    async getStats() {
      return new Map([
        ["a0", { id: "a0", type: "outbound-rtp", mid: "0", kind: "audio", packetsSent: 0, bytesSent: 0 }],
        ["v1", { id: "v1", type: "outbound-rtp", mid: "1", kind: "video", framesEncoded: 849, framesSent: 849, packetsSent: 2400, bytesSent: 3100000, frameWidth: 640, frameHeight: 360 }]
      ]);
    }
  };

  const snap = await readOutboundVideoStats(mockPc);
  assert.equal(snap.allOutboundReports.length, 2);
  assert.equal(snap.framesSent, 849);

  const vid = createMockVideoElement({ duration: 28 });
  await vid.play();
  const { videoTrack } = captureVideoElementStream(vid, 30);
  const t0 = vid.currentTime;
  vid.advanceClock(1.5);
  const probe = collectMediaPipelineDiagnostics({
    video: vid,
    track: videoTrack,
    sender: { track: videoTrack },
    pc: mockPc,
    prevVideoTime: t0
  });
  assert.ok(probe.timeDelta > 1.4);
});

// 14. Preserved v1.4.4 Invariant: 3s Watchdog `replaceTrack` Auto-Recovery
test("v1.4.5 preserves 3s framesSent=0 replaceTrack() recovery", async () => {
  let frames = 0;
  const sender = {
    track: { id: "t0", readyState: "live", muted: true, enabled: true },
    async replaceTrack(nt) {
      this.track = nt;
      frames = 75;
    }
  };
  const pc = {
    getTransceivers: () => [],
    async getStats() {
      return new Map([
        ["v1", { id: "v1", type: "outbound-rtp", mid: "1", kind: "video", framesEncoded: frames, framesSent: frames, bytesSent: frames * 3800 }]
      ]);
    }
  };
  const wd = createOutboundFramesWatchdog({
    pc,
    sender,
    recaptureTrack: async () => ({
      videoTrack: { id: "fresh", readyState: "live", muted: false, enabled: true }
    }),
    setTimer: () => 1,
    clearTimer: () => {},
    setTick: () => 2,
    clearTick: () => {}
  });

  await wd.runThreeSecondCheck();
  await wd.runPostReplaceVerification();
  assert.equal(wd.getState().recoveredAfterReplace, true);
  wd.stop();
});

// 15. Backend API Handlers Transparent Demo Fallback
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
