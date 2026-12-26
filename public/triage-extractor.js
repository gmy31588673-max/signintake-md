// Deterministic, Zero-Hallucination Clinical Intake Field Extractor (v1.4 Release)
//
// Upgrades in v1.4 (Grounded in Clinical ASL & Emergency Triage YouTube Research):
// 1. P0 High-Acuity Emergency Red Flags:
//    - CDC Red-Flag Quartet + qo9CbXNvNRw variants ("on-going pain", "difficulty thinking",
//      "staying awake", "lips or face look blue")
//    - Stroke / FAST acute neurological deficits (face drooping, arm weakness, slurred speech, numbness)
//    - Seizure, Syncope / Unconsciousness, and Concussion / Head Trauma
//    - Airway Swelling / Anaphylaxis ("throat swelling/closing", "swollen tongue/lips", "cannot swallow")
//    - Severe / Uncontrolled / Internal Bleeding ("heavy bleeding", "vomiting/coughing up blood")
// 2. P1 Standard Urgent-Care Chief Complaints (Extracted without false Red-Flag alarms):
//    - Fixes v1.3 gap where nausea/vomiting only matched body location: full GI cluster
//      (nausea, vomiting, diarrhea, stomach ache, abdominal pain)
//    - Headache/migraine, ENT/upper-respiratory (sore throat, loss of taste/smell, congestion, runny nose),
//      constitutional (muscle/body aches, fatigue/very tired, weakness), orthopedic (fracture/broken bone, sprain)
// 3. P2 High-Risk Clinical Context & Past Medical History:
//    - Pregnancy, Diabetes, Hypertension / High Blood Pressure, Heart Disease, Asthma
// 4. Upgraded Negation Guardrail:
//    - Clause-bounded coordinated list negation ("no fever, chest pain, shortness of breath, or vomiting")
//      with affirmative predicate reset detection ("no fever, but patient has chest pain")
//    - Post-position ASL topic-comment & clinical charting negation ("chest pain: none", "fever is gone",
//      "vomiting resolved", "allergies: none")

const CLAUSE_CONTRAST_BREAK_REGEX =
  /(?:[.;!?\n]|\b(?:but|however|although|though|except|yet|whereas)\b)/gi;

