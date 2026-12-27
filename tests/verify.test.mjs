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
  resolveWebRtcRuntimeConfig,
  graftVideoBitrateFmtpInSdp,
  inspectSdpVideoFmtpLines,
  stitchHighWaterTailSegments,
  applyVideoCodecPreference,
  applyVideoSenderEncodingPolicy,
  readOutboundVideoStats,
  summarizeSessionTransportAttribution,
  createBandwidthDegradationMonitor,
  createOutboundFramesWatchdog,
  DEFAULT_VIDEO_CODEC_PREFERENCE,
  CPU_SAFE_480P_MAX_BITRATE_BPS,
  MAX_CPU_REOPEN_PROGRESS_RATIO,
  LOOPBACK_SOURCES,
  VIDEO_ENCODING_PROFILES,
  DEFAULT_WEBRTC_FPS,
  BASELINE_WEBRTC_FPS,
  BASELINE_PREROLL_FRAMES,
  DEFAULT_FINALIZE_TIMEOUT_MS,
  DEFAULT_SDP_MIN_BITRATE_KBPS,
  DEFAULT_SDP_START_BITRATE_KBPS,
  DEFAULT_SDP_MAX_BITRATE_KBPS,
  ADAPTIVE_480P_SCALE_DOWN,
  DEFAULT_DEGRADATION_PREFERENCE,
  DEFAULT_VIDEO_CONTENT_HINT,
  DEFAULT_VIDEO_MAX_BITRATE_BPS,
  STAGE1_CLAMP_MAX_BITRATE_BPS,
  RETRY_VIDEO_MAX_BITRATE_BPS,
  MAX_BANDWIDTH_AUTO_RETRIES,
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

// 7. v1.5.0 Multi-Sentence Continuous Default (`continuous: true`, `fps: 30`) + Optional `continuous: false` Fallback End-to-End Verification
test("v1.5.0 defaults to iris.5.gaze + fps:30 + continuous:true (sending Sign-Speak-Beta: slr-continuous), upgrades glimpse->glance, and supports ?rtcContinuous=0 / ?rtcFps=15 overrides", async () => {
  assert.equal(DEFAULT_REALTIME_MODEL, "iris.5.gaze");
  assert.equal(DEFAULT_LOOPBACK_CONTINUOUS, true);
  assert.equal(DEFAULT_WEBRTC_FPS, 30);

  const defPayload = buildRealtimeTokenRequestPayload();
  assert.deepEqual(defPayload, {
    model: "iris.5.gaze",
    fps: 30,
    continuous: true
  });

  const single15Payload = buildRealtimeTokenRequestPayload({
    requestedModel: "iris.5.glimpse",
    fps: 15,
    continuous: false
  });
  assert.equal(single15Payload.model, "iris.5.glance");
  assert.equal(single15Payload.fps, 15);
  assert.equal(single15Payload.continuous, false);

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
    // 1) Default v1.5.0 request: continuous=true, fps=30 -> Sign-Speak-Beta: slr-continuous, slr.fps=30, slr.continuous=true
    const mockResDefault = createMockRes();
    await realtimeTokenHandler(
      {
        method: "POST",
        url: "/api/realtime-token",
        headers: { "x-forwarded-for": "127.0.0.77" },
        body: defPayload
      },
      mockResDefault
    );
    assert.equal(mockResDefault.statusCode, 200);
    assert.match(capturedUrl, /\/v1\/realtime\/client_secrets$/);
    assert.equal(capturedHeaders["Sign-Speak-Beta"], "slr-continuous");
    assert.equal(capturedBody.session.slr.model, "iris.5.gaze");
    assert.equal(capturedBody.session.slr.fps, 30);
    assert.equal(capturedBody.session.slr.continuous, true);

    // 2) Optional override continuous=false, fps=15 -> omits Sign-Speak-Beta header & sets slr.fps=15
    const mockResSingle = createMockRes();
    await realtimeTokenHandler(
      {
        method: "POST",
        url: "/api/realtime-token",
        headers: { "x-forwarded-for": "127.0.0.78" },
        body: single15Payload
      },
      mockResSingle
    );
    assert.equal(mockResSingle.statusCode, 200);
    assert.equal(capturedHeaders["Sign-Speak-Beta"], undefined);
    assert.equal(capturedBody.session.slr.model, "iris.5.glance");
    assert.equal(capturedBody.session.slr.fps, 15);
    assert.equal(capturedBody.session.slr.continuous, undefined);
  } finally {
    globalThis.fetch = origFetch;
    if (origKey === undefined) delete process.env.SIGN_SPEAK_API_KEY;
    else process.env.SIGN_SPEAK_API_KEY = origKey;
  }
});

