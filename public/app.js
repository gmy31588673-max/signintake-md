// SignIntake MD — Main Frontend Controller (v1.1 Audited Edition)
// Key safety & UX hardening applied:
//   1. Quota Bomb Guard: Blocks accidental submission of full 3-minute Wikimedia archives to live API
//      unless 15–18s local trimmed clips (/clips/*.mp4) are deployed (with explicit single-run override).
//   2. Honest Sample Alignment: Demo transcripts match actual CDC video topics and never auto-fake pain scores.
//   3. Deaf Patient Read-Back Confirmation Gate: Patient confirms or flags the English translation before nurse handoff.
//   4. IRIS 5 Glimpse vs. Gaze Side-by-Side Comparison: Highlights IRIS 5 speed vs. accuracy tiers in 1 click.
//   5. Clean WAI-ARIA Keyboard Navigation (Left/Right arrow keys on tabs and radio groups) & zero CORS video tainting.

import { PUBLIC_DOMAIN_ASL_SAMPLES, NURSE_QUICK_PROMPTS } from "./samples.js";
import { extractStructuredTriage, buildVttFromSegments } from "./triage-extractor.js";

const state = {
  serverConfigured: false,
  selectedSampleId: PUBLIC_DOMAIN_ASL_SAMPLES[0].id,
  selectedPainLevel: null,
  patientVerification: "pending", // "pending" | "confirmed" | "flagged"
  uploadedFile: null,
  currentTranscript: "",
  currentSegments: [],
  currentProvenance: "none", // "live" | "live_cached" | "demo"
  webrtcPc: null,
  webrtcDc: null,
  webrtcStream: null,
  webrtcTimerId: null
};

const el = (id) => document.getElementById(id);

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

function updateTelemetry({ endpoint, latencyMs, jobId, modeFlag, quotaDetail }) {
  if (endpoint) el("diag-last-endpoint").textContent = endpoint;
  if (typeof latencyMs === "number") el("diag-latency").textContent = `${latencyMs} ms`;
  if (jobId) el("diag-job-id").textContent = `Job / Session ID: ${jobId}`;
  if (modeFlag) el("diag-mode-flag").textContent = modeFlag;
  if (quotaDetail) el("diag-quota-detail").textContent = quotaDetail;
}

function setRecognitionStatus(label, variant = "idle") {
  const pill = el("recognition-state-pill");
  pill.textContent = label;
  pill.className = `state-chip state-${variant}`;
}

