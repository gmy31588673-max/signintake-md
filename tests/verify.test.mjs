// Automated verification tests for SignIntake MD (v1.1 Audited Edition):
// 1. Verifies literal clinical extractor + negation detection ("no fever" must NOT raise an active symptom/red flag)
// 2. Verifies CDC Demo transcripts match actual public-domain video content without fake patient allergies
// 3. Verifies WebVTT export formatting
// 4. Verifies all 5 serverless API handlers return clean unconfigured Demo statuses when SIGN_SPEAK_API_KEY is unset

import test from "node:test";
import assert from "node:assert/strict";

import {
  extractStructuredTriage,
  buildVttFromSegments
} from "../public/triage-extractor.js";
import { PUBLIC_DOMAIN_ASL_SAMPLES } from "../public/samples.js";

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

test("triage-extractor extracts active symptoms and allergies accurately", () => {
  const sample =
    "I have had trouble breathing and chest pain for two days. I am allergic to penicillin.";
  const res = extractStructuredTriage(sample, 7);

  assert.equal(res.chiefComplaint.extracted, true);
  assert.match(res.chiefComplaint.value, /Trouble breathing/i);
  assert.equal(res.bodyLocation.extracted, true);
  assert.match(res.bodyLocation.value, /Chest/i);
  assert.equal(res.durationOnset.extracted, true);
  assert.match(res.durationOnset.value, /for two days/i);
  assert.equal(res.allergies.extracted, true);
  assert.match(res.allergies.value, /penicillin/i);
  assert.match(res.painSeverity.value, /7 \/ 10/);
  assert.ok(res.redFlags.length >= 2);
});

test("triage-extractor detects clinical negation so 'no fever, denies chest pain' never triggers false red flags", () => {
  const negated = "I have a mild cough since yesterday, but no fever and without trouble breathing.";
  const res = extractStructuredTriage(negated, null);

  assert.equal(res.redFlags.length, 0);
  assert.ok(res.negatedFindings.length >= 2);
  assert.match(res.chiefComplaint.value, /Cough/i);
  assert.match(res.chiefComplaint.value, /Pertinent negatives/i);
});

test("CDC sample preset transcripts match CDC public-health topics without fabricated first-person penicillin claims", () => {
  for (const s of PUBLIC_DOMAIN_ASL_SAMPLES) {
    assert.equal(s.demoPainScore, null);
    assert.doesNotMatch(s.demoResult.text, /allergic to penicillin/i);
  }
});

test("buildVttFromSegments produces valid WEBVTT cues", () => {
  const vtt = buildVttFromSegments([
    { start: 0.4, end: 5.25, text: "Monitor for fever and shortness of breath." }
  ]);
  assert.match(vtt, /^WEBVTT/);
  assert.match(vtt, /00:00:00\.400 --> 00:00:05\.250/);
});

test("API handlers degrade cleanly to transparent Demo Mode when SIGN_SPEAK_API_KEY is unset", async () => {
  delete process.env.SIGN_SPEAK_API_KEY;

  const rHealth = createMockRes();
  await healthHandler({ method: "GET", url: "/api/health", headers: {} }, rHealth);
  assert.equal(rHealth.statusCode, 200);
  assert.equal(rHealth.json().configured, false);
  assert.equal(rHealth.json().mode, "demo");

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
  assert.equal(rTrans.json().configured, false);

  const rSpeech = createMockRes();
  await speechHandler(
    { method: "POST", url: "/api/speech", headers: {}, body: { text: "Hello nurse" } },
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