// 8. `slr.start` sends `preroll_frames: 0` by default (+ configurable preroll) & unique top-level `event_id`
test("v1.4.9 slr.start defaults to preroll_frames:0 with top-level unique event_id while slr.stop carries unique event_id and handles multi-segment deltas", () => {
  assert.equal(DEFAULT_PREROLL_FRAMES, 0);
  assert.equal(BASELINE_PREROLL_FRAMES, 30);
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
  assert.equal(sentPackets[0].preroll_frames, 0);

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

// 21. v1.5.0 RTCRtpSender & Track Encoding Policy (`maintain-resolution`, `contentHint=""` kRealtimeVideo, `maxFramerate=30`, `900k/720k/750k`, `transactionId` preserved)
test("v1.5.0 applyVideoSenderEncodingPolicy locks maintain-resolution, native kRealtimeVideo (contentHint=''), maxFramerate=30, and 900k/720k/750k caps while preserving transactionId", async () => {
  assert.equal(DEFAULT_DEGRADATION_PREFERENCE, "maintain-resolution");
  assert.equal(DEFAULT_VIDEO_CONTENT_HINT, "", "Must default to '' (kRealtimeVideo), NOT 'detail' (kScreen)");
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
  const mockTrack = { id: "vid_1", kind: "video", readyState: "live", enabled: false, muted: false, contentHint: "detail" };

  // Primary profile (900 kbps, 30fps, scaleResolutionDownBy=1.0, maintain-resolution, clears prior 'detail' hint!)
  const resPrimary = await applyVideoSenderEncodingPolicy(mockSender, mockTrack, { profile: "primary" });
  assert.equal(resPrimary.applied, true);
  assert.equal(mockTrack.enabled, true);
  assert.equal(mockTrack.contentHint, "", "Must clear stale 'detail' contentHint back to '' (kRealtimeVideo)");
  assert.equal(mockSender.getParameters().degradationPreference, "maintain-resolution");
  assert.equal(mockSender.getParameters().encodings[0].active, true);
  assert.equal(mockSender.getParameters().encodings[0].maxBitrate, 900_000);
  assert.equal(mockSender.getParameters().encodings[0].maxFramerate, 30);
  assert.equal(mockSender.getParameters().encodings[0].scaleResolutionDownBy, 1.0);

  // Stage-1 in-place stabilize profile (720 kbps @ 30fps)
  const resStab = await applyVideoSenderEncodingPolicy(mockSender, mockTrack, { profile: "stabilize" });
  assert.equal(resStab.applied, true);
  assert.equal(mockSender.getParameters().encodings[0].maxBitrate, 720_000);
  assert.equal(mockSender.getParameters().encodings[0].maxFramerate, 30);

  // Stage-2 bounded retry profile (750 kbps @ 30fps)
  const resRetry = await applyVideoSenderEncodingPolicy(mockSender, mockTrack, { profile: "retry_conservative" });
  assert.equal(resRetry.applied, true);
  assert.equal(mockSender.getParameters().encodings[0].maxBitrate, 750_000);
  assert.equal(setCalls.length, 3);
});

// 22. v1.5.0 3-Layer Network, Codec, QP (`qpSum`/`avgQp`), CPU Encode & ICE Telemetry in `readOutboundVideoStats`
test("v1.5.0 readOutboundVideoStats extracts negotiated VP8/H264 codec, qpSum/avgQp, availableOutgoingBitrate, targetBitrate, RTT, packetsLost, jitter, avgEncodeMs, and delta kbps/fps", async () => {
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
            availableOutgoingBitrate: 900_000,
            currentRoundTripTime: 0.268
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
            packetsSent: 920,
            bytesSent: 575_000,
            frameWidth: 640,
            frameHeight: 360,
            framesPerSecond: 30.0,
            targetBitrate: 880_000,
            qpSum: 6300,
            keyFramesEncoded: 2,
            pliCount: 0,
            nackCount: 3,
            totalEncodeTime: 0.90,
            qualityLimitationReason: "none",
            qualityLimitationDurations: { none: 9.6, bandwidth: 0.4, cpu: 0.0, other: 0.0 },
            qualityLimitationResolutionChanges: 0,
            encoderImplementation: "ExternalEncoder"
          }
        ]
      ]);
    }
  };

  const prevSample = { timestampMs: 9_000, bytesSent: 425_000, framesSent: 255, framesEncoded: 255, qpSum: 5400 };
  const snap = await readOutboundVideoStats(mockPc, prevSample);

  assert.equal(snap.codecMimeType, "video/VP8");
  assert.equal(snap.codecShortName, "VP8");
  assert.equal(snap.frameWidth, 640);
  assert.equal(snap.frameHeight, 360);
  assert.equal(snap.framesPerSecond, 30.0);
  assert.equal(snap.targetBitrateKbps, 880);
  assert.equal(snap.measuredBitrateKbps, 800); // 150,000 B * 8 / 1.5s = 800 kbps
  assert.equal(snap.measuredFps, 30.0); // 45 frames / 1.5s = 30.0 fps
  assert.equal(snap.cumAvgQp, 21.0); // 6300 / 300
  assert.equal(snap.avgQp, 20.0); // (6300 - 5400) / 45 = 20.0
  assert.equal(snap.availableOutgoingBitrateKbps, 900);
  assert.equal(snap.currentRoundTripTimeMs, 268);
  assert.equal(snap.packetsLost, 2);
  assert.equal(snap.jitterMs, 6.4);
  assert.equal(snap.avgEncodeMs, 3.0);
  assert.match(snap.perReportSummary, /qp=20/);
  assert.match(snap.perReportSummary, /availBr=900kbps/);
  assert.match(snap.perReportSummary, /targetBr=880kbps/);
  assert.match(snap.perReportSummary, /br=800kbps/);
});

// 23. v1.5.0 Bandwidth & Adaptive 480p High-BPP Monitor
test("v1.5.0 createBandwidthDegradationMonitor steps 640x360 -> 480x270 (+78% bpp) under low availBr (<360kbps), restores 640x360 on recovery, and triggers Stage-1/Stage-2 on 320x180 collapse", async () => {
  const scaleSteps = [];
  const monAdapt = createBandwidthDegradationMonitor({
    enabled: true,
    degradeMode: "adaptive",
    sessionFps: 30,
    sourceVideoWidth: 640,
    onAdaptiveScaleStep: async ({ scaleResolutionDownBy, targetLabel }) => {
      scaleSteps.push({ scaleResolutionDownBy, targetLabel });
    }
  });

  await monAdapt.evaluateSnapshot({ foundReport: true, framesEncoded: 40, frameWidth: 640, frameHeight: 360, availableOutgoingBitrateKbps: 320, measuredBitrateKbps: 290, qualityLimitationReason: "none" });
  const stepDownRes = await monAdapt.evaluateSnapshot({ foundReport: true, framesEncoded: 82, frameWidth: 640, frameHeight: 360, availableOutgoingBitrateKbps: 315, measuredBitrateKbps: 285, qualityLimitationReason: "none" });
  assert.equal(stepDownRes.action, "adaptive_480p_step_down");
  assert.equal(scaleSteps.length, 1);
  assert.equal(scaleSteps[0].targetLabel, "480x270");
  assert.equal(scaleSteps[0].scaleResolutionDownBy, ADAPTIVE_480P_SCALE_DOWN);

  await monAdapt.evaluateSnapshot({ foundReport: true, framesEncoded: 125, frameWidth: 480, frameHeight: 270, availableOutgoingBitrateKbps: 640, measuredBitrateKbps: 540, qualityLimitationReason: "none" });
  const stepUpRes = await monAdapt.evaluateSnapshot({ foundReport: true, framesEncoded: 168, frameWidth: 480, frameHeight: 270, availableOutgoingBitrateKbps: 680, measuredBitrateKbps: 590, qualityLimitationReason: "none" });
  assert.equal(stepUpRes.action, "adaptive_640p_restored");
  assert.equal(scaleSteps.at(-1).scaleResolutionDownBy, 1.0);

  let stage1Calls = 0;
  let stage2Calls = 0;
  const monCollapse = createBandwidthDegradationMonitor({
    enabled: true,
    degradeMode: "maintain-resolution",
    sessionFps: 30,
    sourceVideoWidth: 640,
    allowAutoReopen: true,
    autoRetryCount: 0,
    getClipProgressRatio: () => 0.16,
    onStage1Stabilize: async () => { stage1Calls += 1; },
    onStage2AutoReopen: async () => { stage2Calls += 1; }
  });
  const c1 = await monCollapse.evaluateSnapshot({ foundReport: true, framesEncoded: 60, frameWidth: 320, frameHeight: 180, qualityLimitationReason: "bandwidth", measuredBitrateKbps: 155, framesPerSecond: 24.0 });
  assert.equal(c1.action, "stage1_clamp");
  assert.equal(stage1Calls, 1);
  assert.equal(stage2Calls, 0);
  const c2 = await monCollapse.evaluateSnapshot({ foundReport: true, framesEncoded: 90, frameWidth: 320, frameHeight: 180, qualityLimitationReason: "bandwidth", measuredBitrateKbps: 152, framesPerSecond: 23.5 });
  assert.equal(c2.action, "stage2_reopen");
  assert.equal(stage2Calls, 1);
});