function setProvenanceBadge(mode) {
  state.currentProvenance = mode;
  const badge = el("data-provenance-badge");
  if (mode === "live") {
    badge.textContent = "VERIFIED LIVE · Sign-Speak IRIS 5";
    badge.className = "data-badge badge-live";
  } else if (mode === "live_cached") {
    badge.textContent = "LIVE API CACHED · Quota Saver";
    badge.className = "data-badge badge-live";
  } else if (mode === "demo") {
    badge.textContent = "DEMO DATA · CDC Reference Excerpt";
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
        )}. Built-in samples remain testable with labeled CDC reference data.`
      );
    } else {
      connBadge.className = "status-pill status-demo";
      connText.textContent = "Demo Mode (Awaiting API Key)";
      el("diag-auth-status").textContent = "Unconfigured (Demo Mode Active)";
      showBanner(
        "DEMO MODE — Preset CDC Reference Data Active",
        "<code>SIGN_SPEAK_API_KEY</code> is not set on the server yet. Click any CDC public-domain sample below to test the full triage loop with clearly labeled <strong>Demo Data</strong>. Add your key in Vercel Environment Variables to switch automatically to live IRIS 5 calls."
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
    showBanner(
      "DEMO MODE — Offline Preview",
      "Backend health endpoint was unreachable. Running with labeled CDC Public-Domain Demo Data."
    );
  }
}

// 2. Render Sample Cards, Pain Scale, Nurse Quick Prompts, and Arrow-Key Radio Navigation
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
      submitNurseAvatarPrompt(prompt.text);
    });
    quickRow.appendChild(cBtn);
  });

  loadSampleVideoPreview(PUBLIC_DOMAIN_ASL_SAMPLES[0]);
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
  } catch {
    // Fall back to Wikimedia Commons preview URL
  }
  return { url: sample.directMediaUrl, isLocalTrim: false };
}

async function loadSampleVideoPreview(sample) {
  const video = el("patient-video");
  video.srcObject = null;
  video.controls = true;

  const resolved = await resolvePlayableSampleUrl(sample);
  const fragment = resolved.isLocalTrim
    ? ""
    : `#t=${sample.clipStartSec},${sample.clipEndSec}`;
  video.src = `${resolved.url}${fragment}`;

  const trimStatus = resolved.isLocalTrim
    ? "15–18s quota-safe trimmed clip ready"
    : "Streaming Wikimedia Commons archive excerpt (deploy /clips/*.mp4 before live batch runs to save quota)";

  el("sample-attribution-line").innerHTML = `${escapeHtml(sample.attribution)} · <em>${escapeHtml(
    trimStatus
  )}</em> · <a href="${escapeHtml(
    sample.wikimediaPageUrl
  )}" target="_blank" rel="noopener noreferrer">Verify Public-Domain Source</a>`;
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
    renderTriageOutput(state.currentTranscript, state.currentSegments, state.currentProvenance, false);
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
    nurseField.textContent = "✕ FLAGGED BY PATIENT — Do not chart; summon Certified Deaf Interpreter";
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

  const prefix = provenance === "demo" ? "[DEMO DATA] " : "";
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
    // Keep patient-flagged warning visible
  } else if (extracted.redFlags.length > 0) {
    const demoNote = provenance === "demo" ? " (Demo Reference)" : "";
    alertBox.textContent = `HIGH-PRIORITY TRIAGE FLAGS${demoNote}: ${extracted.redFlags.join(" · ")}`;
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

    const timeBtn = document.createElement("button");
    timeBtn.type = "button";
    timeBtn.className = "segment-time-btn";
    const startSec = Number(seg.start) || 0;
    const endSec = Number(seg.end) || startSec + 2.5;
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

// 5. Poll async translation job until completed
async function pollTranslationJob(jobId, cacheKey = "") {
  const maxPolls = 45;
  for (let attempt = 1; attempt <= maxPolls; attempt += 1) {
    setRecognitionStatus(`IRIS 5 translating (${attempt}s)...`, "working");
    await new Promise((r) => setTimeout(r, 1300));

    const query = new URLSearchParams({ id: jobId });
    if (cacheKey) query.set("cacheKey", cacheKey);
    const res = await fetch(`/api/translate?${query.toString()}`);
    const payload = await res.json();

    updateTelemetry({
      endpoint: payload.endpoint || `GET /v1/sign/translations/${jobId}`,
      latencyMs: payload.latencyMs,
      jobId,
      modeFlag: `Status: ${payload.job?.status || "error"}`
    });

    if (!res.ok || !payload.ok) {
      throw new Error(payload.error || "Failed polling Sign-Speak translation job.");
    }

    const job = payload.job;
    if (job.status === "completed") {
      return job;
    }
    if (job.status === "failed" || job.status === "canceled") {
      throw new Error(job.error?.message || `Translation job ${job.status}.`);
    }
  }
  throw new Error("Translation timed out waiting for completion.");
}

function runSampleDemoFallback(sample, reasonNotice) {
  setRecognitionStatus("Demo Data Loaded (Not Live API)", "done");
  renderTriageOutput(sample.demoResult.text, sample.demoResult.segments, "demo");
  updateTelemetry({
    endpoint: "Demo Preset Fallback (No live API call)",
    latencyMs: 0,
    jobId: sample.demoResult.id,
    modeFlag: reasonNotice || "DEMO DATA"
  });
}

// Helper to run a single model translation against a verified URL
async function runSingleUrlTranslation(url, model, sampleId, forceLive = false) {
  const started = Date.now();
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
    return { job: data.job, elapsedMs: Date.now() - started, cached: true, endpoint: data.endpoint };
  }
  const completedJob =
    data.job?.status === "completed"
      ? data.job
      : await pollTranslationJob(data.job.id, data.cacheKey);
  return { job: completedJob, elapsedMs: Date.now() - started, cached: false, endpoint: data.endpoint };
}

