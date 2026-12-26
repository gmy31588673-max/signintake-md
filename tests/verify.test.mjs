// Automated verification suite for SignIntake MD (v1.4.4 Audio-First SDP, Play-Before-Capture & Multi-Entry RTP Stats)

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
        muted: paused, // Real Chromium marks track muted if captured while paused!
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
test("v1.4.4 CDC Emergency Quartet triggers all 4 clinical red flags (Sample 1 & qo9CbXNvNRw variants)", () => {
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
test("v1.4.4 P0 emergency lexicon detects Stroke FAST, Seizure/Concussion, Airway Anaphylaxis, and Severe Bleeding", () => {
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

// 3. Expanded P1 Chief Complaints & P2 History
test("v1.4.4 P1 & P2 lexicon extracts headache + stomach ache / GI nausea-vomiting and P2 history with zero false red flags", () => {
  const stressSomatic = extractStructuredTriage(
    "When I feel stressed and anxious, I get headaches and stomach aches, sometimes feeling nauseous.",
    4
  );
  assert.equal(stressSomatic.redFlags.length, 0);
  assert.match(stressSomatic.chiefComplaint.value, /Headache \/ Migraine/i);
  assert.match(stressSomatic.chiefComplaint.value, /GI Symptoms/i);

  const p1p2 = extractStructuredTriage(
    "I am pregnant and have asthma, diabetes, heart disease, and high blood pressure. Today I have a sore throat, muscle aches, very tired, loss of smell, runny nose, and a sprained ankle.",
    3
  );
  assert.equal(p1p2.redFlags.length, 0);
  assert.equal(p1p2.clinicalContext.length, 5);
});

// 4. Clause-Level Coordinated Negation & Post-Position ASL Negation
test("v1.4.4 negation guardrail blocks coordinated list negations and post-position none/gone/resolved while preserving affirmative resets", () => {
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
test("v1.4.4 Sample 3 zero-symptom control clip raises zero red flags and zero hallucinated complaints", () => {
  const handwashing = PUBLIC_DOMAIN_ASL_SAMPLES[2].demoResult.text;
  const res = extractStructuredTriage(handwashing, null);
  assert.equal(res.redFlags.length, 0);
  assert.equal(res.chiefComplaint.extracted, false);
  assert.equal(NURSE_QUICK_PROMPTS.length, 4);
  assert.match(buildVttFromSegments(PUBLIC_DOMAIN_ASL_SAMPLES[0].demoResult.segments), /^WEBVTT/);
});

// 6. Loopback Clip Selector & Guardrails
test("v1.4.4 Loopback selector resolves Sample 1/2/3 and validates Local Unseen File size/duration fuses & cost estimates", () => {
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

// 7. WebRTC DataChannel Protocol Contract
test("v1.4.4 WebRTC DataChannel protocol sends unique top-level event_id on slr.start/slr.stop and awaits slr.transcript.done", () => {
  const genId = createClientEventIdGenerator();
  assert.notEqual(genId(), genId());

  const sentPackets = [];
  let closed = false;
  const controller = createRealtimeProtocolController({
    sourceMode: "loopback",
    sendJson: (p) => sentPackets.push(p),
    closeTransport: () => {
      closed = true;
    },
    setTimer: () => 1,
    clearTimer: () => {}
  });

  controller.onDataChannelOpen();
  controller.onDataChannelMessage(JSON.stringify({ type: "session.admitted" }));
  assert.equal(sentPackets.length, 1);
  assert.deepEqual(Object.keys(sentPackets[0]).sort(), ["event_id", "type"]);
  assert.equal(sentPackets[0].type, "slr.start");

  controller.requestStop("done");
  assert.equal(sentPackets.length, 2);
  assert.deepEqual(Object.keys(sentPackets[1]).sort(), ["event_id", "type"]);
  assert.equal(sentPackets[1].type, "slr.stop");
  assert.notEqual(sentPackets[0].event_id, sentPackets[1].event_id);
  assert.equal(closed, false);

  controller.onDataChannelMessage(
    JSON.stringify({
      type: "slr.transcript.done",
      text: "Difficulty breathing and chest pain."
    })
  );
  assert.equal(controller.getPhase(), "completed");
  assert.equal(closed, true);
});

// 8. Secret Redaction
test("v1.4.4 diagnostics logger scrubs all s8k_sk_ / s8k_cs_ / Bearer secrets", () => {
  const clean = redactSecretsInDiagText(
    "s8k_sk_SECRET123 and s8k_cs_CLIENT456 Bearer s8k_cs_CLIENT456"
  );
  assert.ok(!clean.includes("s8k_sk_"));
  assert.ok(!clean.includes("s8k_cs_"));
  assert.match(clean, /\[REDACTED_TOKEN\]/);
});

// 9. NEW v1.4.4 Test: Video Visibility Detection & Play-BEFORE-captureStream(30) Timing
test("v1.4.4 inspectVideoElementVisibility rejects hidden/0x0 video elements and prepareLoopbackMediaStream executes video.play() BEFORE video.captureStream(30) with zero seek", async () => {
  // Hidden / 0x0 video rejected immediately with clear diagnostic
  const zeroSizeVideo = createMockVideoElement({ rectWidth: 0, rectHeight: 0 });
  const visZero = inspectVideoElementVisibility(zeroSizeVideo);
  assert.equal(visZero.visible, false);
  assert.match(visZero.reason, /zero layout size/);

  await assert.rejects(
    () =>
      prepareLoopbackMediaStream(
        zeroSizeVideo,
        resolveLoopbackSourceDescriptor({ sourceKey: "sample-1" }),
        { checkAssetFn: async () => true }
      ),
    /not visible for captureStream/
  );

  // Visible 640x360 video runs `play()` BEFORE `captureStream(30)` so track is un-muted (`muted: false`)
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
  assert.equal(visibleVideo.playbackRate, 1.0); // Pure 1.0x continuous playback like v1.4 (no pause/crawl)
  assert.equal(visibleVideo._stats().seekWriteCount, 0);

  // Fast admission (<=2.0s): keeps continuous playback with ZERO seek and ZERO pause
  await prep.startPlaybackOnAdmitted();
  assert.equal(visibleVideo.paused, false);
  assert.equal(visibleVideo._stats().seekWriteCount, 0);

  // Hidden display:none check also rejected
  const displayNoneVideo = createMockVideoElement({ rectWidth: 640, rectHeight: 360, cssDisplay: "none" });
  const visDisplayNone = inspectVideoElementVisibility(displayNoneVideo);
  assert.equal(visDisplayNone.visible, false);
  assert.match(visDisplayNone.reason, /display=none/);
});

// 10. NEW v1.4.4 Test: Official Sign-Speak `m=audio` Before `m=video` Transceiver Ordering, `sendonly` Direction, Encodings Activation & SDP Parser
test("v1.4.4 configurePeerMediaTransceivers adds audio transceiver BEFORE video track, sets video direction=sendonly, activates dormant encodings, and parses SDP m=video codecs", async () => {
  const operations = [];
  const transceivers = [];
  const senders = [];
  let setParamsCalled = false;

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
        _params: {
          encodings: [{ active: false, maxBitrate: 1200000 }]
        },
        getParameters() {
          return this._params;
        },
        async setParameters(next) {
          setParamsCalled = true;
          this._params = next;
        },
        async replaceTrack(nt) {
          this.track = nt;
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

  const mockTrack = {
    id: "track_vid_main",
    kind: "video",
    readyState: "live",
    muted: false,
    enabled: false
  };
  const logs = [];
  const { sender, audioTransceiver, videoTransceiver } = await configurePeerMediaTransceivers(
    mockPc,
    { getAudioTracks: () => [], getVideoTracks: () => [mockTrack] },
    (tag, summary) => logs.push({ tag, summary }),
    { videoDirection: "sendonly" }
  );

  // 1. Audio transceiver MUST be added BEFORE video track!
  assert.deepEqual(operations, ["addTransceiver:audio", "addTrack:video"]);
  assert.ok(audioTransceiver);
  assert.equal(transceivers[0].receiver.track.kind, "audio");
  assert.equal(transceivers[1].receiver.track.kind, "video");

  // 2. Video transceiver direction MUST be set to sendonly & encodings re-activated
  assert.equal(videoTransceiver.direction, "sendonly");
  assert.equal(setParamsCalled, true);
  assert.equal(sender.getParameters().encodings[0].active, true);
  assert.equal(mockTrack.enabled, true);

  // 3. SDP parser verifies m=audio (#0) -> m=video (#1) order and extracts video codecs
  const sampleSdp = [
    "v=0",
    "m=audio 9 UDP/TLS/RTP/SAVPF 111",
    "a=mid:0",
    "a=sendrecv",
    "a=rtpmap:111 opus/48000/2",
    "m=video 9 UDP/TLS/RTP/SAVPF 96 97 102",
    "a=mid:1",
    "a=sendonly",
    "a=rtpmap:96 VP8/90000",
    "a=rtpmap:97 rtx/90000",
    "a=rtpmap:102 H264/90000",
    "m=application 9 UDP/DTLS/SCTP webrtc-datachannel",
    "a=mid:2"
  ].join("\r\n");

  const parsed = summarizeSdpMediaSections(sampleSdp);
  assert.equal(parsed.hasAudioFirstVideoSecond, true);
  assert.deepEqual(parsed.videoCodecs, ["VP8", "H264"]);
  assert.equal(parsed.videoSection.direction, "sendonly");
});

// 11. NEW v1.4.4 Test: Multi-Entry `outbound-rtp` Enumeration (Audio mid=0 with 0 bytes NEVER hides Video mid=1 framesSent > 0) + Media Pipeline Probe
test("v1.4.4 readOutboundVideoStats enumerates all outbound-rtp entries without false-zeroing on audio/simulcast and collectMediaPipelineDiagnostics tracks currentTime delta", async () => {
  const mockPc = {
    getTransceivers: () => [
      { mid: "0", direction: "sendrecv", currentDirection: "inactive", receiver: { track: { kind: "audio" } } },
      { mid: "1", direction: "sendonly", currentDirection: "sendonly", sender: { track: { kind: "video" } } }
    ],
    async getStats() {
      return new Map([
        // Entry #0: Audio m-line (0 packets, 0 frames!) — previously could mislead single-entry readers!
        [
          "OT_audio_0",
          {
            id: "OT_audio_0",
            type: "outbound-rtp",
            mid: "0",
            kind: "audio",
            ssrc: 111001,
            packetsSent: 0,
            bytesSent: 0
          }
        ],
        // Entry #1: Dormant simulcast / RTX video report with 0 frames
        [
          "OT_video_idle",
          {
            id: "OT_video_idle",
            type: "outbound-rtp",
            mid: "1",
            kind: "video",
            ssrc: 222001,
            framesEncoded: 0,
            framesSent: 0,
            packetsSent: 0,
            bytesSent: 0
          }
        ],
        // Entry #2: Active video outbound-rtp report sending real frames!
        [
          "OT_video_active",
          {
            id: "OT_video_active",
            type: "outbound-rtp",
            mid: "1",
            kind: "video",
            ssrc: 222002,
            framesEncoded: 94,
            framesSent: 93,
            packetsSent: 340,
            bytesSent: 428900,
            frameWidth: 640,
            frameHeight: 360,
            qualityLimitationReason: "none",
            encoderImplementation: "libvpx"
          }
        ]
      ]);
    }
  };

  const snap = await readOutboundVideoStats(mockPc);
  assert.equal(snap.allOutboundReports.length, 3);
  assert.equal(snap.framesSent, 93);
  assert.equal(snap.framesEncoded, 94);
  assert.equal(snap.bytesSent, 428900);
  assert.match(snap.perReportSummary, /\[#0 audio mid=0/);
  assert.match(snap.perReportSummary, /\[#1 video mid=1/);
  assert.match(snap.perReportSummary, /\[#2 video mid=1 .* framesSent=93/);

  // Verify media pipeline diagnostic probe tracks currentTime increment, track muted/enabled, and sender track id
  const vid = createMockVideoElement({ duration: 28, videoWidth: 640, videoHeight: 360 });
  await vid.play();
  const { videoTrack } = captureVideoElementStream(vid, 30);
  const t0 = vid.currentTime;
  vid.advanceClock(1.5);

  const probe = collectMediaPipelineDiagnostics({
    video: vid,
    track: videoTrack,
    sender: { track: videoTrack, getParameters: () => ({ encodings: [{ active: true }] }) },
    pc: mockPc,
    prevVideoTime: t0
  });
  assert.equal(probe.videoPaused, false);
  assert.equal(probe.videoWidth, 640);
  assert.ok(probe.timeDelta > 1.4);
  assert.equal(probe.trackMuted, false);
  assert.equal(probe.trackEnabled, true);
  assert.equal(probe.senderTrackId, videoTrack.id);
  assert.match(probe.summary, /dt=\+1\.50s/);
  assert.match(probe.summary, /video:mid=1\/sendonly->sendonly/);
});

// 12. Watchdog 3s Zero-Frame `replaceTrack` Recovery & Persistent-Zero Transceiver Diagnostic
test("v1.4.4 watchdog recovers via replaceTrack() when framesSent=0 at 3s and diagnoses inactive video transceiver if still 0", async () => {
  let frames = 0;
  const sender = {
    track: { id: "initial_track", readyState: "live", muted: true, enabled: true },
    async replaceTrack(nt) {
      this.track = nt;
      frames = 68;
    }
  };
  const pc = {
    getTransceivers: () => [
      { mid: "0", direction: "sendrecv", currentDirection: "inactive", receiver: { track: { kind: "audio" } } },
      { mid: "1", direction: "sendonly", currentDirection: "sendonly", sender }
    ],
    async getStats() {
      return new Map([
        ["a0", { id: "a0", type: "outbound-rtp", mid: "0", kind: "audio", packetsSent: 0, bytesSent: 0 }],
        ["v1", { id: "v1", type: "outbound-rtp", mid: "1", kind: "video", framesEncoded: frames, framesSent: frames, bytesSent: frames * 3800 }]
      ]);
    }
  };

  const recoveries = [];
  const wd = createOutboundFramesWatchdog({
    pc,
    sender,
    recaptureTrack: async () => ({
      videoTrack: { id: "fresh_playing_track", readyState: "live", muted: false, enabled: true }
    }),
    onRecovered: (m) => recoveries.push(m),
    setTimer: () => 1,
    clearTimer: () => {},
    setTick: () => 2,
    clearTick: () => {}
  });

  await wd.runThreeSecondCheck();
  assert.equal(wd.getState().replaceSucceeded, true);
  await wd.runPostReplaceVerification();
  assert.equal(wd.getState().recoveredAfterReplace, true);
  assert.equal(recoveries.length, 1);
  wd.stop();
});

// 13. Backend API Handlers Transparent Demo Fallback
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