// 24. v1.5.0 Quota Guardrails — Strict Max-1 Auto-Retry Cap, Live Camera Non-Interruption, >=75% Near-End Latch, and Sub-640 Native File Width
test("v1.5.0 enforces MAX_BANDWIDTH_AUTO_RETRIES=1 without infinite reopen loops, protects live camera & >=75% near-end clips, and respects native <640px local files", async () => {
  assert.equal(MAX_BANDWIDTH_AUTO_RETRIES, 1);

  let reopensExhausted = 0;
  const monExhausted = createBandwidthDegradationMonitor({
    sourceVideoWidth: 640,
    allowAutoReopen: true,
    autoRetryCount: 1,
    maxAutoRetries: 1,
    getClipProgressRatio: () => 0.15,
    onStage2AutoReopen: async () => { reopensExhausted += 1; }
  });
  await monExhausted.evaluateSnapshot({ foundReport: true, framesEncoded: 40, frameWidth: 320, frameHeight: 180, qualityLimitationReason: "bandwidth" });
  const resEx2 = await monExhausted.evaluateSnapshot({ foundReport: true, framesEncoded: 80, frameWidth: 320, frameHeight: 180, qualityLimitationReason: "bandwidth" });
  assert.equal(reopensExhausted, 0);
  assert.equal(resEx2.action, "stage2_latched");
  assert.equal(resEx2.skipReason, "retry_cap_reached_1_of_1");

  const mon480 = createBandwidthDegradationMonitor({ sourceVideoWidth: 480, allowAutoReopen: true });
  const r480 = await mon480.evaluateSnapshot({ foundReport: true, framesEncoded: 60, frameWidth: 480, frameHeight: 270, qualityLimitationReason: "none" });
  assert.equal(r480.action, "none");
});

// 25. v1.5.0 3-Way `30 fps` Synchronization (`captureStream(30)` + `slr.fps: 30` + `maxFramerate: 30`) & Watchdog Post-Admit Frame Increment Check
test("v1.5.0 synchronizes 30fps across captureStream(30), token request fps:30, and sender encodings maxFramerate:30, and detects post-admit stalled deltaFrames=0", async () => {
  // 1) Media capture: prepareLoopbackMediaStream defaults to captureStream(30)
  const vid = createMockVideoElement({ duration: 28, videoWidth: 640, videoHeight: 360 });
  const prep = await prepareLoopbackMediaStream(
    vid,
    resolveLoopbackSourceDescriptor({ sourceKey: "sample-1" }),
    { checkAssetFn: async () => true }
  );
  assert.equal(prep.fps, 30);
  assert.match(prep.videoTrack.id, /_fps30$/, "captureStream must be called with 30fps by default in v1.5.0");

  // 2) Token payload: defaults to fps: 30, continuous: true
  const tokenPayload = buildRealtimeTokenRequestPayload();
  assert.equal(tokenPayload.fps, 30);
  assert.equal(tokenPayload.continuous, true);

  // 3) Sender encodings: configurePeerMediaTransceivers sets maxFramerate: 30
  let createdSender = null;
  const mockPc = {
    addTransceiver: (kind) => ({ mid: "0", direction: "sendrecv", sender: { track: null }, receiver: { track: { kind } } }),
    addTrack: (track) => {
      createdSender = {
        track,
        _params: { encodings: [{ active: true }] },
        getParameters() { return JSON.parse(JSON.stringify(this._params)); },
        async setParameters(n) { this._params = JSON.parse(JSON.stringify(n)); }
      };
      return createdSender;
    },
    getSenders: () => [createdSender],
    getTransceivers: () => []
  };
  await configurePeerMediaTransceivers(mockPc, prep.stream);
  assert.equal(createdSender.getParameters().encodings[0].maxFramerate, 30);

  // 4) Post-admit deltaFrames=0 watchdog check (even when pre-admit framesSent was 18 > 0!)
  let liveFrames = 18;
  let replaceCalled = 0;
  const senderStalled = {
    track: prep.videoTrack,
    async replaceTrack(nt) {
      replaceCalled += 1;
      this.track = nt;
      liveFrames = 65;
    }
  };
  const pcStalled = {
    getTransceivers: () => [],
    async getStats() {
      return new Map([["v1", { id: "v1", type: "outbound-rtp", mid: "1", kind: "video", framesEncoded: liveFrames, framesSent: liveFrames, bytesSent: liveFrames * 3200 }]]);
    }
  };
  const wd = createOutboundFramesWatchdog({
    pc: pcStalled,
    sender: senderStalled,
    baselineFramesSent: 18,
    recaptureTrack: async () => ({ videoTrack: { id: "rebound_fps30", readyState: "live", muted: false, enabled: true } }),
    setTimer: () => 1,
    clearTimer: () => {},
    setTick: () => 2,
    clearTick: () => {}
  });
  await wd.runThreeSecondCheck();
  assert.equal(replaceCalled, 1, "Watchdog must trigger replaceTrack when post-admit deltaFrames=0 even if pre-admit framesSent>0");
  await wd.runPostReplaceVerification();
  assert.equal(wd.getState().recoveredAfterReplace, true);
  wd.stop();
});