const NEGATION_CUE_REGEX =
  /\b(?:no\s+longer|negative\s+for|free\s+of|ruled?\s+out|(?:don'?t|do\s+not|doesn'?t|does\s+not|didn'?t|did\s+not|haven'?t|have\s+not|hasn'?t|has\s+not)\s*(?:have|had|feel|felt|experience|experienced|report|reported)?|no|not|never|without|denies|denied|denying|neither|stopped)\b/gi;

const AFFIRMATIVE_RESET_REGEX =
  /\b(?:now\s+(?:has|have|feels?|experiencing)|still\s+(?:has|have|feels?)|also\s+(?:has|have|feels?)|reports?|reporting|complains?\s+of|complaining\s+of|presents?\s+with|presenting\s+with|developed|started\s+having|(?:i|he|she|they|we|patient)\s+(?:have|has|had|feel|feels|felt|am|is|are|got|experience|experiences|experienced|experiencing))\b/i;

const POST_NEGATION_REGEX =
  /^(?:\s*(?::|-|—|–|is|are|was|were|has|have|now)?\s*(?:none|not\s+present|absent|negative|gone|all\s+gone|resolved|subsided|ruled\s+out|stopped|cleared)\b)/i;

export function isNegatedInContext(fullText, matchIndex, matchLength = 0) {
  // 1. Check post-position negation (ASL topic-comment order e.g. "Chest pain: none", "Fever is gone")
  if (matchLength > 0) {
    const rawSuffix = fullText.slice(
      matchIndex + matchLength,
      Math.min(fullText.length, matchIndex + matchLength + 36)
    );
    if (POST_NEGATION_REGEX.test(rawSuffix)) {
      return true;
    }
  }

  // 2. Check clause-bounded prefix & coordinated list negation
  const windowStart = Math.max(0, matchIndex - 160);
  const precedingWindow = fullText.slice(windowStart, matchIndex);

  let clauseStartIdx = 0;
  for (const brk of precedingWindow.matchAll(CLAUSE_CONTRAST_BREAK_REGEX)) {
    clauseStartIdx = (brk.index ?? 0) + brk[0].length;
  }
  const clausePrefix = precedingWindow.slice(clauseStartIdx);

  const negMatches = [...clausePrefix.matchAll(NEGATION_CUE_REGEX)];
  if (negMatches.length === 0) {
    return false;
  }

  const lastNeg = negMatches[negMatches.length - 1];
  const between = clausePrefix.slice((lastNeg.index ?? 0) + lastNeg[0].length);

  if (between.length > 125) {
    return false;
  }
  if (AFFIRMATIVE_RESET_REGEX.test(between)) {
    return false;
  }

  return true;
}

const BODY_LOCATION_PATTERNS = [
  { label: "Chest / Thoracic", regex: /\b(chest|rib|ribs|breastbone|sternum|lungs?|heart)\b/gi },
  { label: "Lips / Face (Perioral)", regex: /\b(lips?|face|facial|jaw|tongue)\b/gi },
  { label: "Head / Neurological", regex: /\b(head|headaches?|migraines?|forehead|temple|brain|skull)\b/gi },
  { label: "Eyes / Ears / Nose / Throat", regex: /\b(eyes?|ears?|nose|nasal|mouth|sinus|throat|neck|airway)\b/gi },
  { label: "Abdomen / Stomach", regex: /\b(stomach|stomachaches?|abdomen|abdominal|belly|bowel)\b/gi },
  { label: "Back / Spine", regex: /\b(back|spine|lumbar|shoulders?)\b/gi },
  { label: "Upper Extremity (Arm / Hand)", regex: /\b(arms?|wrists?|hands?|fingers?|elbows?)\b/gi },
  { label: "Lower Extremity (Leg / Foot)", regex: /\b(legs?|knees?|ankles?|foot|feet|toes?)\b/gi },
  { label: "Skin / Surface", regex: /\b(skin|rash|cut|wound|burns?|laceration|stitches)\b/gi }
];

const SYMPTOM_AND_CLINICAL_PATTERNS = [
  // ================= P0: HIGH-ACUITY EMERGENCY RED FLAGS =================
  {
    id: "dyspnea",
    tier: "P0",
    label: "Respiratory Distress / Dyspnea",
    regex:
      /\b(difficulty breathing|trouble breathing|short(?:ness)? of breath|can'?t breathe|cannot breathe|hard to breathe|struggling to breathe|gasping)\b/gi,
    redFlag: true
  },
  {
    id: "chest_pain",
    tier: "P0",
    label: "Chest Pain / Thoracic Pressure",
    regex:
      /\b(chest (?:feels )?(?:tight|tightness|pain|pressure|squeezing|hurts|burning)|(?:(?:persistent|on-?going|ongoing|constant|crushing)\s+)?(?:pain|pressure|tightness)(?:\s+or\s+(?:pain|pressure|tightness))?\s+in\s+(?:the\s+|my\s+)?chest)\b/gi,
    redFlag: true
  },
  {
    id: "confusion",
    tier: "P0",
    label: "Altered Mental Status / Confusion",
    regex:
      /\b(new confusion|confused|confusion|difficulty thinking|trouble thinking|inability to wake|unable to wake|hard (?:time )?waking up|hard to wake(?: up)?|(?:hard time |trouble |difficulty |unable to )staying awake|staying awake|can'?t stay awake|can'?t wake up|unresponsive)\b/gi,
    redFlag: true
  },
  {
    id: "cyanosis",
    tier: "P0",
    label: "Cyanosis (Bluish Lips or Face)",
    regex:
      /\b((?:bluish|blue|grayish|pale or blue)\s+(?:lips?|face)(?:\s+or\s+(?:face|lips?))?|(?:lips?|face)(?:\s+or\s+(?:face|lips?))?\s+(?:look(?:s|ing)?|turn(?:ed|ing)?|are|is)\s+(?:blue|bluish|gray|grayish))\b/gi,
    redFlag: true
  },
  {
    id: "stroke_fast",
    tier: "P0",
    label: "Stroke / Acute Neuro Deficit (FAST)",
    regex:
      /\b(stroke|face drooping|facial droop(?:ing)?|arm weakness|slurred speech|trouble speaking|paralyzed|paralysis|(?:sudden\s+)?numb(?:ness)?|weakness on one side|one side of (?:my|the) (?:body|face))\b/gi,
    redFlag: true
  },
  {
    id: "neuro_syncope_trauma",
    tier: "P0",
    label: "Seizure / Syncope / Head Trauma",
    regex:
      /\b(seizures?|convulsions?|passed out|pass(?:ing)? out|blacked out|fainted|unconscious|lost consciousness|concussion|head injury|hit (?:my|the|his|her) head)\b/gi,
    redFlag: true
  },
  {
    id: "airway_anaphylaxis",
    tier: "P0",
    label: "Airway Swelling / Anaphylaxis Risk",
    regex:
      /\b(anaphylaxis|severe allergic reaction|throat (?:is )?(?:swelling|swollen|closing|tight|burns)|swollen (?:tongue|lips?|throat|airway)|(?:can'?t|cannot|difficulty|trouble|hard to) swallow(?:ing)?)\b/gi,
    redFlag: true
  },
  {
    id: "severe_bleeding",
    tier: "P0",
    label: "Severe / Internal Bleeding",
    regex:
      /\b(heavy bleeding|uncontrolled bleeding|bleeding heavily|won'?t stop bleeding|(?:vomiting|throwing up|coughing up) blood|blood in (?:stool|vomit))\b/gi,
    redFlag: true
  },
  {
    id: "dizziness",
    tier: "P0",
    label: "Dizziness / Presyncope Risk",
    regex: /\b(dizzy|dizziness|faint|lightheaded(?:ness)?|vertigo|room is spinning)\b/gi,
    redFlag: true
  },
  {
    id: "hazmat",
    tier: "P0",
    label: "Radiation / Hazmat Emergency Exposure",
    regex: /\b(radiation emergency|chemical (?:smoke|burn|exposure)|hazmat)\b/gi,
    redFlag: true
  },
  {
    id: "generic_severe_pain",
    tier: "P0",
    label: "Severe / Persistent Pain",
    regex:
      /\b(severe pain|excruciating pain|unbearable pain|sharp pain|persistent pain|on-?going pain)(?!\s+(?:or\s+(?:pain|pressure|tightness)\s+)?in\s+(?:the\s+|my\s+)?chest)\b/gi,
    redFlag: true
  },

  // ================= P1: STANDARD URGENT-CARE CHIEF COMPLAINTS =================
  {
    id: "gi_symptoms",
    tier: "P1",
    label: "GI Symptoms (Nausea / Vomiting / Diarrhea / Abdominal Pain)",
    regex:
      /\b(nausea|nauseous|(?:(?<!blood in )vomit(?:ing|ed)?)(?!\s+blood)|(?:throw(?:ing)? up|threw up)(?!\s+blood)|diarrhea|stomach\s*aches?|abdominal pain|belly pain|stomach cramps?)\b/gi,
    redFlag: false
  },
  {
    id: "fever",
    tier: "P1",
    label: "Fever / Chills",
    regex: /\b(high fever|fever|febrile|chills)\b/gi,
    redFlag: false
  },
  {
    id: "cough",
    tier: "P1",
    label: "Cough",
    regex: /\b(dry cough|(?<!coughing up )cough(?:ing)?(?!\s+up\s+blood))\b/gi,
    redFlag: false
  },
  {
    id: "headache",
    tier: "P1",
    label: "Headache / Migraine",
    regex: /\b(headaches?|migraines?)\b/gi,
    redFlag: false
  },
  {
    id: "ent_upper_resp",
    tier: "P1",
    label: "ENT / Upper Respiratory (Sore Throat / Congestion / Anosmia)",
    regex:
      /\b(sore throat|loss of (?:taste|smell)(?:\s+or\s+(?:smell|taste))?|can'?t (?:taste|smell)|nasal congestion|congestion|runny nose|stuffy nose|ear\s*aches?|tooth\s*aches?)\b/gi,
    redFlag: false
  },
  {
    id: "constitutional_aches",
    tier: "P1",
    label: "Body Aches / Fatigue / Weakness",
    regex:
      /\b((?:muscle|body) aches?|feeling (?:very )?tired|very tired|extreme fatigue|fatigue|exhausted|feeling weak|general weakness)\b/gi,
    redFlag: false
  },
  {
    id: "msk_injury",
    tier: "P1",
    label: "Musculoskeletal Injury (Fracture / Sprain)",
    regex:
      /\b(broken (?:bone|arm|leg|wrist|ankle|rib|finger|foot|collarbone)|fracture(?:d)?|sprain(?:ed)?|twisted (?:ankle|knee|wrist))\b/gi,
    redFlag: false
  },
  {
    id: "wound",
    tier: "P1",
    label: "Open Wound / Minor Bleeding / Rash",
    regex:
      /\b(open (?:skin )?cut|laceration|wound|stitches|skin rash|rash|(?<!heavy\s)(?<!uncontrolled\s)(?<!stop\s)bleeding(?!\s+heavily))\b/gi,
    redFlag: false
  },
  {
    id: "covid_isolation",
    tier: "P1",
    label: "COVID-19 / Infectious Home Isolation",
    regex: /\b(covid-?19|coronavirus|separate from everyone else|choose one room|isolate|quarantine)\b/gi,
    redFlag: false
  },

  // ================= P2: HIGH-RISK CLINICAL CONTEXT & HISTORY =================
  {
    id: "pregnancy_context",
    tier: "P2",
    label: "Pregnancy Status",
    regex: /\b(pregnant|pregnancy)\b/gi,
    redFlag: false
  },
  {
    id: "diabetes_context",
    tier: "P2",
    label: "History of Diabetes",
    regex: /\b(diabetes|diabetic)\b/gi,
    redFlag: false
  },
  {
    id: "hypertension_context",
    tier: "P2",
    label: "Hypertension / High Blood Pressure",
    regex: /\b(high blood pressure|hypertension)\b/gi,
    redFlag: false
  },
  {
    id: "cardiac_context",
    tier: "P2",
    label: "Cardiac History",
    regex: /\b(heart (?:disease|problems?|conditions?|failure))\b/gi,
    redFlag: false
  },
  {
    id: "pulmonary_context",
    tier: "P2",
    label: "Asthma / Chronic Pulmonary History",
    regex: /\b(asthma|copd|lung (?:disease|problems?|conditions?))\b/gi,
    redFlag: false
  }
];

const DURATION_REGEX =
  /\b((?:for|since)\s+(?:the\s+past\s+|the\s+last\s+|at\s+least\s+)?(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|twenty|thirty|a\s+few|several)?\s*(?:seconds?|minutes?|hours?|days?|weeks?|months?|morning|afternoon|evening|yesterday|last\s+night|today)\b)/gi;

export function extractStructuredTriage(transcriptText, selectedPainLevel = null) {
  const clean = (transcriptText || "").trim();
  if (!clean) {
    return {
      hasTranscript: false,
      chiefComplaint: { extracted: false, value: "Awaiting ASL recognition transcript." },
      bodyLocation: { extracted: false, value: "Not yet available" },
      painSeverity: {
        extracted: selectedPainLevel !== null,
        value:
          selectedPainLevel !== null
            ? `${selectedPainLevel} / 10 (Patient selected on visual scale)`
            : "Not selected / Not stated in signing"
      },
      durationOnset: { extracted: false, value: "Not yet available" },
      allergies: { extracted: false, value: "Not yet available" },
      clinicalContext: [],
      negatedFindings: [],
      redFlags: []
    };
  }

  const activeFindings = [];
  const clinicalContext = [];
  const negatedFindings = [];
  const redFlags = [];

  for (const item of SYMPTOM_AND_CLINICAL_PATTERNS) {
    const matches = [...clean.matchAll(item.regex)];
    if (matches.length === 0) continue;

    const positiveMatch = matches.find(
      (m) => !isNegatedInContext(clean, m.index ?? 0, m[0].length)
    );

    if (!positiveMatch) {
      const first = matches[0];
      const phrase = first[0];
      const snippetStart = Math.max(0, (first.index ?? 0) - 14);
      const snippetEnd = Math.min(clean.length, (first.index ?? 0) + phrase.length + 12);
      negatedFindings.push(
        `Denies / No ${item.label.toLowerCase()} ("...${clean
          .slice(snippetStart, snippetEnd)
          .trim()}")`
      );
    } else {
      const phrase = positiveMatch[0];
      const formatted = `${item.label} ("${phrase}")`;
      if (item.tier === "P2") {
        clinicalContext.push(formatted);
      } else {
        activeFindings.push(formatted);
      }
      if (item.redFlag) {
        redFlags.push(formatted);
      }
    }
  }

  let chiefComplaint;
  const contextSuffix =
    clinicalContext.length > 0 ? ` | High-risk context: ${clinicalContext.join("; ")}` : "";
  const negSuffix =
    negatedFindings.length > 0 ? ` | Pertinent negatives: ${negatedFindings.join("; ")}` : "";

  if (activeFindings.length > 0) {
    chiefComplaint = {
      extracted: true,
      value: `${activeFindings.join("; ")}${contextSuffix}${negSuffix}`
    };
  } else if (clinicalContext.length > 0) {
    chiefComplaint = {
      extracted: true,
      value: `High-risk context noted: ${clinicalContext.join("; ")}${negSuffix}`
    };
  } else if (negatedFindings.length > 0) {
    chiefComplaint = {
      extracted: true,
      value: `${negatedFindings.join("; ")} (See verbatim statement)`
    };
  } else {
    chiefComplaint = {
      extracted: false,
      value:
        "No clinical symptoms stated in signing — tap an ASL Quick Prompt below to ask patient."
    };
  }

  const matchedLocations = [];
  for (const loc of BODY_LOCATION_PATTERNS) {
    const matches = [...clean.matchAll(loc.regex)];
    const positiveLoc = matches.find(
      (m) => !isNegatedInContext(clean, m.index ?? 0, m[0].length)
    );
    if (positiveLoc) {
      matchedLocations.push(`${loc.label} ("${positiveLoc[0]}")`);
    }
  }
  const bodyLocation =
    matchedLocations.length > 0
      ? { extracted: true, value: matchedLocations.join(", ") }
      : {
          extracted: false,
          value: "Not stated in signing — use Prompt #2 (Pain Site & Onset) below"
        };

  const durationMatches = [...clean.matchAll(DURATION_REGEX)].map((m) => m[1].trim());
  const uniqueDurations = [...new Set(durationMatches)];
  const durationOnset =
    uniqueDurations.length > 0
      ? { extracted: true, value: uniqueDurations.join("; ") }
      : {
          extracted: false,
          value: "Not stated in signing — use Prompt #2 (Pain Site & Onset) below"
        };

  let allergies = {
    extracted: false,
    value: "Not stated in signing — use Prompt #3 (Meds & Drug Allergies) below"
  };
  const nkdaMatch = clean.match(
    /\b(no known (?:drug |medication )?allergies|no (?:drug |medication )?allergies|not allergic to anything|(?:drug |medication )?allergies\s*(?::|-|—|are)?\s*(?:none|negative))\b/i
  );
  const allergyMatch = clean.match(
    /\b(?<!not\s)(?<!no\s)(?:allergic to|allergy to)\s+([a-z0-9 ,/-]+?)(?:[.!?;]|$)/i
  );
  if (nkdaMatch) {
    allergies = { extracted: true, value: `None reported ("${nkdaMatch[0]}")` };
  } else if (allergyMatch && !/\b(?:nothing|anything|none)\b/i.test(allergyMatch[1])) {
    const substance = allergyMatch[1].trim();
    allergies = {
      extracted: true,
      value: `ALERT: ${substance} ("${allergyMatch[0].replace(/[.!?;]$/, "").trim()}")`
    };
    redFlags.push(`Reported allergy: ${substance}`);
  }

  const transcriptPainMatch = clean.match(
    /\bpain(?:\s+is|\s+level)?\s+(\d{1,2})\s*(?:out of 10|\/10)\b/i
  );
  let painSeverity = {
    extracted: false,
    value: "Not stated in signing — patient may tap 0–10 visual scale on left"
  };
  if (selectedPainLevel !== null && transcriptPainMatch) {
    painSeverity = {
      extracted: true,
      value: `${selectedPainLevel}/10 selected on visual scale (transcript also noted "${transcriptPainMatch[0]}")`
    };
  } else if (selectedPainLevel !== null) {
    painSeverity = {
      extracted: true,
      value: `${selectedPainLevel} / 10 (Patient tapped visual scale)`
    };
  } else if (transcriptPainMatch) {
    painSeverity = {
      extracted: true,
      value: `${transcriptPainMatch[1]} / 10 ("${transcriptPainMatch[0]}")`
    };
  }

  return {
    hasTranscript: true,
    chiefComplaint,
    bodyLocation,
    painSeverity,
    durationOnset,
    allergies,
    clinicalContext,
    negatedFindings,
    redFlags
  };
}

export function buildVttFromSegments(segments = [], fallbackText = "") {
  const lines = ["WEBVTT", ""];
  const fmt = (sec) => {
    const safe = Math.max(0, Number(sec) || 0);
    const hrs = Math.floor(safe / 3600);
    const mins = Math.floor((safe % 3600) / 60);
    const secs = (safe % 60).toFixed(3);
    const [sInt, sMs] = secs.split(".");
    return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(
      sInt
    ).padStart(2, "0")}.${sMs}`;
  };

  if (Array.isArray(segments) && segments.length > 0) {
    segments.forEach((seg, idx) => {
      lines.push(String(idx + 1));
      lines.push(`${fmt(seg.start)} --> ${fmt(seg.end ?? Number(seg.start) + 3)}`);
      lines.push((seg.text || "").trim());
      lines.push("");
    });
  } else if (fallbackText) {
    lines.push("1");
    lines.push("00:00:00.000 --> 00:00:15.000");
    lines.push(fallbackText.trim());
    lines.push("");
  }
  return lines.join("\n");
}