// 6. Execute Sample Translation with Full-Archive Quota Bomb Protection
async function handleTranslateSelectedSample() {
  const sample = getSelectedSample();
  const model = el("iris-model-select").value;
  const video = el("patient-video");
  video.play().catch(() => {});

  if (!state.serverConfigured) {
    runSampleDemoFallback(sample, "DEMO DATA (SIGN_SPEAK_API_KEY not set)");
    return;
  }

  const resolved = await resolvePlayableSampleUrl(sample);

  // QUOTA BOMB GUARDRAIL: Prevent submitting an untrimmed 3-minute Wikimedia file by accident!
  if (!resolved.isLocalTrim) {
    showBanner(
      "QUOTA GUARDRAIL — Trimmed 15s Clip Missing in /public/clips/",
      `Live API key is active, but <code>${escapeHtml(
        sample.recommendedClipPath
      )}</code> was not found. Sending the raw 3-minute Wikimedia archive would burn ~3 minutes of your 10-hour rolling quota per click! Run the 3 FFmpeg commands in <code>README.md</code> to deploy 15s clips, or use the <strong>Upload Short Clip (≤30s)</strong> tab for live API calls. Loaded labeled Demo Data for now.`
    );
    runSampleDemoFallback(sample, "Quota Guardrail Protected (Deploy 15s /clips/*.mp4)");
    return;
  }

  setRecognitionStatus(`Submitting 15s clip to ${model}...`, "working");
  try {
    const result = await runSingleUrlTranslation(resolved.url, model, sample.id, false);
    setRecognitionStatus(
      result.cached ? `Completed (${model} Server Cache)` : `Verified Live (${model})`,
      "done"
    );
    updateTelemetry({
      endpoint: result.endpoint,
      latencyMs: result.elapsedMs,
      jobId: result.job.id,
      modeFlag: result.cached ? "Live API Cached (0s quota)" : `Verified Live (${model})`
    });
    renderTriageOutput(result.job.text, result.job.segments, result.cached ? "live_cached" : "live");
  } catch (err) {
    showBanner(
      "LIVE API ERROR — Showing Labeled Demo Fallback",
      `Sign-Speak API returned: <strong>${escapeHtml(
        err.message
      )}</strong>. Loaded clearly labeled Demo Data so workflow remains inspectable.`
    );
    runSampleDemoFallback(sample, `Fallback after error: ${err.message}`);
  }
}

// 7. Side-by-Side IRIS 5 Dual-Model Comparison (iris.5.glimpse vs. iris.5.gaze)
async function handleCompareModels() {
  const sample = getSelectedSample();
  const card = el("model-compare-card");
  card.classList.remove("hidden");

  if (!state.serverConfigured) {
    el("compare-glimpse-meta").textContent = "DEMO MODE · Simulated Fast Tier (~0.9s target)";
    el("compare-glimpse-text").textContent = `[DEMO] ${sample.demoResult.text}`;
    el("compare-gaze-meta").textContent = "DEMO MODE · Simulated Clinical Tier (Highest BLEURT)";
    el("compare-gaze-text").textContent = `[DEMO] ${sample.demoResult.text}`;
    runSampleDemoFallback(sample, "DEMO Dual-Model Preview");
    return;
  }

  const resolved = await resolvePlayableSampleUrl(sample);
  if (!resolved.isLocalTrim) {
    el("compare-glimpse-meta").textContent = "Quota Guardrail Active";
    el("compare-glimpse-text").textContent = `Deploy ${sample.recommendedClipPath} (15s clip) first to avoid running two models on a 3-minute archive.`;
    el("compare-gaze-meta").textContent = "Quota Guardrail Active";
    el("compare-gaze-text").textContent = "See README.md FFmpeg 15s clip commands.";
    return;
  }

  el("compare-glimpse-meta").textContent = "Running iris.5.glimpse...";
  el("compare-gaze-meta").textContent = "Running iris.5.gaze...";

  try {
    const [glimpseRes, gazeRes] = await Promise.all([
      runSingleUrlTranslation(resolved.url, "iris.5.glimpse", sample.id, false),
      runSingleUrlTranslation(resolved.url, "iris.5.gaze", sample.id, false)
    ]);

    el("compare-glimpse-meta").textContent = `${glimpseRes.elapsedMs} ms ${
      glimpseRes.cached ? "(cached)" : "(live)"
    } · Job ${glimpseRes.job.id}`;
    el("compare-glimpse-text").textContent = glimpseRes.job.text || "—";

    el("compare-gaze-meta").textContent = `${gazeRes.elapsedMs} ms ${
      gazeRes.cached ? "(cached)" : "(live)"
    } · Job ${gazeRes.job.id}`;
    el("compare-gaze-text").textContent = gazeRes.job.text || "—";

    renderTriageOutput(
      gazeRes.job.text,
      gazeRes.job.segments,
      gazeRes.cached ? "live_cached" : "live"
    );
  } catch (err) {
    el("compare-glimpse-meta").textContent = "Comparison Error";
    el("compare-glimpse-text").textContent = err.message;
  }
}