// 26. v1.5.0 SDP 3-Tier Video `fmtp` Grafting (`300 / 750 / 900 kbps`, Video-Only, Preserves Payload Types & Params, Idempotent)
test("v1.5.0 graftVideoBitrateFmtpInSdp grafts x-google-min=300, start=750, max=900 ONLY onto m=video VP8/H264 fmtp, preserves original params & RTX/Audio untouched, and is 100% idempotent", () => {
  assert.equal(DEFAULT_SDP_MIN_BITRATE_KBPS, 300);
  assert.equal(DEFAULT_SDP_START_BITRATE_KBPS, 750);
  assert.equal(DEFAULT_SDP_MAX_BITRATE_KBPS, 900);

  const sampleOfferSdp = [
    "v=0",
    "o=- 4921849 2 IN IP4 127.0.0.1",
    "s=-",
    "t=0 0",
    "m=audio 9 UDP/TLS/RTP/SAVPF 111",
    "a=mid:0",
    "a=rtpmap:111 opus/48000/2",
    "a=fmtp:111 minptime=10;useinbandfec=1",
    "m=video 9 UDP/TLS/RTP/SAVPF 96 97 102 103 122",
    "a=mid:1",
    "a=sendonly",
    "a=rtpmap:96 VP8/90000",
    "a=rtpmap:97 rtx/90000",
    "a=fmtp:97 apt=96",
    "a=rtpmap:102 H264/90000",
    "a=fmtp:102 level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=42e01f",
    "a=rtpmap:103 rtx/90000",
    "a=fmtp:103 apt=102",
    "a=rtpmap:122 red/90000",
    "m=application 9 UDP/DTLS/SCTP webrtc-datachannel",
    "a=mid:2",
    ""
  ].join("\r\n");

  const pass1 = graftVideoBitrateFmtpInSdp(sampleOfferSdp);
  assert.equal(pass1.modified, true);
  assert.deepEqual(pass1.touchedPayloadTypes, ["96", "102"]);
  assert.ok(pass1.sdp.includes("a=fmtp:111 minptime=10;useinbandfec=1\r\n"));
  assert.ok(pass1.sdp.includes("a=fmtp:97 apt=96\r\n"));
  assert.ok(pass1.sdp.includes("a=fmtp:103 apt=102\r\n"));
  assert.ok(
    pass1.sdp.includes(
      "a=rtpmap:96 VP8/90000\r\na=fmtp:96 x-google-min-bitrate=300;x-google-start-bitrate=750;x-google-max-bitrate=900\r\n"
    )
  );
  assert.ok(
    pass1.sdp.includes(
      "a=fmtp:102 level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=42e01f;x-google-min-bitrate=300;x-google-start-bitrate=750;x-google-max-bitrate=900\r\n"
    )
  );

  const pass2 = graftVideoBitrateFmtpInSdp(pass1.sdp);
  assert.equal(pass2.modified, false);
  assert.equal(pass2.sdp, pass1.sdp);
});

// 27. v1.5.0 `session.admitted` Reset to `0.0s` + Play-Advance-Recapture-Rebind (`30fps`) + `preroll_frames = 0` Sequencing
test("v1.5.0 resets video.currentTime to 0.0s on session.admitted, verifies active play advance, rebinds fresh playing 30fps track, and emits slr.start with preroll_frames:0 AFTER sync completes", async () => {
  const diagLines = [];
  const sentPackets = [];
  const extraStreams = [];

  const vid = createMockVideoElement({ duration: 28, videoWidth: 640, videoHeight: 360 });
  const prep = await prepareLoopbackMediaStream(
    vid,
    resolveLoopbackSourceDescriptor({ sourceKey: "sample-1" }),
    {
      admittedResetToZero: true,
      checkAssetFn: async () => true,
      logMediaNote: (tag, summary) => diagLines.push(`${tag}: ${summary}`)
    }
  );

  vid.advanceClock(1.80);
  const initialTrackId = prep.videoTrack.id;
  let replacedWithTrack = null;
  const mockSender = {
    track: prep.videoTrack,
    _params: { encodings: [{ active: true }] },
    getParameters() { return JSON.parse(JSON.stringify(this._params)); },
    async setParameters(n) { this._params = JSON.parse(JSON.stringify(n)); },
    async replaceTrack(newTrack) {
      replacedWithTrack = newTrack;
      this.track = newTrack;
    }
  };

  let slrStartVideoTime = null;
  const ctrl = createRealtimeProtocolController({
    sourceMode: "loopback",
    sessionFps: 30,
    prerollFrames: 0,
    sendJson: (pkt) => {
      if (pkt.type === "slr.start") slrStartVideoTime = vid.currentTime;
      sentPackets.push(pkt);
    },
    closeTransport: () => {},
    onAdmitted: async () => {
      return await prep.startPlaybackOnAdmitted(
        mockSender,
        (s) => extraStreams.push(s),
        async (nt) => {
          await applyVideoSenderEncodingPolicy(mockSender, nt, { profile: "primary" });
        }
      );
    },
    setTimer: () => 1,
    clearTimer: () => {}
  });

  ctrl.onDataChannelOpen();
  ctrl.onDataChannelMessage(JSON.stringify({ type: "session.admitted" }));
  await new Promise((r) => setTimeout(r, 260));

  assert.equal(sentPackets.length, 1);
  assert.equal(sentPackets[0].type, "slr.start");
  assert.equal(sentPackets[0].preroll_frames, 0);
  assert.ok(slrStartVideoTime !== null && slrStartVideoTime < 0.20);
  assert.ok(replacedWithTrack !== null && replacedWithTrack.id !== initialTrackId);
  assert.equal(replacedWithTrack.muted, false);
  assert.match(replacedWithTrack.id, /_fps30$/, "Rebound track must stay at 30fps in v1.5.0");

  const rewindLog = diagLines.find((l) => l.startsWith("admitted.rewind_zero_sync:"));
  assert.ok(rewindLog);
  assert.match(rewindLog, /admittedCurrentTime=1\.83s/);
  assert.match(rewindLog, /resetCurrentTime=0\.00s/);
  assert.match(rewindLog, /preroll_frames=0/);
  assert.match(rewindLog, /fps=30/);
});

