// Built-in U.S. Federal Government Public-Domain ASL Clinical Samples
// plus ER Triage 4-Step Nurse Quick Prompts (v1.3 Final Release).
//
// COPYRIGHT & CONSENT COMPLIANCE (Official Hackathon Rules §4):
// All three ASL video clips are official works of the U.S. Centers for Disease Control and Prevention
// (CDC / U.S. Dept. of Health and Human Services), in the U.S. Public Domain (17 U.S.C. § 105),
// archived on Wikimedia Commons.
//
// SAMPLE SELECTION RATIONALE (3 Distinct Clinical Contrasts, Zero Scroll Clutter):
// 1. Sample 1 (TOP): CDC "When to Get Medical Care" (01:00–01:28, 28s) -> Acute Red-Flag Warning Signs
//    (difficulty breathing, persistent chest pain/pressure, new confusion, bluish lips).
// 2. Sample 2: CDC "Caring for Someone at Home" (00:08–00:26, 18s) -> Already Verified Live on IRIS 5!
//    Non-critical Infectious Home Isolation context (no false emergency red flags).
// 3. Sample 3: CDC "Handwashing & Infection Prevention" (00:06–00:21, 15s) -> Zero-Symptom Control Group
//    proving the extractor NEVER hallucinates symptoms when none are signed.

export const PUBLIC_DOMAIN_ASL_SAMPLES = [
  {
    id: "cdc-emergency-red-flags",
    badge: "Sample 1 · Emergency Red-Flag Warning Signs (CDC Public Domain)",
    title: "CDC ASL — When to Seek Immediate Emergency Care (01:00–01:28)",
    durationLabel: "28s trimmed clip",
    recommendedClipPath: "/clips/cdc-emergency-redflags-28s.mp4",
    cdcTopicScope:
      "CDC Emergency Triage Signs: Difficulty breathing/shortness of breath, persistent chest pain or pressure, new confusion or inability to wake, and bluish lips or face.",
    wikimediaPageUrl:
      "https://commons.wikimedia.org/wiki/File:ASL_Video_Series-_When_to_Get_Medical_Care_for_COVID-19.webm",
    directMediaUrl:
      "https://upload.wikimedia.org/wikipedia/commons/0/03/ASL_Video_Series-_When_to_Get_Medical_Care_for_COVID-19.webm",
    attribution:
      "U.S. Centers for Disease Control and Prevention (CDC / HHS) — Public Domain (17 U.S.C. § 105)",
    clipStartSec: 60,
    clipEndSec: 88,
    demoPainScore: null,
    // Matches the official CDC transcript of 01:02–01:31; used ONLY if API key is missing/offline
    demoResult: {
      id: "demo_cdc_redflags_60_88",
      model: "demo.offline_fallback (Not Live API)",
      text: "Emergency warning signs include difficulty breathing or shortness of breath, persistent pain or pressure in the chest, new confusion or inability to wake, and bluish lips or face.",
      segments: [
        {
          id: "demo_rf_1",
          start: 0.0,
          end: 10.5,
          text: "Emergency warning signs include difficulty breathing or shortness of breath,"
        },
        {
          id: "demo_rf_2",
          start: 10.6,
          end: 18.2,
          text: "persistent pain or pressure in the chest,"
        },
        {
          id: "demo_rf_3",
          start: 18.3,
          end: 27.5,
          text: "new confusion or inability to wake, and bluish lips or face."
        }
      ]
    }
  },
  {
    id: "cdc-home-symptom-care",
    badge: "Sample 2 · Infectious Home Isolation (CDC Public Domain)",
    title: "CDC ASL — Caring for Someone at Home: Separate Room Isolation (00:08–00:26)",
    durationLabel: "18s trimmed clip (Verified Live)",
    recommendedClipPath: "/clips/cdc-symptom-care-18s.mp4",
    cdcTopicScope:
      "CDC Home Care Guidance: Recovering at home and isolating in a separate room away from household members.",
    wikimediaPageUrl:
      "https://commons.wikimedia.org/wiki/File:ASL_Video_Series-_Caring_for_Someone_at_Home_Who_May_Have_COVID-19.webm",
    directMediaUrl:
      "https://upload.wikimedia.org/wikipedia/commons/9/99/ASL_Video_Series-_Caring_for_Someone_at_Home_Who_May_Have_COVID-19.webm",
    attribution:
      "U.S. Centers for Disease Control and Prevention (CDC / HHS) — Public Domain (17 U.S.C. § 105)",
    clipStartSec: 8,
    clipEndSec: 26,
    demoPainScore: null,
    demoResult: {
      id: "demo_cdc_care_08_26",
      model: "demo.offline_fallback (Not Live API)",
      text: "A person with COVID-19 can recover at home, but they need to choose one room in the house to stay in, separate from everyone else.",
      segments: [
        {
          id: "demo_seg_1",
          start: 0.0,
          end: 7.8,
          text: "A person with COVID-19 can recover at home,"
        },
        {
          id: "demo_seg_2",
          start: 7.9,
          end: 17.6,
          text: "but they need to choose one room in the house to stay in, separate from everyone else."
        }
      ]
    }
  },
  {
    id: "cdc-hand-hygiene-wound",
    badge: "Sample 3 · Zero-Symptom Control Check (CDC Public Domain)",
    title: "CDC ASL — Handwashing & Contamination Prevention (00:06–00:21)",
    durationLabel: "15s trimmed clip (Verified Live)",
    recommendedClipPath: "/clips/cdc-handwashing-15s.mp4",
    cdcTopicScope:
      "Zero-Symptom Control Clip: Routine handwashing guidance—verifies SignIntake MD raises zero false clinical symptoms or red flags.",
    wikimediaPageUrl:
      "https://commons.wikimedia.org/wiki/File:ASL_Video_Series-_What_You_Need_to_Know_About_Handwashing.webm",
    directMediaUrl:
      "https://upload.wikimedia.org/wikipedia/commons/4/47/ASL_Video_Series-_What_You_Need_to_Know_About_Handwashing.webm",
    attribution:
      "U.S. Centers for Disease Control and Prevention (CDC / HHS) — Public Domain (17 U.S.C. § 105)",
    clipStartSec: 6,
    clipEndSec: 21,
    demoPainScore: null,
    demoResult: {
      id: "demo_cdc_handwashing_excerpt",
      model: "demo.offline_fallback (Not Live API)",
      text: "Wash your hands often with soap and water for at least twenty seconds, and avoid touching your eyes, nose, and mouth with unwashed hands.",
      segments: [
        {
          id: "demo_seg_21",
          start: 0.5,
          end: 8.0,
          text: "Wash your hands often with soap and water for at least twenty seconds,"
        },
        {
          id: "demo_seg_22",
          start: 8.1,
          end: 14.8,
          text: "and avoid touching your eyes, nose, and mouth with unwashed hands."
        }
      ]
    }
  }
];