// 8. Execute Uploaded File Translation (Base64 inline or POST /v1/files)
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
    alertBox.textContent = "Upload exceeds 25 MB safety limit. Please trim to a 10–30 second ASL clip.";
    alertBox.classList.remove("hidden");
    return;
  }

  if (!state.serverConfigured) {
    const alertBox = el("clinical-alert-box");
    alertBox.textContent =
      "Custom video upload requires SIGN_SPEAK_API_KEY on the server (SignIntake MD never fabricates transcripts for user-uploaded videos). Use the Public-Domain CDC Samples tab to inspect Demo Data.";
    alertBox.classList.remove("hidden");
    return;
  }

  const model = el("iris-model-select").value;
  const deliveryMode = el("upload-delivery-mode").value;

  setRecognitionStatus(`Uploading (${deliveryMode})...`, "working");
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
        : await pollTranslationJob(payload.job.id);

    setRecognitionStatus(`Verified Live (${model})`, "done");
    renderTriageOutput(completedJob.text, completedJob.segments, "live");
  } catch (err) {
    setRecognitionStatus("Upload Translation Failed", "idle");
    const alertBox = el("clinical-alert-box");
    alertBox.textContent = `Upload translation error: ${err.message}`;
    alertBox.classList.remove("hidden");
  }
}

// 9. Live Webcam WebRTC Streaming (Strictly real webcam getUserMedia 640x480 for ASL-fluent judges)
function stopLiveSession(statusLabel = "Live Session Ended") {
  if (state.webrtcTimerId) {
    clearTimeout(state.webrtcTimerId);
    state.webrtcTimerId = null;
  }
  if (state.webrtcDc && state.webrtcDc.readyState === "open") {
    try {
      state.webrtcDc.send(JSON.stringify({ type: "slr.stop" }));
    } catch {}
    state.webrtcDc.close();
  }
  state.webrtcDc = null;
  if (state.webrtcPc) {
    state.webrtcPc.close();
    state.webrtcPc = null;
  }
  if (state.webrtcStream) {
    state.webrtcStream.getTracks().forEach((t) => t.stop());
    state.webrtcStream = null;
  }

  const video = el("patient-video");
  if (video.srcObject) {
    video.srcObject = null;
    loadSampleVideoPreview(getSelectedSample());
  }

  el("stop-webcam-btn").classList.add("hidden");
  el("start-webcam-btn").disabled = false;
  setRecognitionStatus(statusLabel, "idle");
}