// 28. v1.5.0 `?rtcStable=0`, `?rtcContinuous`, `?rtcFps`, and `?rtcDegrade` Runtime Config Parser
test("v1.5.0 resolveWebRtcRuntimeConfig defaults to fps=30 + rtcStable=true and supports ?rtcStable=0, ?rtcFps=15, ?rtcContinuous=0, and ?rtcDegrade=480p", async () => {
  const defCfg = resolveWebRtcRuntimeConfig("");
  assert.equal(defCfg.rtcStable, true);
  assert.equal(defCfg.fps, 30);
  assert.equal(defCfg.prerollFrames, 0);
  assert.equal(defCfg.admittedResetToZero, true);
  assert.equal(defCfg.sdpBitrateHintsEnabled, true);
  assert.equal(defCfg.minBitrateKbps, 300);
  assert.equal(defCfg.startBitrateKbps, 750);
  assert.equal(defCfg.maxBitrateKbps, 900);
  assert.equal(defCfg.degradeMode, "adaptive");
  assert.equal(defCfg.contentHint, "");
  assert.equal(defCfg.continuousOverride, null);

  const baseCfg = resolveWebRtcRuntimeConfig("?rtcStable=0");
  assert.equal(baseCfg.rtcStable, false);
  assert.equal(baseCfg.fps, 30);
  assert.equal(baseCfg.prerollFrames, 30);
  assert.equal(baseCfg.admittedResetToZero, false);
  assert.equal(baseCfg.sdpBitrateHintsEnabled, false);
  assert.equal(baseCfg.senderMaxBitrateBps, null);
  assert.equal(baseCfg.degradeMode, "browser-default");
  assert.equal(baseCfg.bandwidthSelfRescueEnabled, false);
  assert.ok(baseCfg.disabledFeatures.includes("sdp_fmtp_bitrate_hints_300_750_900"));
  assert.ok(baseCfg.disabledFeatures.includes("sender_maxBitrate_900k"));

  const fallbackSingle15 = resolveWebRtcRuntimeConfig("?rtcContinuous=0&rtcFps=15");
  assert.equal(fallbackSingle15.continuousOverride, false);
  assert.equal(fallbackSingle15.fps, 15);
});

// 29. v1.5.0 `35s` `slr.transcript.done` Wait & High-Water Tail Segment Stitching
test("v1.5.0 waits 35s ($0 extra quota) for slr.transcript.done and stitches high-water tail segments if a transitional delta truncated at 15.7s", () => {
  assert.equal(DEFAULT_FINALIZE_TIMEOUT_MS, 35_000);

  const timers = new Map();
  let nextId = 1;
  const finalUpdates = [];

  const ctrl = createRealtimeProtocolController({
    sourceMode: "loopback",
    sendJson: () => {},
    closeTransport: () => {},
    onTranscriptUpdate: (u) => {
      if (u.isFinal) finalUpdates.push(u);
    },
    setTimer: (fn, ms) => {
      const id = nextId++;
      timers.set(id, { fn, ms });
      return id;
    },
    clearTimer: (id) => timers.delete(id)
  });

  ctrl.onDataChannelOpen();
  ctrl.onDataChannelMessage(JSON.stringify({ type: "session.admitted" }));
  ctrl.onDataChannelMessage(
    JSON.stringify({
      type: "slr.transcript.delta",
      text: "What is an emergency? An emergency is when you have difficulty breathing. It is also an emergency if you have constant chest pressure or pain, feel confused (which is not like before), or have a hard time waking up.",
      segments: [
        { id: "s1", start: 0.0, end: 8.8, status: "final", text: "What is an emergency? An emergency is when you have difficulty breathing." },
        { id: "s2", start: 9.1, end: 15.7, status: "final", text: "It is also an emergency if you have constant chest pressure or pain," },
        { id: "s3", start: 16.0, end: 27.4, status: "tentative", text: "feel confused (which is not like before), or have a hard time waking up." }
      ]
    })
  );
  ctrl.onDataChannelMessage(
    JSON.stringify({
      type: "slr.transcript.delta",
      text: "What is an emergency? An emergency is when you have difficulty breathing. It is also an emergency if you have constant chest pressure or pain,",
      segments: [
        { id: "s1", start: 0.0, end: 8.8, status: "final", text: "What is an emergency? An emergency is when you have difficulty breathing." },
        { id: "s2", start: 9.1, end: 15.7, status: "final", text: "It is also an emergency if you have constant chest pressure or pain," }
      ]
    })
  );

  ctrl.requestStop("Stopping after tail drain");
  const finalizeEntry = [...timers.values()].find((t) => t.ms === 35_000);
  assert.ok(finalizeEntry);
  finalizeEntry.fn();

  assert.equal(finalUpdates.length, 1);
  const extracted = extractStructuredTriage(finalUpdates[0].text, null);
  assert.equal(extracted.redFlags.length, 4);
});

// 30. v1.5.0 Static HTML Verification — `webrtc-continuous-checkbox` Checked by Default & 30fps UI Copy Clean
test("v1.5.0 public/index.html checks Multi-Sentence Continuous Mode by default and aligns all 30fps UI labels with zero stale 15fps/single-utterance copy", async () => {
  const fs = await import("node:fs/promises");
  const html = await fs.readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const cbMatch = /<input[^>]*id="webrtc-continuous-checkbox"[^>]*>/i.exec(html);
  assert.ok(cbMatch, "webrtc-continuous-checkbox must exist in public/index.html");
  assert.ok(/\bchecked\b/i.test(cbMatch[0]), "webrtc-continuous-checkbox MUST be checked by default in v1.5.0");
  assert.match(html, /captureStream\(30\)/);
  assert.match(html, /slr\.fps:\s*30/);
  assert.ok(!/captureStream\(15\)/i.test(html), "Must not leave stale captureStream(15) label in HTML");
  assert.ok(!/single-utterance/i.test(html), "Must not leave stale single-utterance default label in HTML");
});

// 31. NEW v1.5.0 Experiment 2 Live Transcript Regression (`heart attack warning signs... difficulty breathing, pain in chest/jaw/arm, confusion, hard to stay awake, dizzy, nausea` -> >= 4 Red Flags)
test("v1.5.0 extracts >= 4 red flags (5 red flags + nausea GI symptom, 0 false negatives) on Experiment 2 live 30fps continuous transcript", () => {
  const exp2LiveTranscript =
    "Heart attack warning signs include difficulty breathing, pain in the chest, jaw, or arm, confusion, hard to stay awake, feeling dizzy, and nausea.";

  const res = extractStructuredTriage(exp2LiveTranscript, null);
  assert.ok(
    res.redFlags.length >= 4,
    `Expected >= 4 red flags on Experiment 2 live transcript, got ${res.redFlags.length}: ${JSON.stringify(res.redFlags)}`
  );
  assert.equal(res.redFlags.length, 5);
  assert.ok(res.redFlags.some((r) => /Respiratory Distress \/ Dyspnea/i.test(r)));
  assert.ok(res.redFlags.some((r) => /Chest Pain \/ Thoracic Pressure/i.test(r)));
  assert.ok(res.redFlags.some((r) => /Altered Mental Status \/ Confusion/i.test(r)));
  assert.ok(res.redFlags.some((r) => /Difficulty Waking \/ Inability to Stay Awake/i.test(r)));
  assert.match(res.chiefComplaint.value, /GI Symptoms/i);
  assert.equal(res.negatedFindings.length, 0);
});

