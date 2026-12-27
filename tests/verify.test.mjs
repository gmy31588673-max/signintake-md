// Automated verification suite for SignIntake MD (v1.4.7 Triage Extractor Live Red-Flag Quartet & Continuous WebRTC)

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
  applyVideoSenderEncodingPolicy,
  readOutboundVideoStats,
  createBandwidthDegradationMonitor,
  createOutboundFramesWatchdog,
  LOOPBACK_SOURCES,
  VIDEO_ENCODING_PROFILES,
  DEFAULT_DEGRADATION_PREFERENCE,
  DEFAULT_VIDEO_CONTENT_HINT,
  DEFAULT_VIDEO_MAX_BITRATE_BPS,
  STAGE1_CLAMP_MAX_BITRATE_BPS,
  RETRY_VIDEO_MAX_BITRATE_BPS,
  MAX_BANDWIDTH_AUTO_RETRIES,
  PRE_ADMISSION_PLAYBACK_RATE,
  ADMITTED_REWIND_THRESHOLD_SEC,
  SDP_BITRATE_HINTS_900K,
  applyVideoBitrateHintsToSdp,
  isStableVideoProfileEnabled,
  resolveRealtimeTargetFps,
  LOOPBACK_DISCLAIMER_CDC,
  LOOPBACK_DISCLAIMER_LOCAL,
  MAX_LOOPBACK_DURATION_SEC,
  MAX_LOOPBACK_FILE_BYTES,
  DEFAULT_REALTIME_MODEL,
  DEFAULT_REALTIME_FPS,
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

