// Automated verification tests for SignIntake MD (v1.3 Final Release)

import test from "node:test";
import assert from "node:assert/strict";

import {
  extractStructuredTriage,
  buildVttFromSegments
} from "../public/triage-extractor.js";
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

test("v1.3 Sample 1 CDC Emergency Quartet triggers all 4 clinical red flags accurately", () => {
  const redFlagText = PUBLIC_DOMAIN_ASL_SAMPLES[0].demoResult.text;
  const res = extractStructuredTriage(redFlagText, 8);

  assert.equal(res.redFlags.length, 4);
  assert.match(res.chiefComplaint.value, /Respiratory Distress/i);
  assert.match(res.chiefComplaint.value, /Chest Pain/i);
  assert.match(res.chiefComplaint.value, /Altered Mental Status/i);
  assert.match(res.chiefComplaint.value, /Cyanosis/i);
  assert.match(res.bodyLocation.value, /Chest/i);
  assert.match(res.bodyLocation.value, /Lips \/ Face/i);
  assert.match(res.painSeverity.value, /8 \/ 10/);
});

test("v1.3 negation detector blocks false alarms on negated confusion, cyanosis, and breathing", () => {
  const negated =
    "Patient has a mild cough since yesterday, but no difficulty breathing, no chest pressure, not confused, and without bluish lips.";
  const res = extractStructuredTriage(negated, null);

  assert.equal(res.redFlags.length, 0);
  assert.ok(res.negatedFindings.length >= 4);
  assert.match(res.chiefComplaint.value, /Cough/i);
  assert.match(res.chiefComplaint.value, /Pertinent negatives/i);
});

test("v1.3 Sample 3 zero-symptom control clip raises zero red flags and guides nurse to quick prompts", () => {
  const handwashing = PUBLIC_DOMAIN_ASL_SAMPLES[2].demoResult.text;
  const res = extractStructuredTriage(handwashing, null);

  assert.equal(res.redFlags.length, 0);
  assert.equal(res.chiefComplaint.extracted, false);
  assert.match(res.chiefComplaint.value, /tap an ASL Quick Prompt below/i);
});

test("v1.3 NURSE_QUICK_PROMPTS contains 4 concise ER prompts with prerenderedPath mappings", () => {
  assert.equal(NURSE_QUICK_PROMPTS.length, 4);
  for (const p of NURSE_QUICK_PROMPTS) {
    assert.ok(p.text.split(/\s+/).length <= 12);
    assert.match(p.prerenderedPath, /^\/avatars\/.+\.mp4$/);
  }
});

test("API handlers degrade cleanly to transparent Demo Mode when SIGN_SPEAK_API_KEY is unset", async () => {
  delete process.env.SIGN_SPEAK_API_KEY;

  const rHealth = createMockRes();
  await healthHandler({ method: "GET", url: "/api/health", headers: {} }, rHealth);
  assert.equal(rHealth.statusCode, 200);
  assert.equal(rHealth.json().configured, false);

  const rTrans = createMockRes();
  await translateHandler(
    { method: "POST", url: "/api/translate", headers: {}, body: { inputType: "url", url: "https://example.com/a.mp4" } },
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