// 32. v1.5.1 Error Control Transcript ("emergency infection... serious infection... difficulty breathing... not able to wake up...") Must Not Hallucinate False Red Flags, While Exp 2 Keeps 5 Red Flags
test("v1.5.1 error control transcript (infection variant) raises zero false infection/chest/confusion red flags while Experiment 2 keeps 5 red flags", () => {
  const errVariants = [
    "emergency infection... serious infection... difficulty breathing... not able to wake up...",
    "Emergency infection. Serious infection. You have difficulty breathing, and you are not able to wake up.",
    "This is a serious emergency infection."
  ];

  const r1 = extractStructuredTriage(errVariants[0], null);
  assert.equal(r1.redFlags.length, 1, `Expected only 1 genuine breathing red flag, got: ${JSON.stringify(r1.redFlags)}`);
  assert.match(r1.redFlags[0], /Respiratory Distress \/ Dyspnea/i);
  assert.ok(!r1.redFlags.some((r) => /Chest|Confusion|Stroke|Bleeding|Anaphylaxis/i.test(r)));

  const r2 = extractStructuredTriage(errVariants[1], null);
  assert.equal(r2.redFlags.length, 1);
  assert.match(r2.redFlags[0], /Respiratory Distress \/ Dyspnea/i);

  // Pure "emergency infection / serious infection" alone must raise ZERO red flags (never hallucinate sepsis/chest/confusion)
  const rPureInfection = extractStructuredTriage(errVariants[2], null);
  assert.equal(rPureInfection.redFlags.length, 0, "infection/emergency words alone must not hallucinate red flags");
  assert.equal(rPureInfection.chiefComplaint.extracted, false);

  // Experiment 2 control stays at 5 red flags + nausea GI symptom
  const exp2 = extractStructuredTriage(
    "Heart attack warning signs include difficulty breathing, pain in chest, jaw, or arm, confusion, hard to stay awake, feeling dizzy, and nausea.",
    null
  );
  assert.equal(exp2.redFlags.length, 5);
  assert.match(exp2.chiefComplaint.value, /GI Symptoms/i);
});

// 33. v1.5.1 H.264 Hardware Codec Preference (`applyVideoCodecPreference`, W3C Receiver Intersection, Fallback VP8 Preserved, `?rtcCodec=h264|vp8|auto`)
test("v1.5.1 applyVideoCodecPreference prioritizes H264 (42e01f/42001f) ahead of VP8, intersects receiver capabilities to prevent sendonly throw, keeps VP8/RTX fallback, and honors ?rtcCodec", () => {
  assert.equal(DEFAULT_VIDEO_CODEC_PREFERENCE, "h264");
  assert.equal(resolveWebRtcRuntimeConfig("").codecPref, "h264");
  assert.equal(resolveWebRtcRuntimeConfig("?rtcCodec=vp8").codecPref, "vp8");
  assert.equal(resolveWebRtcRuntimeConfig("?rtcCodec=auto").codecPref, "auto");
  assert.equal(resolveWebRtcRuntimeConfig("?rtcStable=0").codecPref, "auto");

  const senderCodecs = [
    { mimeType: "video/VP8", clockRate: 90000 },
    { mimeType: "video/rtx", clockRate: 90000 },
    { mimeType: "video/H264", clockRate: 90000, sdpFmtpLine: "level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=640034" }, // macOS sendonly high profile
    { mimeType: "video/H264", clockRate: 90000, sdpFmtpLine: "level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=42001f" },
    { mimeType: "video/H264", clockRate: 90000, sdpFmtpLine: "level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=42e01f" },
    { mimeType: "video/red", clockRate: 90000 },
    { mimeType: "video/ulpfec", clockRate: 90000 }
  ];
  const receiverCodecs = senderCodecs.filter(
    (c) => !(c.sdpFmtpLine && c.sdpFmtpLine.includes("640034"))
  );

  let appliedList = null;
  const mockTransceiver = {
    setCodecPreferences(list) {
      if (list.some((c) => c.sdpFmtpLine && c.sdpFmtpLine.includes("640034"))) {
        const err = new Error("InvalidModificationError: sendonly codec not in receiver capabilities");
        err.name = "InvalidModificationError";
        throw err;
      }
      appliedList = list;
    }
  };

  const res = applyVideoCodecPreference(mockTransceiver, {
    codecPref: "h264",
    getSenderCapabilities: () => ({ codecs: senderCodecs }),
    getReceiverCapabilities: () => ({ codecs: receiverCodecs })
  });

  assert.equal(res.applied, true);
  assert.ok(appliedList && appliedList.length >= 5);
  assert.equal(appliedList[0].mimeType, "video/H264");
  assert.match(appliedList[0].sdpFmtpLine, /42e01f/);
  assert.equal(appliedList[1].mimeType, "video/H264");
  assert.match(appliedList[1].sdpFmtpLine, /42001f/);
  assert.ok(appliedList.some((c) => c.mimeType === "video/VP8"), "VP8 fallback MUST remain in SDP offer");
  assert.ok(appliedList.some((c) => c.mimeType === "video/rtx"), "RTX MUST remain in SDP offer");

  const vp8Res = applyVideoCodecPreference(mockTransceiver, {
    codecPref: "vp8",
    getSenderCapabilities: () => ({ codecs: senderCodecs }),
    getReceiverCapabilities: () => ({ codecs: receiverCodecs })
  });
  assert.equal(vp8Res.applied, true);
  assert.equal(appliedList[0].mimeType, "video/VP8");
});