async function startLiveWebRtc() {
  stopLiveSession("Preparing Live Webcam...");

  if (!state.serverConfigured) {
    const alertBox = el("clinical-alert-box");
    alertBox.textContent =
      "Live Webcam WebRTC requires SIGN_SPEAK_API_KEY on the server to mint a 60-second s8k_cs_... session token.";
    alertBox.classList.remove("hidden");
    return;
  }

  el("start-webcam-btn").disabled = true;
  el("stop-webcam-btn").classList.remove("hidden");

  try {
    const video = el("patient-video");
    const mediaStream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } }
    });
    video.srcObject = mediaStream;
    video.muted = true;
    await video.play();
    state.webrtcStream = mediaStream;

    const requestedModel = el("iris-model-select").value;
    const rtModel = requestedModel === "iris.5.glimpse" ? "iris.5.glance" : requestedModel;
    setRecognitionStatus("Minting 60s s8k_cs_ token...", "working");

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
    updateTelemetry({
      endpoint: "POST /v1/realtime/client_secrets -> POST /v1/realtime/calls",
      latencyMs: tokenData.latencyMs,
      jobId: `${ephemeralSecret.slice(0, 11)}... (60s ephemeral)`,
      modeFlag: `WebRTC ${rtModel} + glimpse interim`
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

    dc.onopen = () => {
      setRecognitionStatus("Live WebRTC Signing Active (60s cap)", "working");
      dc.send(JSON.stringify({ type: "slr.start" }));
    };

    dc.onmessage = (evt) => {
      try {
        const msg = JSON.parse(evt.data);
        if (msg.type === "slr.transcript.delta") {
          el("persistent-caption-text").textContent = msg.text || "Signing detected...";
          if (Array.isArray(msg.segments)) {
            renderTriageOutput(msg.text || "", msg.segments, "live");
          }
        } else if (msg.type === "slr.transcript.done") {
          renderTriageOutput(msg.text || "", msg.segments || [], "live");
          setRecognitionStatus(
            `Live Utterance Locked${
              msg.confidence ? ` (conf ${Number(msg.confidence).toFixed(2)})` : ""
            }`,
            "done"
          );
        }
      } catch {
        // Ignore non-JSON frame
      }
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
      const errTxt = await sdpRes.text();
      throw new Error(`POST /v1/realtime/calls failed (${sdpRes.status}): ${errTxt.slice(0, 180)}`);
    }

    const answerSdp = await sdpRes.text();
    await pc.setRemoteDescription({ type: "answer", sdp: answerSdp });

    updateTelemetry({
      endpoint: "POST /v1/realtime/calls (WebRTC Connected)",
      latencyMs: Date.now() - sdpStarted
    });

    state.webrtcTimerId = setTimeout(() => {
      stopLiveSession("Auto-paused at 60s to protect quota");
    }, 60_000);
  } catch (err) {
    stopLiveSession("WebRTC Connection Failed");
    const alertBox = el("clinical-alert-box");
    alertBox.textContent = `Live WebRTC error: ${err.message}`;
    alertBox.classList.remove("hidden");
  }
}

// 10. Nurse Audio Readout (/api/speech with transparent browser Web Speech fallback)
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
        body: JSON.stringify({ text: state.currentTranscript })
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
          modeFlag: "Sign-Speak MP3 TTS"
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
        endpoint: "Browser Web Speech Fallback (Demo / Local TTS)",
        latencyMs: 0,
        modeFlag: "Local Speech Synthesis"
      });
    }
  } finally {
    btn.disabled = false;
    btn.textContent = "2. Read Aloud to Nurse (TTS)";
  }
}

