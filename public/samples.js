// Built-in U.S. Federal Government Public-Domain ASL Health & Emergency Samples
// plus Nurse Follow-up Quick Prompts.
//
// COPYRIGHT & CONSENT COMPLIANCE (Official Hackathon Rules §4):
// All three ASL video sources below are official works of the U.S. Federal Government
// (Centers for Disease Control and Prevention / Dept. of Health and Human Services),
// placing them in the U.S. Public Domain (17 U.S.C. § 105) — free of third-party copyright restrictions.
//
// CRITICAL INTEGRITY RULE (ZERO FAKE TRANSCRIPTS):
// 1. Every `demoResult` below matches the ACTUAL topic of the linked CDC public-domain video
//    (never pasting a fake "patient chest pain" script onto a CDC public-health PSA video!).
// 2. Live `POST /v1/sign/translations` runs ONLY when local 15–18s trimmed clips (`/clips/*.mp4`)
//    are deployed (or via explicit judge override), so raw 3-minute Wikimedia archives never drain
//    the 10-hour rolling 30-day input quota by accident.

export const PUBLIC_DOMAIN_ASL_SAMPLES = [
  {
    id: "cdc-home-symptom-care",
    badge: "Sample 1 · Respiratory Warning Signs (CDC Public Domain)",
    title: "CDC ASL — Emergency Warning Signs & Trouble Breathing",
    durationLabel: "18s trimmed clip (3m 08s full CDC archive)",
    recommendedClipPath: "/clips/cdc-symptom-care-18s.mp4",
    fullArchiveDurationSec: 188,
    wikimediaPageUrl:
      "https://commons.wikimedia.org/wiki/File:ASL_Video_Series-_Caring_for_Someone_at_Home_Who_May_Have_COVID-19.webm",
    directMediaUrl:
      "https://upload.wikimedia.org/wikipedia/commons/9/99/ASL_Video_Series-_Caring_for_Someone_at_Home_Who_May_Have_COVID-19.webm",
    attribution:
      "U.S. Centers for Disease Control and Prevention (CDC / HHS) — Public Domain (17 U.S.C. § 105)",
    clipStartSec: 8,
    clipEndSec: 26,
    demoPainScore: null,
    // Matches the actual CDC video content (monitoring fever, cough, and emergency trouble breathing signs)
    demoResult: {
      id: "demo_cdc_care_excerpt",
      model: "demo.cdc_reference (Not Live API)",
      text: "Monitor for fever, cough, and shortness of breath. If someone develops trouble breathing or persistent pain or pressure in the chest, get medical attention immediately.",
      segments: [
        {
          id: "demo_seg_1",
          start: 0.4,
          end: 5.8,
          text: "Monitor for fever, cough, and shortness of breath."
        },
        {
          id: "demo_seg_2",
          start: 5.9,
          end: 12.6,
          text: "If someone develops trouble breathing or persistent pain or pressure in the chest,"
        },
        {
          id: "demo_seg_3",
          start: 12.7,
          end: 17.5,
          text: "get medical attention immediately."
        }
      ]
    }
  },
  {
    id: "cdc-hand-hygiene-wound",
    badge: "Sample 2 · Infection Control & Hygiene (CDC Public Domain)",
    title: "CDC ASL — Handwashing & Avoiding Eye/Nose Contamination",
    durationLabel: "15s trimmed clip (2m 19s full CDC archive)",
    recommendedClipPath: "/clips/cdc-handwashing-15s.mp4",
    fullArchiveDurationSec: 139,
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
      model: "demo.cdc_reference (Not Live API)",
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
  },
  {
    id: "cdc-emergency-exposure",
    badge: "Sample 3 · Radiation & Hazmat Shelter Guidance (CDC Public Domain)",
    title: "CDC ASL — Protective Actions: Get Inside, Stay Inside, Stay Tuned",
    durationLabel: "16s trimmed clip (full CDC archive)",
    recommendedClipPath: "/clips/cdc-emergency-16s.mp4",
    fullArchiveDurationSec: 150,
    wikimediaPageUrl:
      "https://commons.wikimedia.org/wiki/File:Protective_Actions_for_Radiation_Emergencies_-_Get_Inside,_Stay_Inside,_Stay_Tuned_(ASL).webm",
    directMediaUrl:
      "https://upload.wikimedia.org/wikipedia/commons/e/e5/Protective_Actions_for_Radiation_Emergencies_-_Get_Inside,_Stay_Inside,_Stay_Tuned_(ASL).webm",
    attribution:
      "U.S. Centers for Disease Control and Prevention (CDC) — Public Domain (17 U.S.C. § 105)",
    clipStartSec: 5,
    clipEndSec: 21,
    demoPainScore: null,
    demoResult: {
      id: "demo_cdc_radiation_excerpt",
      model: "demo.cdc_reference (Not Live API)",
      text: "During a radiation emergency, get inside a building right away, stay inside away from windows, and stay tuned for official health instructions.",
      segments: [
        {
          id: "demo_seg_31",
          start: 0.4,
          end: 7.2,
          text: "During a radiation emergency, get inside a building right away,"
        },
        {
          id: "demo_seg_32",
          start: 7.3,
          end: 15.5,
          text: "stay inside away from windows, and stay tuned for official health instructions."
        }
      ]
    }
  }
];

export const NURSE_QUICK_PROMPTS = [
  {
    id: "interpreter-offer",
    label: "Offer Certified Interpreter",
    text: "Do you prefer an on-site or video Certified Deaf Interpreter while we begin urgent triage?"
  },
  {
    id: "allergy-check",
    label: "Check Medication Allergies",
    text: "Are you allergic to any medications, latex, or contrast dye?"
  },
  {
    id: "pain-onset",
    label: "Ask Symptom Onset",
    text: "When did your symptoms start, and have they gotten worse today?"
  },
  {
    id: "vitals-next-step",
    label: "Explain Vitals Check",
    text: "Please stay seated. I am going to check your blood pressure, oxygen level, and temperature now."
  }
];