// 1. CDC Emergency Reference Texts (Sample 1 offline fallback & qo9CbXNvNRw variants with separated confusion + wake deficit)
test("v1.4.7 CDC Emergency Reference texts extract all distinct red flags without double-counting chest pain", () => {
  const sample1Res = extractStructuredTriage(PUBLIC_DOMAIN_ASL_SAMPLES[0].demoResult.text, 8);
  assert.equal(sample1Res.redFlags.length, 5);
  assert.match(sample1Res.chiefComplaint.value, /Respiratory Distress/i);
  assert.match(sample1Res.chiefComplaint.value, /Chest Pain \/ Thoracic Pressure/i);
  assert.ok(!sample1Res.redFlags.some((r) => /^Persistent Pressure or Pain \(/i.test(r)), "Chest pain must not double-trigger generic pressure/pain");
  assert.match(sample1Res.chiefComplaint.value, /Altered Mental Status \/ Confusion/i);
  assert.match(sample1Res.chiefComplaint.value, /Difficulty Waking \/ Inability to Stay Awake/i);
  assert.match(sample1Res.chiefComplaint.value, /Cyanosis/i);

  const variantText =
    "Seek emergency care for trouble breathing, on-going pain or pressure in the chest, difficulty thinking or hard time staying awake, and if lips or face look blue.";
  const variantRes = extractStructuredTriage(variantText, null);
  assert.equal(variantRes.redFlags.length, 5);
});

// 2. Expanded P0 High-Acuity Red Flags
test("v1.4.7 P0 emergency lexicon detects Stroke FAST, Seizure/Concussion, Airway Anaphylaxis, and Severe Bleeding", () => {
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
test("v1.4.7 P1 & P2 lexicon extracts multi-sentence stress/anxiety headache + stomach ache with zero false red flags", () => {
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
test("v1.4.7 negation guardrail blocks coordinated list negations and post-position none/gone/resolved while preserving affirmative resets", () => {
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
  assert.match(resetRes.redFlags[0], /Chest Pain \/ Thoracic Pressure/i);
});

// 5. Sample 3 Zero-Symptom Control Check
test("v1.4.7 Sample 3 zero-symptom control clip raises zero red flags and zero hallucinated complaints", () => {
  const handwashing = PUBLIC_DOMAIN_ASL_SAMPLES[2].demoResult.text;
  const res = extractStructuredTriage(handwashing, null);
  assert.equal(res.redFlags.length, 0);
  assert.equal(res.chiefComplaint.extracted, false);
  assert.equal(NURSE_QUICK_PROMPTS.length, 4);
  assert.match(buildVttFromSegments(PUBLIC_DOMAIN_ASL_SAMPLES[0].demoResult.segments), /^WEBVTT/);
});

// 6. Loopback Clip Selector & Guardrails
test("v1.4.7 Loopback selector resolves Sample 1/2/3 and validates Local Unseen File size/duration fuses & cost estimates", () => {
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

// 7. Token Request Payload (v1.4.9: default iris.5.gaze + fps:15 + single-utterance continuous:false; opt-in continuous sends Sign-Speak-Beta header)
test("v1.4.9 defaults to iris.5.gaze + fps:15 + continuous:false (single-utterance ER default), upgrades glimpse->glance, and opt-in continuous sends Sign-Speak-Beta header", async () => {
  assert.equal(DEFAULT_REALTIME_MODEL, "iris.5.gaze");
  assert.equal(DEFAULT_REALTIME_FPS, 15);
  assert.equal(DEFAULT_LOOPBACK_CONTINUOUS, false);

  const defPayload = buildRealtimeTokenRequestPayload();
  assert.deepEqual(defPayload, {
    model: "iris.5.gaze",
    fps: 15,
    continuous: false
  });

  const optInContinuousPayload = buildRealtimeTokenRequestPayload({
    requestedModel: "iris.5.gaze",
    fps: 15,
    continuous: true
  });
  assert.deepEqual(optInContinuousPayload, {
    model: "iris.5.gaze",
    fps: 15,
    continuous: true
  });

  const upgradedPayload = buildRealtimeTokenRequestPayload({
    requestedModel: "iris.5.glimpse",
    fps: 30,
    continuous: true
  });
  assert.equal(upgradedPayload.model, "iris.5.glance");
  assert.equal(upgradedPayload.fps, 30);
  assert.equal(upgradedPayload.continuous, true);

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
    // 1) Default single-utterance @ 15fps -> no beta header, fps=15
    const mockResDef = createMockRes();
    await realtimeTokenHandler(
      {
        method: "POST",
        url: "/api/realtime-token",
        headers: { "x-forwarded-for": "127.0.0.76" },
        body: defPayload
      },
      mockResDef
    );
    assert.equal(mockResDef.statusCode, 200);
    assert.equal(capturedBody.session.slr.fps, 15);
    assert.equal(capturedBody.session.slr.continuous, undefined);
    assert.equal(capturedHeaders["Sign-Speak-Beta"], undefined);

    // 2) Opt-in continuous @ 15fps -> sends Sign-Speak-Beta: slr-continuous
    const mockRes = createMockRes();
    await realtimeTokenHandler(
      {
        method: "POST",
        url: "/api/realtime-token",
        headers: { "x-forwarded-for": "127.0.0.77" },
        body: optInContinuousPayload
      },
      mockRes
    );
    assert.equal(mockRes.statusCode, 200);
    assert.match(capturedUrl, /\/v1\/realtime\/client_secrets$/);
    assert.equal(capturedHeaders["Sign-Speak-Beta"], "slr-continuous");
    assert.equal(capturedBody.session.slr.model, "iris.5.gaze");
    assert.equal(capturedBody.session.slr.fps, 15);
    assert.equal(capturedBody.session.slr.continuous, true);
  } finally {
    globalThis.fetch = origFetch;
    if (origKey === undefined) delete process.env.SIGN_SPEAK_API_KEY;
    else process.env.SIGN_SPEAK_API_KEY = origKey;
  }
});

// 8. `slr.start` sends `preroll_frames: 15` (default 1.0s @ 15fps) + unique top-level `event_id`
test("v1.4.9 slr.start carries top-level unique event_id and preroll_frames:15 while slr.stop carries unique event_id and handles multi-segment continuous deltas", () => {
  assert.equal(DEFAULT_PREROLL_FRAMES, 15);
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
  assert.equal(sentPackets[0].preroll_frames, 15);

  controller.onDataChannelMessage(
    JSON.stringify({
      type: "slr.transcript.delta",
      item_id: "item_cont_1",
      model: "iris.5.gaze",
      text: "This is a time when adults and children may feel anxious, angry, sad, or overwhelmed. How can you help?",
      segments: [
        { id: "seg_1", start: 0.0, end: 11.4, status: "final", text: "This is a time when adults and children may feel anxious, angry, sad, or overwhelmed." },
        { id: "seg_2", start: 12.1, end: 15.6, status: "final", text: "How can you help?" },
        { id: "seg_3", start: 16.0, end: 21.8, status: "tentative", text: "Stress can cause headaches and stomach aches." }
      ]
    })
  );
  assert.match(updates[0].text, /headaches and stomach aches/i);

  controller.requestStop("done");
  assert.equal(sentPackets.length, 2);
  assert.deepEqual(Object.keys(sentPackets[1]).sort(), ["event_id", "type"]);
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

// 9. 1.2s (`1200ms`) `ended` Tail Drain Before `slr.stop` + Single-Stop Idempotency
test("v1.4.7 scheduleTailDrainStop waits 1200ms after ended before sending slr.stop and guarantees single-stop idempotency on manual stop, source switch, or timeout", () => {
  assert.equal(DEFAULT_TAIL_DRAIN_MS, 1200);

  const timersA = new Map();
  let nextTimerId = 1;
  const sentA = [];

  const ctrlA = createRealtimeProtocolController({
    sourceMode: "loopback_local",
    sendJson: (p) => sentA.push(p),
    closeTransport: () => {},
    setTimer: (fn, ms) => {
      const id = nextTimerId++;
      timersA.set(id, { fn, ms });
      return id;
    },
    clearTimer: (id) => timersA.delete(id)
  });

  ctrlA.onDataChannelOpen();
  ctrlA.onDataChannelMessage(JSON.stringify({ type: "session.admitted" }));
  assert.equal(ctrlA.scheduleTailDrainStop(), true);
  assert.equal(ctrlA.getPhase(), "draining_tail");
  assert.equal(sentA.length, 1);

  const drainEntry = [...timersA.entries()].find(([, v]) => v.ms === 1200);
  drainEntry[1].fn();
  assert.equal(ctrlA.getStopSentCount(), 1);
  assert.equal(sentA.length, 2);
  assert.equal(sentA[1].type, "slr.stop");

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
  const staleDrain = [...timersB.values()].find((t) => t.ms === 1200);
  ctrlB.requestStop("Manual stop mid-drain");
  staleDrain.fn();
  assert.equal(ctrlB.getStopSentCount(), 1);
  assert.equal(sentB.filter((p) => p.type === "slr.stop").length, 1);
});

// 10. Secret Redaction
test("v1.4.7 diagnostics logger scrubs all s8k_sk_ / s8k_cs_ / Bearer secrets", () => {
  const clean = redactSecretsInDiagText(
    "s8k_sk_SECRET123 and s8k_cs_CLIENT456 Bearer s8k_cs_CLIENT456"
  );
  assert.ok(!clean.includes("s8k_sk_"));
  assert.ok(!clean.includes("s8k_cs_"));
  assert.match(clean, /\[REDACTED_TOKEN\]/);
});

// 11. Video Visibility & `await video.play()` BEFORE `video.captureStream(30)`
test("v1.4.7 preserves video visibility check and executes video.play() BEFORE video.captureStream(30) with zero seek", async () => {
  const zeroSizeVideo = createMockVideoElement({ rectWidth: 0, rectHeight: 0 });
  assert.equal(inspectVideoElementVisibility(zeroSizeVideo).visible, false);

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
  assert.ok(history.lastIndexOf("play") < history.lastIndexOf("captureStream"));
  assert.equal(prep.videoTrack.muted, false);
  assert.equal(visibleVideo._stats().seekWriteCount, 0);
});

// 12. `pc.addTransceiver("audio")` BEFORE `m=video` (`sendonly` + active encodings)
test("v1.4.7 preserves audio-before-video SDP transceiver order, direction=sendonly, and active encodings", async () => {
  const operations = [];
  const transceivers = [];
  const senders = [];

  const mockPc = {
    addTransceiver(kind) {
      operations.push(`addTransceiver:${kind}`);
      const tr = { mid: String(transceivers.length), direction: "sendrecv", sender: { track: null }, receiver: { track: { kind } } };
      transceivers.push(tr);
      return tr;
    },
    addTrack(track) {
      operations.push(`addTrack:${track.kind}`);
      const sender = {
        track,
        _params: { encodings: [{ active: false }] },
        getParameters() { return this._params; },
        async setParameters(next) { this._params = next; }
      };
      senders.push(sender);
      const tr = { mid: String(transceivers.length), direction: "sendrecv", currentDirection: "sendonly", sender, receiver: { track: { kind: track.kind } } };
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
  assert.equal(
    summarizeSdpMediaSections("v=0\r\nm=audio 9 UDP 111\r\na=mid:0\r\nm=video 9 UDP 96\r\na=mid:1\r\na=rtpmap:96 VP8/90000").hasAudioFirstVideoSecond,
    true
  );
});

// 13. Multi-Entry `outbound-rtp` Enumeration & Pipeline Probe
test("v1.4.7 preserves per-entry outbound-rtp enumeration without false-zeroing on audio mid=0 and tracks currentTime delta", async () => {
  const mockPc = {
    getTransceivers: () => [],
    async getStats() {
      return new Map([
        ["a0", { id: "a0", type: "outbound-rtp", mid: "0", kind: "audio", packetsSent: 0, bytesSent: 0 }],
        ["v1", { id: "v1", type: "outbound-rtp", mid: "1", kind: "video", framesEncoded: 801, framesSent: 801, packetsSent: 2300, bytesSent: 2950000, frameWidth: 640, frameHeight: 360 }]
      ]);
    }
  };
  const snap = await readOutboundVideoStats(mockPc);
  assert.equal(snap.allOutboundReports.length, 2);
  assert.equal(snap.framesSent, 801);

  const vid = createMockVideoElement({ duration: 28 });
  await vid.play();
  const { videoTrack } = captureVideoElementStream(vid, 30);
  const t0 = vid.currentTime;
  vid.advanceClock(1.5);
  const probe = collectMediaPipelineDiagnostics({ video: vid, track: videoTrack, sender: { track: videoTrack }, pc: mockPc, prevVideoTime: t0 });
  assert.ok(probe.timeDelta > 1.4);
});

// 14. 3s Watchdog `replaceTrack` Auto-Recovery
test("v1.4.7 preserves 3s framesSent=0 replaceTrack() recovery", async () => {
  let frames = 0;
  const sender = {
    track: { id: "t0", readyState: "live", muted: true, enabled: true },
    async replaceTrack(nt) { this.track = nt; frames = 75; }
  };
  const pc = {
    getTransceivers: () => [],
    async getStats() {
      return new Map([["v1", { id: "v1", type: "outbound-rtp", mid: "1", kind: "video", framesEncoded: frames, framesSent: frames, bytesSent: frames * 3800 }]]);
    }
  };
  const wd = createOutboundFramesWatchdog({
    pc,
    sender,
    recaptureTrack: async () => ({ videoTrack: { id: "fresh", readyState: "live", muted: false, enabled: true } }),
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
  await translateHandler({ method: "POST", url: "/api/translate", headers: {}, body: { inputType: "url", url: "https://example.com/a.mp4" } }, rTrans);
  assert.equal(rTrans.statusCode, 503);

  const rSpeech = createMockRes();
  await speechHandler({ method: "POST", url: "/api/speech", headers: {}, body: { input: "Hello nurse" } }, rSpeech);
  assert.equal(rSpeech.statusCode, 503);

  const rAvatar = createMockRes();
  await avatarHandler({ method: "POST", url: "/api/avatar", headers: {}, body: { text: "Any allergies?" } }, rAvatar);
  assert.equal(rAvatar.statusCode, 503);

  const rRt = createMockRes();
  await realtimeTokenHandler({ method: "POST", url: "/api/realtime-token", headers: {}, body: {} }, rRt);
  assert.equal(rRt.statusCode, 503);
});

// 16. NEW v1.4.7 Regression Test: Exact Live Continuous `iris.5.gaze` Sample 1 Transcript -> EXACTLY 4 Independent Red Flags & Zero Invented "Chest"
test("v1.4.7 extracts EXACTLY 4 independent red flags from live Sample 1 continuous gaze transcript without inventing chest location or merging confusion & difficulty waking up", () => {
  const liveSample1GazeTranscript =
    "What is an emergency? is when you are having trouble breathing or shortness of breath. Another emergency is when you are experiencing persistent pressure or pain, or confusion that is not like your normal self, or when you have difficulty waking up.";

  const res = extractStructuredTriage(liveSample1GazeTranscript, null);

  // Must extract EXACTLY 4 distinct red flags:
  // 1) Respiratory Distress / Dyspnea ("trouble breathing") — deduped with "shortness of breath"
  // 2) Persistent Pressure or Pain ("persistent pressure or pain") — NO fabricated "chest"
  // 3) Altered Mental Status / Confusion ("confusion")
  // 4) Difficulty Waking / Inability to Stay Awake ("difficulty waking up")
  assert.equal(res.redFlags.length, 4, `Expected exactly 4 red flags, got: ${JSON.stringify(res.redFlags)}`);
  assert.match(res.redFlags[0], /^Respiratory Distress \/ Dyspnea \("trouble breathing"\)$/i);
  assert.match(res.redFlags[1], /^Persistent Pressure or Pain \("persistent pressure or pain"\)$/i);
  assert.match(res.redFlags[2], /^Altered Mental Status \/ Confusion \("confusion"\)$/i);
  assert.match(res.redFlags[3], /^Difficulty Waking \/ Inability to Stay Awake \("difficulty waking up"\)$/i);

  // Strictly zero fabricated "chest" anywhere in redFlags, chiefComplaint, or bodyLocation!
  assert.ok(!/chest/i.test(res.chiefComplaint.value), "Must NEVER fabricate 'chest' when unstated in transcript");
  assert.equal(res.bodyLocation.extracted, false, "Anatomical location must remain unstated when no body part is signed");
  assert.equal(res.negatedFindings.length, 0, "'not like your normal self' must NOT create a false negated finding");
});

// 17. NEW v1.4.7 Regression Test: Zero False Alarms on Negated Phrases, Benign `blood pressure` / `peer pressure`, Stress/Anxiety & Sample 3 Handwashing
test("v1.4.7 blocks negated difficulty waking/pressure-or-pain and raises 0 red flags on blood pressure, peer/work pressure, stress/anxiety, and handwashing", () => {
  // 1. Negated new red flags -> 0 red flags
  const negRes = extractStructuredTriage(
    "Patient has no difficulty waking up, no pressure or pain, and denies confusion or trouble breathing. Difficulty waking up: none. Persistent pressure or pain: gone.",
    null
  );
  assert.equal(negRes.redFlags.length, 0);
  assert.ok(negRes.negatedFindings.length >= 4);

  const secondPersonNeg = extractStructuredTriage(
    "You do not have difficulty waking up, and you don't have persistent pressure or pain.",
    null
  );
  assert.equal(secondPersonNeg.redFlags.length, 0);

  // 2. Benign "pressure" contexts (Nurse Prompt #4 blood pressure, high blood pressure, peer pressure, work/social/air/water pressure) -> 0 red flags
  const nurseVitalsPrompt = extractStructuredTriage(NURSE_QUICK_PROMPTS[3].text, null);
  assert.equal(nurseVitalsPrompt.redFlags.length, 0);
  assert.equal(nurseVitalsPrompt.chiefComplaint.extracted, false);

  const benignPressure = extractStructuredTriage(
    "Patient takes medicine for high blood pressure and checked blood pressure today. Teenager feels peer pressure at school, work pressure, social pressure, time pressure, and air pressure changes.",
    null
  );
  assert.equal(benignPressure.redFlags.length, 0);
  assert.equal(benignPressure.clinicalContext.length, 1); // Only P2 Hypertension history

  // 3. Local Unseen Stress & Anxiety coping clip (25-46s) & insomnia phrasing -> 0 red flags
  const unseenStressClip = extractStructuredTriage(
    "This is a time when adults and children may feel anxious, angry, sad, or overwhelmed. How can you help? Take breaks from news stories, take care of your body, and connect with others even when staying awake late worrying.",
    null
  );
  assert.equal(unseenStressClip.redFlags.length, 0);
  assert.equal(unseenStressClip.chiefComplaint.extracted, false);

  // 4. Sample 3 Handwashing -> 0 symptoms, 0 red flags
  const sample3Res = extractStructuredTriage(PUBLIC_DOMAIN_ASL_SAMPLES[2].demoResult.text, null);
  assert.equal(sample3Res.redFlags.length, 0);
  assert.equal(sample3Res.chiefComplaint.extracted, false);
});

// 18. NEW v1.4.7 Contrast Regression Test: v1.4.4 Correct 4-Red-Flag Transcripts (Dyspnea + Chest Pain + Confusion + Blue Lips) -> Strictly 4 Red Flags, Zero Double-Counting
test("v1.4.7 preserves exact 4 red flags on v1.4.4-style Sample 1 transcripts (breathing + chest pain/pressure + confusion + blue lips) with zero double-counting and keeps Sample 3 100% clean", () => {
  const v144Variants = [
    // Classic v1.4.4 4-sign recognition
    "Emergency warning signs include trouble breathing or shortness of breath, persistent chest pain or pressure, new confusion, and bluish lips or face.",
    // Non-overlapping chest pain + persistent pressure in same sentence (caught & fixed in Iteration 2: must NOT double-count as 5!)
    "Seek emergency medical care if you have difficulty breathing, chest pain or persistent pressure, confusion, or blue lips.",
    // Auxiliary progressive cyanosis ("lips are turning blue") + "chest is hurting" (caught & fixed in Iteration 3!)
    "Call 911 right away if you have shortness of breath, your chest is hurting with persistent pressure, sudden confusion, or your lips are turning blue.",
    // Updated CDC cyanosis phrasing ("pale, gray, or blue-colored skin, lips, or nail beds")
    "Warning signs include trouble breathing, persistent pain or pressure in the chest, new confusion, and pale, gray, or blue-colored skin, lips, or nail beds.",
    // Prepositional cyanosis ("blue around the lips")
    "Emergency signs are difficulty breathing, ongoing pain in your chest, confusion, and blue around the lips."
  ];

  for (const text of v144Variants) {
    const r = extractStructuredTriage(text, null);
    assert.equal(
      r.redFlags.length,
      4,
      `Expected EXACTLY 4 red flags on v1.4.4 variant "${text}", got ${r.redFlags.length}: ${JSON.stringify(r.redFlags)}`
    );
    assert.ok(r.redFlags.some((x) => /Respiratory Distress \/ Dyspnea/i.test(x)));
    assert.ok(r.redFlags.some((x) => /Chest Pain \/ Thoracic Pressure/i.test(x)));
    assert.ok(r.redFlags.some((x) => /Altered Mental Status \/ Confusion/i.test(x)));
    assert.ok(r.redFlags.some((x) => /Cyanosis/i.test(x)));
    assert.ok(
      !r.redFlags.some((x) => /^Persistent Pressure or Pain \(/i.test(x)),
      "Generic Persistent Pressure or Pain must be suppressed when Chest Pain is already extracted"
    );
  }

  // Pronoun-object arousal deficit ("unable to wake them up")
  const wakePronoun = extractStructuredTriage("Patient is confused and family is unable to wake them up.", null);
  assert.equal(wakePronoun.redFlags.length, 2);

  // Sample 3 Handwashing: 0 red flags, 0 symptoms, AND 0 fake symptom bodyLocation or 20s duration!
  const s3 = extractStructuredTriage(PUBLIC_DOMAIN_ASL_SAMPLES[2].demoResult.text, null);
  assert.equal(s3.redFlags.length, 0);
  assert.equal(s3.chiefComplaint.extracted, false);
  assert.equal(s3.bodyLocation.extracted, false);
  assert.equal(s3.durationOnset.extracted, false);
});

// 19. NEW v1.4.7 Live Sample 1 Regression: Exact Live Transcript (`feel confused (which is not like before), or have a hard time waking up`) + All Comparative Idioms & `not acting like self` Positive Signal
test("v1.4.7 extracts EXACTLY 4 red flags with 0 false pertinent negatives on live v1.4.6 transcript (which is not like before + hard time waking up) and all Guidance B/C comparative & behavioral variants", () => {
  // ① Exact live transcript that failed in v1.4.6
  const liveV146Transcript =
    "What is an emergency? An emergency is when you have difficulty breathing or shortness of breath. It is also an emergency if you have constant chest pressure or pain, feel confused (which is not like before), or have a hard time waking up.";

  const liveRes = extractStructuredTriage(liveV146Transcript, null);
  assert.equal(
    liveRes.redFlags.length,
    4,
    `Expected 4 red flags on live v1.4.6 transcript, got: ${JSON.stringify(liveRes.redFlags)}`
  );
  assert.equal(
    liveRes.negatedFindings.length,
    0,
    `Expected 0 negatedFindings, got: ${JSON.stringify(liveRes.negatedFindings)}`
  );
  assert.match(liveRes.redFlags[0], /Respiratory Distress \/ Dyspnea \("difficulty breathing"\)/i);
  assert.match(
    liveRes.redFlags[1],
    /Chest Pain \/ Thoracic Pressure \("constant chest pressure or pain"\)/i
  );
  assert.match(liveRes.redFlags[2], /Altered Mental Status \/ Confusion \("confused"\)/i);
  assert.match(
    liveRes.redFlags[3],
    /Difficulty Waking \/ Inability to Stay Awake \("hard time waking up"\)/i
  );

  // Guidance B comparative variants (`not like before`, `not like usual`, `not like normal`, `not like oneself`, `not like yourself`, `not like my normal self`, plus non-like relative/dash clauses)
  const comparativeFourFlagCases = [
    "Emergency signs: hard to breathe, chest pressure, confused which is not like usual, or have a hard time waking up.",
    "Seek care if you have shortness of breath, pressure in the chest, confusion (not like yourself), or trouble waking.",
    "Warning signs: trouble breathing, constant pain, feeling confused that is not like normal, or can't wake.",
    "Get help for difficulty breathing, pressure or pain, confusion which is not like oneself, or unable to wake.",
    "Call 911 if you have hard time breathing, persistent pain, feel confused not like my normal self, or hard time staying awake.",
    "Emergency signs include difficult to breathe, chest feels heavy, feel confused - not normal - or difficult to wake up."
  ];

  for (const sentence of comparativeFourFlagCases) {
    const r = extractStructuredTriage(sentence, null);
    assert.equal(
      r.redFlags.length,
      4,
      `Expected 4 red flags for "${sentence}", got ${r.redFlags.length}: ${JSON.stringify(r.redFlags)}`
    );
    assert.equal(r.negatedFindings.length, 0);
  }

  // Guidance B & C: `not acting like self` / `not acting like yourself` / `not like your normal self` / `not acting normal` as standalone POSITIVE confusion signal (counted separately from waking deficit!)
  const behavioralConfusionCases = [
    "Emergency warning signs: difficulty breathing, chest pain, not acting like self, and difficulty staying awake.",
    "Seek urgent care for trouble breathing, pressure or pain, not acting like yourself, or cannot wake.",
    "Warning signs: shortness of breath, constant pain, acting not like your normal self, or hard time waking.",
    "Emergency signs: hard to breathe, pressure in the chest, not acting normal, or trouble waking up."
  ];

  for (const sentence of behavioralConfusionCases) {
    const r = extractStructuredTriage(sentence, null);
    assert.equal(
      r.redFlags.length,
      4,
      `Expected 4 red flags on standalone behavioral confusion "${sentence}", got ${r.redFlags.length}: ${JSON.stringify(r.redFlags)}`
    );
    assert.ok(r.redFlags.some((x) => /Altered Mental Status \/ Confusion/i.test(x)));
    assert.ok(r.redFlags.some((x) => /Difficulty Waking \/ Inability to Stay Awake/i.test(x)));
  }
});

// 20. NEW v1.4.7 Matrix D Guardrails: True Negations (`no chest pain, not confused, no difficulty waking`), Handwashing, Stress/Anxiety (`feeling blue`, `staying awake late`, `peer pressure`), and Blood Pressure -> All 0 Red Flags
test("v1.4.7 Matrix D guardrails enforce 0 red flags on true negations, handwashing, stress/anxiety idioms, and blood pressure contexts", () => {
  // ② True negations (adjacent no / not / isn't / denies / without / do not have) -> 0 red flags
  const trueNegCases = [
    "no chest pain, not confused, no difficulty waking",
    "Patient denies difficulty waking, without chest pain, and isn't confused.",
    "You do not have difficulty waking up, and you have no pressure or pain and no shortness of breath.",
    "Hard time waking up: none. Chest pressure: gone. Confusion: resolved."
  ];
  for (const sentence of trueNegCases) {
    const r = extractStructuredTriage(sentence, null);
    assert.equal(
      r.redFlags.length,
      0,
      `True negation "${sentence}" must yield 0 red flags, got: ${JSON.stringify(r.redFlags)}`
    );
    assert.ok(r.negatedFindings.length >= 2);
  }

  // ③ Sample 3 Handwashing -> 0 red flags, 0 symptoms, 0 location, 0 duration
  const handwashingRes = extractStructuredTriage(PUBLIC_DOMAIN_ASL_SAMPLES[2].demoResult.text, null);
  assert.equal(handwashingRes.redFlags.length, 0);
  assert.equal(handwashingRes.chiefComplaint.extracted, false);
  assert.equal(handwashingRes.bodyLocation.extracted, false);
  assert.equal(handwashingRes.durationOnset.extracted, false);

  // ④ Stress & Anxiety multi-sentence (`feeling blue`, `staying awake late`, `peer pressure`, `constant pressure at work`) -> 0 red flags
  const stressRes = extractStructuredTriage(
    "This is a time when adults and children may feel anxious, angry, sad, feeling blue, or overwhelmed under peer pressure and constant pressure at work. Even when staying awake late worrying or waking up early, take breaks and connect with others.",
    null
  );
  assert.equal(stressRes.redFlags.length, 0);
  assert.equal(stressRes.chiefComplaint.extracted, false);

  // ⑤ Blood pressure contexts (`blood pressure`, `high blood pressure`, `check your blood pressure`) -> 0 red flags
  const bpRes = extractStructuredTriage(
    "Please stay seated while we check your blood pressure. Patient reports high blood pressure history and normal blood pressure this morning.",
    null
  );
  assert.equal(bpRes.redFlags.length, 0);
  assert.equal(bpRes.clinicalContext.length, 1);
});

// 21. NEW v1.4.8 Test: Mock RTCRtpSender & Track Encoding Policy (`maintain-resolution`, `maxBitrate`, `scaleResolutionDownBy`, `contentHint`)
test("v1.4.8 applyVideoSenderEncodingPolicy & configurePeerMediaTransceivers lock maintain-resolution, contentHint=detail, and 900k/720k/750k bitrate caps while preserving transactionId", async () => {
  assert.equal(DEFAULT_DEGRADATION_PREFERENCE, "maintain-resolution");
  assert.equal(DEFAULT_VIDEO_CONTENT_HINT, "detail");
  assert.equal(DEFAULT_VIDEO_MAX_BITRATE_BPS, 900_000);
  assert.equal(STAGE1_CLAMP_MAX_BITRATE_BPS, 720_000);
  assert.equal(RETRY_VIDEO_MAX_BITRATE_BPS, 750_000);

  const setCalls = [];
  const mockSender = {
    _params: {
      transactionId: "tx_webrtc_99",
      encodings: [{ rid: "f", active: false }]
    },
    getParameters() {
      return JSON.parse(JSON.stringify(this._params));
    },
    async setParameters(next) {
      assert.equal(next.transactionId, "tx_webrtc_99", "Must preserve RTCRtpSendParameters.transactionId");
      assert.equal(next.encodings[0].rid, "f", "Must preserve read-only encoding fields");
      setCalls.push(JSON.parse(JSON.stringify(next)));
      this._params = JSON.parse(JSON.stringify(next));
    }
  };
  const mockTrack = { id: "vid_1", kind: "video", readyState: "live", enabled: false, muted: false };

  // Primary profile (900 kbps, default 15fps high-clarity handshape, scaleResolutionDownBy=1.0, maintain-resolution)
  const resPrimary = await applyVideoSenderEncodingPolicy(mockSender, mockTrack, { profile: "primary" });
  assert.equal(resPrimary.applied, true);
  assert.equal(mockTrack.enabled, true);
  assert.equal(mockTrack.contentHint, "detail");
  assert.equal(mockSender.getParameters().degradationPreference, "maintain-resolution");
  assert.equal(mockSender.getParameters().encodings[0].active, true);
  assert.equal(mockSender.getParameters().encodings[0].maxBitrate, 900_000);
  assert.equal(mockSender.getParameters().encodings[0].maxFramerate, 15);
  assert.equal(mockSender.getParameters().encodings[0].scaleResolutionDownBy, 1.0);

  // Stage-1 in-place stabilize profile (720 kbps)
  const resStab = await applyVideoSenderEncodingPolicy(mockSender, mockTrack, { profile: "stabilize" });
  assert.equal(resStab.applied, true);
  assert.equal(mockSender.getParameters().degradationPreference, "maintain-resolution");
  assert.equal(mockSender.getParameters().encodings[0].maxBitrate, 720_000);
  assert.equal(mockSender.getParameters().encodings[0].scaleResolutionDownBy, 1.0);

  // Stage-2 bounded retry profile (750 kbps)
  const resRetry = await applyVideoSenderEncodingPolicy(mockSender, mockTrack, { profile: "retry_conservative" });
  assert.equal(resRetry.applied, true);
  assert.equal(mockSender.getParameters().degradationPreference, "maintain-resolution");
  assert.equal(mockSender.getParameters().encodings[0].maxBitrate, 750_000);
  assert.equal(setCalls.length, 3);

  // Fallback resilience if an older engine rejects degradationPreference in setParameters
  let rejectedOnce = false;
  const pickySender = {
    _params: { encodings: [{ active: true }] },
    getParameters() {
      return JSON.parse(JSON.stringify(this._params));
    },
    async setParameters(next) {
      if (next.degradationPreference && !rejectedOnce) {
        rejectedOnce = true;
        throw new Error("ReadOnly degradationPreference");
      }
      this._params = JSON.parse(JSON.stringify(next));
    }
  };
  const fallbackRes = await applyVideoSenderEncodingPolicy(pickySender, mockTrack, { profile: "primary" });
  assert.equal(fallbackRes.applied, true);
  assert.equal(pickySender.getParameters().encodings[0].maxBitrate, 900_000);
});

// 22. NEW v1.4.8 Test: Full Network, Codec, CPU Encode & ICE Telemetry in `readOutboundVideoStats`
test("v1.4.8 readOutboundVideoStats extracts negotiated VP8/H264 codec, availableOutgoingBitrate, RTT, packetsLost, jitter, avgEncodeMs, qualityLimitationDurations, and delta kbps/fps", async () => {
  const mockPc = {
    async getStats() {
      return new Map([
        ["c_vp8", { id: "c_vp8", type: "codec", mimeType: "video/VP8", clockRate: 90000, payloadType: 96 }],
        ["loc_turn", { id: "loc_turn", type: "local-candidate", candidateType: "relay", protocol: "udp", relayProtocol: "udp" }],
        ["rem_srv", { id: "rem_srv", type: "remote-candidate", candidateType: "srflx", protocol: "udp" }],
        ["tr_1", { id: "tr_1", type: "transport", selectedCandidatePairId: "cp_1" }],
        [
          "cp_1",
          {
            id: "cp_1",
            type: "candidate-pair",
            state: "succeeded",
            nominated: true,
            localCandidateId: "loc_turn",
            remoteCandidateId: "rem_srv",
            availableOutgoingBitrate: 1_240_000,
            currentRoundTripTime: 0.142
          }
        ],
        [
          "ri_v1",
          {
            id: "ri_v1",
            type: "remote-inbound-rtp",
            kind: "video",
            ssrc: 554433,
            packetsLost: 2,
            fractionLost: 0.005,
            jitter: 0.0064
          }
        ],
        ["out_a0", { id: "out_a0", type: "outbound-rtp", mid: "0", kind: "audio", packetsSent: 0, bytesSent: 0 }],
        [
          "out_v1",
          {
            id: "out_v1",
            type: "outbound-rtp",
            timestamp: 10_500,
            mid: "1",
            kind: "video",
            ssrc: 554433,
            codecId: "c_vp8",
            framesEncoded: 300,
            framesSent: 300,
            packetsSent: 910,
            bytesSent: 525_000,
            frameWidth: 640,
            frameHeight: 360,
            framesPerSecond: 29.6,
            targetBitrate: 900_000,
            keyFramesEncoded: 3,
            pliCount: 1,
            nackCount: 4,
            totalEncodeTime: 0.96,
            qualityLimitationReason: "none",
            qualityLimitationDurations: { none: 9.2, bandwidth: 0.8, cpu: 0.0, other: 0.0 },
            qualityLimitationResolutionChanges: 0,
            encoderImplementation: "ExternalEncoder"
          }
        ]
      ]);
    }
  };

  const prevSample = { timestampMs: 9_000, bytesSent: 435_000, framesSent: 255 };
  const snap = await readOutboundVideoStats(mockPc, prevSample);

  assert.equal(snap.codecMimeType, "video/VP8");
  assert.equal(snap.codecShortName, "VP8");
  assert.equal(snap.frameWidth, 640);
  assert.equal(snap.frameHeight, 360);
  assert.equal(snap.framesPerSecond, 29.6);
  assert.equal(snap.targetBitrateKbps, 900);
  assert.equal(snap.measuredBitrateKbps, 480); // 90,000 bytes * 8 / 1.5s = 480 kbps
  assert.equal(snap.measuredFps, 30); // 45 frames / 1.5s = 30 fps
  assert.equal(snap.availableOutgoingBitrateKbps, 1240);
  assert.equal(snap.currentRoundTripTimeMs, 142);
  assert.equal(snap.packetsLost, 2);
  assert.equal(snap.fractionLostPct, 0.5);
  assert.equal(snap.jitterMs, 6.4);
  assert.equal(snap.avgEncodeMs, 3.2);
  assert.equal(snap.localCandidateType, "relay");
  assert.equal(snap.remoteCandidateType, "srflx");
  assert.equal(snap.candidateProtocol, "udp");
  assert.match(snap.perReportSummary, /codec=VP8/);
  assert.match(snap.perReportSummary, /availBr=1240kbps/);
  assert.match(snap.perReportSummary, /rtt=142ms/);
  assert.match(snap.perReportSummary, /lost=2/);
  assert.match(snap.perReportSummary, /jit=6\.4ms/);
  assert.match(snap.perReportSummary, /ice=relay->srflx\/udp/);
});

// 23. NEW v1.4.8 Test: Two-Stage Bandwidth Degradation Monitor (Benign Ramp-Up vs 320x180 Stage-1 Clamp -> Stage-2 Auto-Reopen vs In-Place Recovery)
test("v1.4.8 createBandwidthDegradationMonitor ignores brief 640x360 ramp-up lim=bandwidth, clamps on Poll 1 of 320x180, recovers if 640x360 restores, and auto-reopens (1/1) on sustained 320x180", async () => {
  // Case A: Benign 1-poll lim=bandwidth while 640x360@29fps is intact -> 0 warnings, 0 reopens
  let warningsA = 0;
  let reopensA = 0;
  const monA = createBandwidthDegradationMonitor({
    sourceVideoWidth: 640,
    allowAutoReopen: true,
    autoRetryCount: 0,
    onDegradationWarning: () => { warningsA += 1; },
    onStage2AutoReopen: async () => { reopensA += 1; }
  });
  const rA1 = await monA.evaluateSnapshot({
    foundReport: true,
    framesEncoded: 45,
    frameWidth: 640,
    frameHeight: 360,
    qualityLimitationReason: "bandwidth",
    measuredBitrateKbps: 380,
    framesPerSecond: 29
  });
  const rA2 = await monA.evaluateSnapshot({
    foundReport: true,
    framesEncoded: 90,
    frameWidth: 640,
    frameHeight: 360,
    qualityLimitationReason: "none",
    measuredBitrateKbps: 520,
    framesPerSecond: 30
  });
  assert.equal(rA1.action, "none");
  assert.equal(rA2.action, "none");
  assert.equal(warningsA, 0);
  assert.equal(reopensA, 0);

  // Case B: Exact live Sample 1 degradation signature (320x180, lim=bandwidth, ~155kbps) -> Poll 1 Stage-1 clamp, Poll 2 Stage-2 bounded reopen (1/1)
  let stage1CallsB = 0;
  let stage2CallsB = 0;
  const warnLevelsB = [];
  const monB = createBandwidthDegradationMonitor({
    sourceVideoWidth: 640,
    allowAutoReopen: true,
    autoRetryCount: 0,
    getClipProgressRatio: () => 0.16,
    onStage1Stabilize: async () => { stage1CallsB += 1; },
    onStage2AutoReopen: async ({ retryAttempt, maxAutoRetries }) => {
      stage2CallsB += 1;
      assert.equal(retryAttempt, 1);
      assert.equal(maxAutoRetries, 1);
    },
    onDegradationWarning: (w) => warnLevelsB.push(w.level)
  });

  const rB1 = await monB.evaluateSnapshot({
    foundReport: true,
    framesEncoded: 60,
    frameWidth: 320,
    frameHeight: 180,
    qualityLimitationReason: "bandwidth",
    measuredBitrateKbps: 155,
    framesPerSecond: 22
  });
  assert.equal(rB1.action, "stage1_clamp");
  assert.equal(stage1CallsB, 1);
  assert.equal(stage2CallsB, 0);

  const rB2 = await monB.evaluateSnapshot({
    foundReport: true,
    framesEncoded: 93,
    frameWidth: 320,
    frameHeight: 180,
    qualityLimitationReason: "bandwidth",
    measuredBitrateKbps: 154,
    framesPerSecond: 22
  });
  assert.equal(rB2.action, "stage2_reopen");
  assert.equal(stage1CallsB, 1);
  assert.equal(stage2CallsB, 1);
  assert.deepEqual(warnLevelsB, ["stabilizing", "reopening"]);

  // Case C: Stage-1 clamp succeeds and Poll 2 restores 640x360 -> clean recovery, 0 retries burned!
  let recoveredC = 0;
  let reopensC = 0;
  const monC = createBandwidthDegradationMonitor({
    sourceVideoWidth: 640,
    allowAutoReopen: true,
    autoRetryCount: 0,
    onStage2AutoReopen: async () => { reopensC += 1; },
    onDegradationRecovered: () => { recoveredC += 1; }
  });
  await monC.evaluateSnapshot({
    foundReport: true,
    framesEncoded: 45,
    frameWidth: 320,
    frameHeight: 180,
    qualityLimitationReason: "bandwidth",
    measuredBitrateKbps: 165
  });
  const rC2 = await monC.evaluateSnapshot({
    foundReport: true,
    framesEncoded: 90,
    frameWidth: 640,
    frameHeight: 360,
    qualityLimitationReason: "none",
    measuredBitrateKbps: 440,
    framesPerSecond: 29
  });
  assert.equal(rC2.action, "recovered");
  assert.equal(recoveredC, 1);
  assert.equal(reopensC, 0);
});

// 24. NEW v1.4.8 Test: Quota Guardrails — Strict Max-1 Auto-Retry Cap, Live Camera Non-Interruption, >=75% Near-End Latch, and Sub-640 Native File Width
test("v1.4.8 enforces MAX_BANDWIDTH_AUTO_RETRIES=1 without infinite reopen loops, protects live camera & >=75% near-end clips, and respects native <640px local files", async () => {
  assert.equal(MAX_BANDWIDTH_AUTO_RETRIES, 1);

  // 1) Retry budget already used (autoRetryCount === 1) -> NEVER reopens a 2nd time; latches honest UI warning
  let reopensExhausted = 0;
  const latchedNotices = [];
  const monExhausted = createBandwidthDegradationMonitor({
    sourceVideoWidth: 640,
    allowAutoReopen: true,
    autoRetryCount: 1,
    maxAutoRetries: 1,
    getClipProgressRatio: () => 0.15,
    onStage2AutoReopen: async () => { reopensExhausted += 1; },
    onDegradationWarning: (w) => latchedNotices.push(w)
  });
  await monExhausted.evaluateSnapshot({ foundReport: true, framesEncoded: 40, frameWidth: 320, frameHeight: 180, qualityLimitationReason: "bandwidth" });
  const resEx2 = await monExhausted.evaluateSnapshot({ foundReport: true, framesEncoded: 80, frameWidth: 320, frameHeight: 180, qualityLimitationReason: "bandwidth" });
  const resEx3 = await monExhausted.evaluateSnapshot({ foundReport: true, framesEncoded: 120, frameWidth: 320, frameHeight: 180, qualityLimitationReason: "bandwidth" });
  assert.equal(reopensExhausted, 0, "Must NEVER reopen when 1/1 retry budget is spent");
  assert.equal(resEx2.action, "stage2_latched");
  assert.equal(resEx2.skipReason, "retry_cap_reached_1_of_1");
  assert.equal(resEx3.action, "none");
  assert.equal(latchedNotices.at(-1).level, "latched");
  assert.match(latchedNotices.at(-1).message, /1\/1 auto-recovery used/i);

  // 2) Live webcam (allowAutoReopen === false) -> clamps in-place + honest warning, never kills live signer
  let camReopens = 0;
  const monCam = createBandwidthDegradationMonitor({
    sourceVideoWidth: 640,
    allowAutoReopen: false,
    autoRetryCount: 0,
    onStage2AutoReopen: async () => { camReopens += 1; }
  });
  await monCam.evaluateSnapshot({ foundReport: true, framesEncoded: 40, frameWidth: 320, frameHeight: 240, qualityLimitationReason: "bandwidth" });
  const resCam2 = await monCam.evaluateSnapshot({ foundReport: true, framesEncoded: 80, frameWidth: 320, frameHeight: 240, qualityLimitationReason: "bandwidth" });
  assert.equal(camReopens, 0);
  assert.equal(resCam2.action, "stage2_latched");
  assert.equal(resCam2.skipReason, "live_camera_no_interrupt");

  // 3) Near clip end (progress >= 0.75) -> finishes clip instead of restarting and burning double quota
  let lateReopens = 0;
  const monLate = createBandwidthDegradationMonitor({
    sourceVideoWidth: 640,
    allowAutoReopen: true,
    autoRetryCount: 0,
    getClipProgressRatio: () => 0.82,
    onStage2AutoReopen: async () => { lateReopens += 1; }
  });
  await monLate.evaluateSnapshot({ foundReport: true, framesEncoded: 620, frameWidth: 320, frameHeight: 180, qualityLimitationReason: "bandwidth" });
  const resLate2 = await monLate.evaluateSnapshot({ foundReport: true, framesEncoded: 655, frameWidth: 320, frameHeight: 180, qualityLimitationReason: "bandwidth" });
  assert.equal(lateReopens, 0);
  assert.equal(resLate2.skipReason, "clip_past_75pct_threshold");

  // 4) Native 480x270 local unseen file -> 480px is NOT treated as downscaled
  const mon480 = createBandwidthDegradationMonitor({ sourceVideoWidth: 480, allowAutoReopen: true });
  const r480 = await mon480.evaluateSnapshot({ foundReport: true, framesEncoded: 60, frameWidth: 480, frameHeight: 270, qualityLimitationReason: "none" });
  assert.equal(r480.action, "none");
  assert.equal(mon480.getState().lowResStreak, 0);
});

// 25. NEW v1.4.8 Test: End-to-End Watchdog Self-Rescue Wiring + Pre-Admission `0.25x` Crawl -> `1.0x` Admitted Zero-Seek Timing
test("v1.4.8 createOutboundFramesWatchdog clamps sender to 720kbps on Poll 1 and triggers auto-reopen on Poll 2, while prepareLoopbackMediaStream uses 0.25x handshake crawl with zero seek", async () => {
  const track = { id: "t_loop", kind: "video", readyState: "live", muted: false, enabled: true };
  const sender = {
    track,
    _params: {
      transactionId: "tx_wd_1",
      degradationPreference: "maintain-resolution",
      encodings: [{ active: true, maxBitrate: 900_000, maxFramerate: 30, scaleResolutionDownBy: 1.0 }]
    },
    getParameters() {
      return JSON.parse(JSON.stringify(this._params));
    },
    async setParameters(next) {
      this._params = JSON.parse(JSON.stringify(next));
    }
  };

  let pollIdx = 0;
  const pc = {
    getTransceivers: () => [],
    async getStats() {
      pollIdx += 1;
      return new Map([
        [
          "v1",
          {
            id: "v1",
            type: "outbound-rtp",
            timestamp: 1000 + pollIdx * 1500,
            mid: "1",
            kind: "video",
            framesEncoded: pollIdx * 34,
            framesSent: pollIdx * 34,
            bytesSent: pollIdx * 28_500, // ~152 kbps
            frameWidth: 320,
            frameHeight: 180,
            framesPerSecond: 22.4,
            qualityLimitationReason: "bandwidth"
          }
        ]
      ]);
    }
  };

  let reopenEvents = 0;
  const bannerUpdates = [];
  const wd = createOutboundFramesWatchdog({
    pc,
    sender,
    track,
    sourceVideoWidth: 640,
    allowAutoReopen: true,
    autoRetryCount: 0,
    getClipProgressRatio: () => 0.14,
    onBandwidthAutoReopen: async () => { reopenEvents += 1; },
    onBandwidthWarning: (w) => bannerUpdates.push(w),
    setTimer: () => 1,
    clearTimer: () => {},
    setTick: () => 2,
    clearTick: () => {}
  });

  await wd.pollOnce();
  assert.equal(sender.getParameters().encodings[0].maxBitrate, 720_000, "Stage 1 must clamp sender to 720 kbps");
  assert.equal(sender.getParameters().degradationPreference, "maintain-resolution");
  assert.equal(reopenEvents, 0);

  await wd.pollOnce();
  assert.equal(reopenEvents, 1, "Stage 2 must trigger single auto-reopen after 2nd consecutive 320x180 poll");
  assert.equal(bannerUpdates.at(-1).level, "reopening");
  wd.stop();

  // Verify pre-admission 0.25x crawl -> 1.0x on session.admitted:
  // Short handshake (<=0.35s drift) does zero seeks; long waiting-room drift (>0.35s, e.g. t=1.83s) aligns cleanly to 0.00s in-place (zero pause, zero replaceTrack!)
  assert.equal(PRE_ADMISSION_PLAYBACK_RATE, 0.25);
  assert.equal(ADMITTED_REWIND_THRESHOLD_SEC, 0.35);
  const vid = createMockVideoElement({ duration: 28, videoWidth: 640, videoHeight: 360 });
  const prep = await prepareLoopbackMediaStream(
    vid,
    resolveLoopbackSourceDescriptor({ sourceKey: "sample-1" }),
    { checkAssetFn: async () => true }
  );
  assert.equal(prep.fps, 15);
  assert.equal(prep.videoTrack.contentHint, "detail");
  assert.equal(vid.playbackRate, 0.25, "Must crawl at 0.25x during pre-admission handshake");
  vid.advanceClock(1.0); // ~0.28s advance (<= 0.35s) -> zero seek
  await prep.startPlaybackOnAdmitted(sender);
  assert.equal(vid.playbackRate, 1.0, "Must restore 1.0x playback immediately on session.admitted");
  assert.equal(vid._stats().seekWriteCount, 0, "Must execute ZERO seeks when drift <= 0.35s");
});

// 26. NEW v1.4.9 Test: Long Waiting-Room Drift (t=1.83s) Aligns to 0.00s @ 1.0x In-Place BEFORE slr.start (Zero Pause, Zero replaceTrack, Zero Slow-Mo Preroll)
test("v1.4.9 aligns drifted loopback (t=1.83s) cleanly to 0.00s @ 1.0x in-place before emitting slr.start with preroll=0", async () => {
  const vid = createMockVideoElement({ duration: 28, videoWidth: 640, videoHeight: 360 });
  const logs = [];
  const prep = await prepareLoopbackMediaStream(
    vid,
    resolveLoopbackSourceDescriptor({ sourceKey: "sample-1" }),
    {
      checkAssetFn: async () => true,
      logMediaNote: (tag, summary) => logs.push(`${tag}:${summary}`)
    }
  );
  const pauseCallsBeforeAdmit = vid._stats().pauseCalls;
  let replaceTrackCalls = 0;
  const liveSender = {
    track: prep.videoTrack,
    async replaceTrack() {
      replaceTrackCalls += 1;
    }
  };

  // Simulate 7.2s cross-border handshake/waiting room -> video drifts to ~1.83s at 0.25x
  vid.advanceClock(7.2);
  assert.ok(vid.currentTime >= 1.8, `Expected drift >= 1.8s, got ${vid.currentTime}s`);

  const order = [];
  const sentPackets = [];
  const ctrl = createRealtimeProtocolController({
    sourceMode: "loopback",
    prerollFrames: 0,
    deferStartUntilAdmittedReady: true,
    sendJson: (p) => {
      order.push(`send:${p.type}`);
      sentPackets.push(p);
    },
    closeTransport: () => {},
    onAdmitted: async () => {
      order.push("align:start");
      await prep.startPlaybackOnAdmitted(liveSender);
      order.push(`align:done:t=${vid.currentTime.toFixed(2)}:rate=${vid.playbackRate.toFixed(2)}`);
    },
    setTimer: () => 1,
    clearTimer: () => {}
  });

  ctrl.onDataChannelOpen();
  ctrl.onDataChannelMessage(JSON.stringify({ type: "session.admitted" }));
  // Wait for deferred admitted alignment (seeked fallback <= 160ms)
  await new Promise((r) => setTimeout(r, 210));

  assert.equal(vid.currentTime, 0, "Drifted loopback must align cleanly back to t=0.00s");
  assert.equal(vid.playbackRate, 1.0, "Playback rate must be restored to 1.0x before slr.start");
  assert.equal(vid.paused, false, "Video must stay playing (never paused)");
  assert.equal(vid._stats().pauseCalls, pauseCallsBeforeAdmit, "Must execute ZERO pause() calls during alignment");
  assert.equal(replaceTrackCalls, 0, "Must execute ZERO replaceTrack() calls when track is live");
  assert.deepEqual(order, ["align:start", "align:done:t=0.00:rate=1.00", "send:slr.start"]);
  assert.equal(sentPackets.length, 1);
  assert.equal(sentPackets[0].type, "slr.start");
  assert.equal("preroll_frames" in sentPackets[0], false, "Loopback 0.00s alignment must omit slow-mo preroll_frames");
  assert.ok(logs.some((l) => l.startsWith("media.admitted_aligned_zero:")));
});

// 27. NEW v1.4.9 Test: Conservative 900k SDP Bitrate Hints + ?rtcStable=0 / ?rtcFps=30 A/B Overrides
test("v1.4.9 applyVideoBitrateHintsToSdp injects min=300/start=750/max=900 on primary video codecs only and supports ?rtcStable=0 / ?rtcFps=30", () => {
  assert.deepEqual(SDP_BITRATE_HINTS_900K, { minKbps: 300, startKbps: 750, maxKbps: 900 });
  const answer = [
    "v=0",
    "m=audio 9 UDP/TLS/RTP/SAVPF 111",
    "a=mid:0",
    "a=rtpmap:111 opus/48000/2",
    "a=fmtp:111 minptime=10;useinbandfec=1",
    "m=video 9 UDP/TLS/RTP/SAVPF 96 97 102",
    "a=mid:1",
    "a=rtpmap:96 VP8/90000",
    "a=rtpmap:97 rtx/90000",
    "a=fmtp:97 apt=96",
    "a=rtpmap:102 H264/90000",
    "a=fmtp:102 level-asymmetry-allowed=1;packetization-mode=1",
    ""
  ].join("\r\n");

  const res = applyVideoBitrateHintsToSdp(answer, SDP_BITRATE_HINTS_900K);
  assert.equal(res.modified, true);
  assert.deepEqual(res.payloadTypes, ["96/VP8", "102/H264"]);
  assert.match(res.sdp, /a=fmtp:96 x-google-min-bitrate=300;x-google-start-bitrate=750;x-google-max-bitrate=900/);
  assert.match(res.sdp, /a=fmtp:102 level-asymmetry-allowed=1;packetization-mode=1;x-google-min-bitrate=300;x-google-start-bitrate=750;x-google-max-bitrate=900/);
  assert.ok(!/a=fmtp:111 .*x-google/.test(res.sdp));
  assert.ok(!/a=fmtp:97 .*x-google/.test(res.sdp));
  assert.equal(applyVideoBitrateHintsToSdp(res.sdp).modified, false);

  assert.equal(isStableVideoProfileEnabled("?rtcStable=0"), false);
  assert.equal(isStableVideoProfileEnabled("?foo=1"), true);
  assert.equal(resolveRealtimeTargetFps("15", ""), 15);
  assert.equal(resolveRealtimeTargetFps("30", ""), 30);
  assert.equal(resolveRealtimeTargetFps("15", "?rtcFps=30"), 30);
  assert.equal(resolveRealtimeTargetFps("30", "?rtcFps=15"), 15);
  assert.equal(resolveRealtimeTargetFps(null, ""), 15);
});

// 28. NEW v1.4.9 Test: 15fps Watchdog Uses Proportional 8fps Starvation Floor (Zero False Reopen at Healthy 14-15fps)
test("v1.4.9 15fps watchdog does not falsely trigger bandwidth starvation reopen at 14fps under lim=bandwidth", async () => {
  let reopenCount = 0;
  let pollIdx = 0;
  const sender = {
    track: { id: "t15", kind: "video", readyState: "live", muted: false, enabled: true },
    _params: {
      degradationPreference: "maintain-resolution",
      encodings: [{ active: true, maxBitrate: 900_000, maxFramerate: 15, scaleResolutionDownBy: 1.0 }]
    },
    getParameters() {
      return JSON.parse(JSON.stringify(this._params));
    },
    async setParameters(next) {
      this._params = JSON.parse(JSON.stringify(next));
    }
  };
  const pc = {
    getTransceivers: () => [],
    async getStats() {
      pollIdx += 1;
      return new Map([
        [
          "v1",
          {
            id: "v1",
            type: "outbound-rtp",
            timestamp: 1000 + pollIdx * 1500,
            mid: "1",
            kind: "video",
            framesEncoded: pollIdx * 21,
            framesSent: pollIdx * 21,
            bytesSent: pollIdx * 75_000, // ~400 kbps
            frameWidth: 640,
            frameHeight: 360,
            framesPerSecond: 14.2,
            qualityLimitationReason: "bandwidth"
          }
        ]
      ]);
    }
  };

  const wd = createOutboundFramesWatchdog({
    pc,
    sender,
    track: sender.track,
    sourceVideoWidth: 640,
    targetFps: 15,
    allowAutoReopen: true,
    autoRetryCount: 0,
    getClipProgressRatio: () => 0.25,
    onBandwidthAutoReopen: async () => {
      reopenCount += 1;
    },
    setTimer: () => 1,
    clearTimer: () => {},
    setTick: () => 2,
    clearTick: () => {}
  });

  await wd.pollOnce();
  await wd.pollOnce();
  await wd.pollOnce();
  await wd.pollOnce();
  assert.equal(reopenCount, 0, "Healthy 640x360 @ 14.2fps (~400kbps) must NOT trigger starvation reopen in 15fps mode");
  assert.equal(sender.getParameters().encodings[0].maxFramerate, 15, "Stage-1 clamp must keep maxFramerate=15");
  wd.stop();
});