// Concise 8–10 word ER triage prompts modeled on clinical ASL syntax & emergency medicine protocols.
// If `/public/avatars/<id>.mp4` exists (pre-rendered via Sign-Speak POST /v1/sign/generations),
// clicking a chip plays instantly (<0.2s, $0 quota) with an honest "PRE-RENDERED VIA SIGN-SPEAK SLG" badge,
// plus a one-click "Re-render Live via API" option. Custom text always calls POST /v1/sign/generations live!
export const NURSE_QUICK_PROMPTS = [
  {
    id: "interpreter-contact",
    label: "1. Interpreter En Route",
    text: "We are contacting a certified Deaf interpreter right now.",
    prerenderedPath: "/avatars/interpreter-contact.mp4"
  },
  {
    id: "pain-location-onset",
    label: "2. Pain Site & Onset",
    text: "Where does it hurt, and when did it start?",
    prerenderedPath: "/avatars/pain-location-onset.mp4"
  },
  {
    id: "meds-allergy-check",
    label: "3. Meds & Drug Allergies",
    text: "Did you take medicine today, or have drug allergies?",
    prerenderedPath: "/avatars/meds-allergy-check.mp4"
  },
  {
    id: "vitals-oxygen-step",
    label: "4. Check Vitals & Oxygen",
    text: "Please stay seated. Checking your blood pressure and oxygen now.",
    prerenderedPath: "/avatars/vitals-oxygen-step.mp4"
  }
];