// 11. Nurse Follow-Up -> ASL Signing Avatar (/api/avatar -> POST /v1/sign/generations)
async function submitNurseAvatarPrompt(promptText) {
  const cleanText = (promptText || "").trim();
  if (!cleanText) return;

  const avatarId = el("avatar-signer-select").value;
  const avatarTag = el("avatar-mode-tag");
  const avatarVideo = el("avatar-video");
  const avatarPlaceholder = el("avatar-placeholder");
  const captionEl = el("avatar-prompt-caption");
  const sendBtn = el("send-avatar-btn");

  captionEl.textContent = `Nurse Follow-Up: "${cleanText}"`;

  if (!state.serverConfigured) {
    avatarVideo.classList.add("hidden");
    avatarPlaceholder.classList.remove("hidden");
    avatarTag.textContent = "DEMO MODE · Large-Print Visual Card (Set API Key for ASL Avatar MP4)";
    avatarTag.className = "data-badge badge-demo";
    captionEl.textContent = `[DEMO VISUAL PROMPT — Live Avatar renders when SIGN_SPEAK_API_KEY is configured]: "${cleanText}"`;
    updateTelemetry({
      endpoint: "POST /v1/sign/generations (Demo Fallback — key unset)",
      latencyMs: 0,
      modeFlag: "Demo Visual Prompt"
    });
    return;
  }

  sendBtn.disabled = true;
  avatarTag.textContent = `Rendering ${avatarId} in ASL...`;
  avatarTag.className = "data-badge badge-neutral";

  try {
    const res = await fetch("/api/avatar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: cleanText, avatar: avatarId })
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }

    const genId = data.job?.id;
    updateTelemetry({
      endpoint: data.endpoint,
      latencyMs: data.latencyMs,
      jobId: genId,
      modeFlag: `Avatar queued (${avatarId})`
    });

    let completed = data.job?.status === "completed" ? data.job : null;
    for (let i = 0; !completed && i < 45; i += 1) {
      await new Promise((r) => setTimeout(r, 1400));
      const pollRes = await fetch(`/api/avatar?id=${encodeURIComponent(genId)}`);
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
    avatarTag.textContent = `VERIFIED LIVE · ${avatarId} Signing Avatar`;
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
  const summaryLines = [
    `SIGNINTAKE MD — PRELIMINARY ASL FRONT-DESK INTAKE`,
    `Data Provenance: ${state.currentProvenance.toUpperCase()}`,
    `Patient Read-Back Verification: ${state.patientVerification.toUpperCase()}`,
    `Timestamp: ${new Date().toISOString()}`,
    `Symptoms & Pertinent Negatives: ${extracted.chiefComplaint.value}`,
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

// 13. Accessible Tab Switching (Click + Left/Right Arrow Keys) & Event Wiring
function setupTabs() {
  const tabs = [
    { btn: "tab-samples", pane: "pane-samples" },
    { btn: "tab-upload", pane: "pane-upload" },
    { btn: "tab-live", pane: "pane-live" }
  ];

  const activateTab = (targetBtnId) => {
    stopLiveSession("Idle · Ready");
    tabs.forEach((t) => {
      const active = t.btn === targetBtnId;
      const b = el(t.btn);
      b.classList.toggle("active", active);
      b.setAttribute("aria-selected", active ? "true" : "false");
      b.tabIndex = active ? 0 : -1;
      el(t.pane).classList.toggle("hidden", !active);
    });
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

  el("asl-file-input").addEventListener("change", (e) => {
    const file = e.target.files?.[0] || null;
    state.uploadedFile = file;
    el("run-upload-btn").disabled = !file;
    if (file) {
      const video = el("patient-video");
      video.srcObject = null;
      video.src = URL.createObjectURL(file);
      el("sample-attribution-line").textContent = `Local uploaded clip: ${file.name} (${(
        file.size /
        (1024 * 1024)
      ).toFixed(2)} MB)`;
    }
  });

  el("run-upload-btn").addEventListener("click", handleTranslateUploadedFile);
  el("start-webcam-btn").addEventListener("click", startLiveWebRtc);
  el("stop-webcam-btn").addEventListener("click", () => stopLiveSession("Live Session Stopped"));

  el("speak-transcript-btn").addEventListener("click", handleSpeakTranscript);
  el("download-vtt-btn").addEventListener("click", handleDownloadVtt);
  el("copy-note-btn").addEventListener("click", handleCopySummary);

  el("nurse-followup-form").addEventListener("submit", (e) => {
    e.preventDefault();
    submitNurseAvatarPrompt(el("nurse-followup-input").value);
  });
}

document.addEventListener("DOMContentLoaded", () => {
  initStaticControls();
  bindEvents();
  checkServerHealth();
});