// 34. v1.5.1 CPU Stage-1 Instant `480x270@30fps` Latch (`cpu_480p_step_down`, `maxBitrate=680k`) & Zero `480<->640` Oscillation Guard
test("v1.5.1 createBandwidthDegradationMonitor latches 480x270@30fps (680kbps) immediately on lim=cpu or encMs>=31ms despite 850kbps availBr and blocks 640p bounceback oscillation", async () => {
  const steps = [];
  const monCpu = createBandwidthDegradationMonitor({
    enabled: true,
    degradeMode: "adaptive",
    sessionFps: 30,
    sourceVideoWidth: 640,
    onAdaptiveScaleStep: async (payload) => {
      steps.push(payload);
    }
  });

  // Exact v1.5.0 Round 1 pathology: availBr=850kbps (plenty of bandwidth!), lost=0, but lim=cpu, encMs=43.5ms, fps=18.5
  const r1 = await monCpu.evaluateSnapshot({
    foundReport: true,
    framesEncoded: 120,
    frameWidth: 640,
    frameHeight: 360,
    availableOutgoingBitrateKbps: 850,
    measuredBitrateKbps: 610,
    framesPerSecond: 18.5,
    intervalEncodeMs: 43.5,
    avgEncodeMs: 43.5,
    qualityLimitationReason: "cpu"
  });
  assert.equal(r1.action, "cpu_480p_step_down");
  assert.equal(r1.state.adaptiveStepped480p, true);
  assert.equal(r1.state.cpuLatched480p, true);
  assert.equal(steps.length, 1);
  assert.equal(steps[0].profile, "cpu_safe_480p");
  assert.equal(steps[0].maxBitrate, CPU_SAFE_480P_MAX_BITRATE_BPS);
  assert.equal(steps[0].scaleResolutionDownBy, ADAPTIVE_480P_SCALE_DOWN);

  // Even after 480x270 relieves CPU (lim=none, encMs=18ms, fps=30) with availBr=900kbps, MUST NOT bounce back to 640x360!
  for (let i = 1; i <= 4; i += 1) {
    const post = await monCpu.evaluateSnapshot({
      foundReport: true,
      framesEncoded: 120 + i * 45,
      frameWidth: 480,
      frameHeight: 270,
      availableOutgoingBitrateKbps: 900,
      measuredBitrateKbps: 665,
      framesPerSecond: 30.0,
      intervalEncodeMs: 18.2,
      qualityLimitationReason: "none"
    });
    assert.equal(post.action, "none", "cpuLatched480p must stay locked at 480x270 with zero 640p oscillation");
  }
  assert.equal(steps.length, 1);

  // Pure bandwidth step-down restores at most ONCE (maxAdaptiveRestores=1) to prevent 640->480->640->480->640 ping-pong
  const bwSteps = [];
  const monBw = createBandwidthDegradationMonitor({
    enabled: true,
    degradeMode: "adaptive",
    sessionFps: 30,
    sourceVideoWidth: 640,
    maxAdaptiveRestores: 1,
    onAdaptiveScaleStep: async (p) => bwSteps.push(p.targetLabel)
  });
  await monBw.evaluateSnapshot({ foundReport: true, framesEncoded: 45, frameWidth: 640, frameHeight: 360, availableOutgoingBitrateKbps: 310, qualityLimitationReason: "none" });
  await monBw.evaluateSnapshot({ foundReport: true, framesEncoded: 90, frameWidth: 640, frameHeight: 360, availableOutgoingBitrateKbps: 305, qualityLimitationReason: "none" });
  await monBw.evaluateSnapshot({ foundReport: true, framesEncoded: 135, frameWidth: 480, frameHeight: 270, availableOutgoingBitrateKbps: 720, qualityLimitationReason: "none" });
  await monBw.evaluateSnapshot({ foundReport: true, framesEncoded: 180, frameWidth: 480, frameHeight: 270, availableOutgoingBitrateKbps: 760, qualityLimitationReason: "none" });
  // Second dip -> steps to 480x270 again, then stays locked (no second 640p bounce)
  await monBw.evaluateSnapshot({ foundReport: true, framesEncoded: 225, frameWidth: 640, frameHeight: 360, availableOutgoingBitrateKbps: 300, qualityLimitationReason: "none" });
  await monBw.evaluateSnapshot({ foundReport: true, framesEncoded: 270, frameWidth: 640, frameHeight: 360, availableOutgoingBitrateKbps: 295, qualityLimitationReason: "none" });
  await monBw.evaluateSnapshot({ foundReport: true, framesEncoded: 315, frameWidth: 480, frameHeight: 270, availableOutgoingBitrateKbps: 800, qualityLimitationReason: "none" });
  const rNoPingPong = await monBw.evaluateSnapshot({ foundReport: true, framesEncoded: 360, frameWidth: 480, frameHeight: 270, availableOutgoingBitrateKbps: 820, qualityLimitationReason: "none" });
  assert.equal(rNoPingPong.action, "none");
  assert.deepEqual(bwSteps, ["480x270", "640x360", "480x270"]);
});

