// Built-in U.S. Federal Government Public-Domain ASL Health & Emergency Samples
// plus Nurse Follow-up Quick Prompts (v1.2 Live-Calibrated Edition).
//
// WHY `cdcTopicScope` + `demoResult` ARE STRUCTURED THIS WAY:
// ASL is a natural visual-spatial language—not word-for-word English. When Sign-Speak IRIS 5 translates
// an ASL clip live, its natural English phrasing will legitimately differ in wording from a static script,
// and depending on the exact 15–18s slice trimmed from a 3-minute CDC video, covers that slice's exact topic.
// Therefore:
// - In LIVE mode, we display ONLY the authentic Sign-Speak IRIS 5 output + the CDC source archive metadata
//   (never calling a hardcoded string "ground truth").
// - `demoResult` is strictly an offline fallback used ONLY if SIGN_SPEAK_API_KEY is missing or unreachable.

export const PUBLIC_DOMAIN_ASL_SAMPLES = [
  {
    id: "cdc-home-symptom-care",
    badge: "Sample 1 · Home Isolation & Care (CDC Public Domain)",
    title: "CDC ASL — Caring for Someone at Home with COVID-19 (0:08–0:26)",
    durationLabel: "18s trimmed clip (Verified Live)",
    recommendedClipPath: "/clips/cdc-symptom-care-18s.mp4",
    cdcTopicScope:
      "CDC Home Care Guidance: Recovering at home, isolating in a separate room away from household members, and monitoring respiratory warning signs.",
    wikimediaPageUrl:
      "https://commons.wikimedia.org/wiki/File:ASL_Video_Series-_Caring_for_Someone_at_Home_Who_May_Have_COVID-19.webm",
    directMediaUrl:
      "https://upload.wikimedia.org/wikipedia/commons/9/99/ASL_Video_Series-_Caring_for_Someone_at_Home_Who_May_Have_COVID-19.webm",
    attribution:
      "U.S. Centers for Disease Control and Prevention (CDC / HHS) — Public Domain (17 U.S.C. § 105)",
    clipStartSec: 8,
    clipEndSec: 26,
    demoPainScore: null,
    // Calibrated to the actual 0:08–0:26 trimmed slice verified on IRIS 5 Gaze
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
    badge: "Sample 2 · Infection Control & Hygiene (CDC Public Domain)",
    title: "CDC ASL — What You Need to Know About Handwashing (0:06–0:21)",
    durationLabel: "15s trimmed clip",
    recommendedClipPath: "/clips/cdc-handwashing-15s.mp4",
    cdcTopicScope:
      "CDC Infection Prevention: Handwashing technique with soap and water and avoiding eye, nose, or mouth contamination.",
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
  },
  {
    id: "cdc-emergency-exposure",
    badge: "Sample 3 · Radiation & Hazmat Shelter Guidance (CDC Public Domain)",
    title: "CDC ASL — Protective Actions: Get Inside, Stay Inside, Stay Tuned (0:05–0:21)",
    durationLabel: "16s trimmed clip",
    recommendedClipPath: "/clips/cdc-emergency-16s.mp4",
    cdcTopicScope:
      "CDC Radiation Emergency Guidance: Immediate shelter-in-place protective actions (Get Inside, Stay Inside, Stay Tuned).",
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
      model: "demo.offline_fallback (Not Live API)",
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
    id: "isolation-breathing",
    label: "Ask Breathing & Isolation",
    text: "Are you having any trouble breathing right now, and do you have a separate room to isolate at home?"
  },
  {
    id: "vitals-next-step",
    label: "Explain Vitals Check",
    text: "Please stay seated. I am going to check your blood pressure, oxygen level, and temperature now."
  }
];