// 35. v1.5.1 CPU Stage-2 Early (`<35%`) Auto-Reopen (`cpu_stage2_reopen` -> `cpu_safe_480p`) vs `>=35%` / `1/1` Guardrail
test("v1.5.1 triggers cpu_stage2_reopen (cpu_safe_480p from 0.0s, max 1/1) only when severe CPU frame drop persists after 480p step-down at <35% progress", async () => {
  assert.equal(MAX_CPU_REOPEN_PROGRESS_RATIO, 0.35);

  const reopens = [];
  const monEarly = createBandwidthDegradationMonitor({
    enabled: true,
    degradeMode: "adaptive",
    sessionFps: 30,
    sourceVideoWidth: 640,
    allowAutoReopen: true,
    autoRetryCount: 0,
    getClipProgressRatio: () => 0.22,
    onStage2AutoReopen: async (ctx) => reopens.push(ctx)
  });

  // Poll 1: steps 640x360 -> 480x270 on CPU overload
  const s1 = await monEarly.evaluateSnapshot({
    foundReport: true,
    framesEncoded: 45,
    frameWidth: 640,
    frameHeight: 360,
    availableOutgoingBitrateKbps: 820,
    framesPerSecond: 18.0,
    intervalEncodeMs: 44.0,
    qualityLimitationReason: "cpu"
  });
  assert.equal(s1.action, "cpu_480p_step_down");
  assert.equal(reopens.length, 0);

  // Polls 2 & 3 at 480x270: severe CPU starvation STILL persists (fps=17.5, encMs=46ms) while progress=22% (<35%)
  const s2 = await monEarly.evaluateSnapshot({
    foundReport: true,
    framesEncoded: 72,
    frameWidth: 480,
    frameHeight: 270,
    availableOutgoingBitrateKbps: 860,
    framesPerSecond: 17.5,
    intervalEncodeMs: 46.0,
    qualityLimitationReason: "cpu"
  });
  assert.equal(s2.action, "none");
  const s3 = await monEarly.evaluateSnapshot({
    foundReport: true,
    framesEncoded: 98,
    frameWidth: 480,
    frameHeight: 270,
    availableOutgoingBitrateKbps: 880,
    framesPerSecond: 17.0,
    intervalEncodeMs: 47.5,
    qualityLimitationReason: "cpu"
  });
  assert.equal(s3.action, "cpu_stage2_reopen");
  assert.equal(reopens.length, 1);
  assert.equal(reopens[0].reopenProfile, "cpu_safe_480p");
  assert.equal(reopens[0].reason, "cpu_overload");

  // Past 35% progress (e.g. 48%): latches cleanly WITHOUT reopening or burning mid-clip quota
  let lateReopens = 0;
  const monLate = createBandwidthDegradationMonitor({
    enabled: true,
    degradeMode: "480p",
    initialCpuLatched: true,
    sessionFps: 30,
    sourceVideoWidth: 640,
    allowAutoReopen: true,
    autoRetryCount: 0,
    getClipProgressRatio: () => 0.48,
    onStage2AutoReopen: async () => { lateReopens += 1; }
  });
  await monLate.evaluateSnapshot({ foundReport: true, framesEncoded: 280, frameWidth: 480, frameHeight: 270, framesPerSecond: 18.0, intervalEncodeMs: 42.0, qualityLimitationReason: "cpu" });
  const lateRes = await monLate.evaluateSnapshot({ foundReport: true, framesEncoded: 307, frameWidth: 480, frameHeight: 270, framesPerSecond: 17.5, intervalEncodeMs: 43.0, qualityLimitationReason: "cpu" });
  assert.equal(lateReopens, 0);
  assert.equal(lateRes.action, "cpu_stage2_latched");
  assert.equal(lateRes.skipReason, "clip_past_35pct_cpu_threshold");
});

// 36. v1.5.1 Interval `encMs`, `powerEfficient`, Newly-Locked Final Segment Log, and `summarizeSessionTransportAttribution` Verdict
test("v1.5.1 readOutboundVideoStats computes 1.5s intervalEncodeMs + powerEfficient and summarizeSessionTransportAttribution separates LOCAL_CPU_BOTTLENECK vs NETWORK_BWE_CONSTRAINED vs CLEAN_TRANSPORT", async () => {
  const pc = {
    async getStats() {
      return new Map([
        ["c_h264", { id: "c_h264", type: "codec", mimeType: "video/H264", clockRate: 90000, sdpFmtpLine: "profile-level-id=42e01f" }],
        [
          "out_v",
          {
            id: "out_v",
            type: "outbound-rtp",
            timestamp: 6_000,
            mid: "1",
            kind: "video",
            codecId: "c_h264",
            framesEncoded: 130,
            framesSent: 130,
            bytesSent: 320_000,
            frameWidth: 640,
            frameHeight: 360,
            framesPerSecond: 19.0,
            totalEncodeTime: 2.35, // prev was 1.00 at framesEncoded=100 -> dEnc=30, dTime=1.35s -> 45.0ms interval!
            qualityLimitationReason: "cpu",
            qualityLimitationDurations: { none: 3.8, bandwidth: 0.0, cpu: 1.7, other: 0.0 },
            encoderImplementation: "libvpx",
            powerEfficient: false
          }
        ]
      ]);
    }
  };
  const snap = await readOutboundVideoStats(pc, {
    timestampMs: 4_500,
    bytesSent: 200_000,
    framesSent: 100,
    framesEncoded: 100,
    qpSum: 2000,
    totalEncodeTime: 1.0,
    cpuLimDurationSec: 0.5
  });
  assert.equal(snap.intervalEncodeMs, 45.0);
  assert.equal(snap.avgEncodeMs, 45.0);
  assert.equal(snap.cpuLimDeltaSec, 1.2);
  assert.equal(snap.powerEfficient, false);
  assert.match(snap.perReportSummary, /pwrEff=false/);

  // Verdict 1: v1.5.0 Round 1 -> LOCAL_CPU_BOTTLENECK
  const vCpu = summarizeSessionTransportAttribution({
    finalSnap: {
      framesSent: 696,
      codecShortName: "VP8",
      encoderImplementation: "libvpx",
      powerEfficient: false,
      availableOutgoingBitrateKbps: 900,
      qualityLimitationReason: "none",
      qualityLimitationDurations: { cpu: 4.6, bandwidth: 0.0 }
    },
    expectedDurationSec: 28,
    sessionFps: 30,
    peakEncMs: 52.0,
    minMeasuredFps: 17.5
  });
  assert.equal(vCpu.verdict, "LOCAL_CPU_BOTTLENECK");

  // Verdict 2: Uplink BWE drop -> NETWORK_BWE_CONSTRAINED
  const vBw = summarizeSessionTransportAttribution({
    finalSnap: {
      framesSent: 790,
      codecShortName: "H264",
      encoderImplementation: "ExternalEncoder",
      powerEfficient: true,
      availableOutgoingBitrateKbps: 290,
      qualityLimitationReason: "bandwidth",
      qualityLimitationDurations: { cpu: 0.0, bandwidth: 6.2 }
    },
    expectedDurationSec: 28,
    sessionFps: 30,
    peakEncMs: 5.2,
    minMeasuredFps: 28.5
  });
  assert.equal(vBw.verdict, "NETWORK_BWE_CONSTRAINED");

  // Verdict 3: Healthy H264 hardware stream -> CLEAN_TRANSPORT (any recognition error is server-side model variance)
  const vClean = summarizeSessionTransportAttribution({
    finalSnap: {
      framesSent: 822,
      codecShortName: "H264",
      encoderImplementation: "ExternalEncoder",
      powerEfficient: true,
      availableOutgoingBitrateKbps: 900,
      qualityLimitationReason: "none",
      qualityLimitationDurations: { cpu: 0.0, bandwidth: 0.1 }
    },
    expectedDurationSec: 28,
    sessionFps: 30,
    peakEncMs: 4.8,
    minMeasuredFps: 29.4
  });
  assert.equal(vClean.verdict, "CLEAN_TRANSPORT");
});
