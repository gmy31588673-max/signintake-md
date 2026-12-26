// Deterministic, Zero-Hallucination Clinical Intake Field Extractor (v1.3 Final Release)
//
// Upgrades in v1.3:
// 1. Full CDC Emergency Quartet Red-Flag coverage:
//    - Respiratory distress (difficulty/trouble breathing, shortness of breath)
//    - Thoracic pain/pressure (chest pain, chest pressure, persistent pain in the chest)
//    - Neurological altered mental status (new confusion, confused, inability to wake, hard to wake)
//    - Cyanosis / Hypoxia sign (bluish lips or face, blue lips, pale/gray lips)
// 2. Clause-bounded Negation Detection ("no difficulty breathing", "not confused", "without bluish lips")
//    so negated red-flag signs NEVER trigger false alarms.
// 3. Deduplication so "persistent pain in the chest" does not double-trigger generic "persistent pain".

const NEGATION_PREFIX_REGEX =
  /\b(?:no|not|never|without|denies|denied|free of|rule out|don'?t have|do not have|doesn'?t have|neither|nor)\s+(?:[a-z]+\s+){0,4}$/i;

function isNegatedInContext(fullText, matchIndex) {
  const start = Math.max(0, matchIndex - 48);
  const precedingWindow = fullText.slice(start, matchIndex);
  const lastSentenceBreak = Math.max(
    precedingWindow.lastIndexOf("."),
    precedingWindow.lastIndexOf(";"),
    precedingWindow.lastIndexOf("!"),
    precedingWindow.lastIndexOf("?"),
    precedingWindow.lastIndexOf(" but ")
  );
  const clausePrefix =
    lastSentenceBreak >= 0 ? precedingWindow.slice(lastSentenceBreak + 1) : precedingWindow;
  return NEGATION_PREFIX_REGEX.test(clausePrefix);
}

const BODY_LOCATION_PATTERNS = [
  { label: "Chest / Thoracic", regex: /\b(chest|rib|ribs|breastbone|sternum|lungs?)\b/gi },
  { label: "Lips / Face (Perioral)", regex: /\b(lips?|face|facial|jaw)\b/gi },
  { label: "Head / Neurological", regex: /\b(head|headache|forehead|temple)\b/gi },
  { label: "Eyes / Nose / Mouth / Throat", regex: /\b(eyes?|ears?|nose|mouth|sinus|throat|neck|swallow)\b/gi },
  { label: "Abdomen / Stomach", regex: /\b(stomach|abdomen|abdominal|belly|nausea|vomiting)\b/gi },
  { label: "Back / Spine", regex: /\b(back|spine|lumbar|shoulder|shoulders)\b/gi },
  { label: "Upper Extremity (Arm / Hand)", regex: /\b(arms?|wrist|wrists|hands?|fingers?|elbow)\b/gi },
  { label: "Lower Extremity (Leg / Foot)", regex: /\b(legs?|knees?|ankles?|foot|feet|toes?)\b/gi },
  { label: "Skin / Surface", regex: /\b(skin|rash|cut|wound|burn|burns|bleeding)\b/gi }
];

const SYMPTOM_AND_CLINICAL_PATTERNS = [
  {
    id: "dyspnea",
    label: "Respiratory Distress / Dyspnea",
    regex:
      /\b(difficulty breathing|trouble breathing|short(?:ness)? of breath|can'?t breathe|cannot breathe|hard to breathe|struggling to breathe|gasping)\b/gi,
    redFlag: true
  },
  {
    id: "chest_pain",
    label: "Chest Pain / Thoracic Pressure",
    regex:
      /\b(chest (?:feels )?(?:tight|tightness|pain|pressure|squeezing|hurts)|(?:persistent )?(?:pain|pressure) (?:or (?:pain|pressure) )?in (?:the |my )?chest)\b/gi,
    redFlag: true
  },
  {
    id: "confusion",
    label: "Altered Mental Status / Confusion",
    regex:
      /\b(new confusion|confused|confusion|inability to wake|unable to wake|hard to wake(?: up)?|can'?t wake up|unresponsive)\b/gi,
    redFlag: true
  },
  {
    id: "cyanosis",
    label: "Cyanosis (Bluish Lips or Face)",
    regex:
      /\b((?:bluish|blue|grayish|pale or blue)\s+(?:lips?|face)(?:\s+or\s+(?:face|lips?))?)\b/gi,
    redFlag: true
  },
  {
    id: "covid_isolation",
    label: "COVID-19 / Infectious Home Isolation",
    regex: /\b(covid-?19|coronavirus|separate from everyone else|choose one room|isolate|quarantine)\b/gi,
    redFlag: false
  },
  {
    id: "hazmat",
    label: "Radiation / Hazmat Emergency Exposure",
    regex: /\b(radiation emergency|chemical smoke|hazmat)\b/gi,
    redFlag: true
  },
  {
    id: "fever",
    label: "Fever / Chills",
    regex: /\b(high fever|fever|chills)\b/gi,
    redFlag: false
  },
  {
    id: "cough",
    label: "Cough",
    regex: /\b(dry cough|cough|coughing)\b/gi,
    redFlag: false
  },
  {
    id: "dizziness",
    label: "Dizziness / Syncope Risk",
    regex: /\b(dizzy|dizziness|faint|lightheaded)\b/gi,
    redFlag: true
  },
  {
    id: "throat_burn",
    label: "Acute Throat / Airway Burn",
    regex: /\b(throat burns)\b/gi,
    redFlag: true
  },
  {
    id: "wound",
    label: "Open Wound / Bleeding",
    regex: /\b(open (?:skin )?cut|wound|bleeding|laceration)\b/gi,
    redFlag: false
  },
  {
    id: "generic_severe_pain",
    label: "Severe / Persistent Pain",
    regex: /\b(severe pain|sharp pain|persistent pain)(?!\s+(?:or\s+pressure\s+)?in\s+(?:the\s+|my\s+)?chest)\b/gi,
    redFlag: true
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
      negatedFindings: [],
      redFlags: []
    };
  }

  const activeFindings = [];
  const negatedFindings = [];
  const redFlags = [];

  for (const item of SYMPTOM_AND_CLINICAL_PATTERNS) {
    const matches = [...clean.matchAll(item.regex)];
    if (matches.length === 0) continue;

    const first = matches[0];
    const phrase = first[0];
    const negated = isNegatedInContext(clean, first.index ?? 0);

    if (negated) {
      negatedFindings.push(
        `Denies / No ${item.label.toLowerCase()} ("...${clean
          .slice(Math.max(0, (first.index ?? 0) - 12), (first.index ?? 0) + phrase.length)
          .trim()}")`
      );
    } else {
      activeFindings.push(`${item.label} ("${phrase}")`);
      if (item.redFlag) {
        redFlags.push(`${item.label} ("${phrase}")`);
      }
    }
  }

  let chiefComplaint;
  if (activeFindings.length > 0) {
    const negSuffix =
      negatedFindings.length > 0 ? ` | Pertinent negatives: ${negatedFindings.join("; ")}` : "";
    chiefComplaint = {
      extracted: true,
      value: `${activeFindings.join("; ")}${negSuffix}`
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
    if (matches.length > 0) {
      matchedLocations.push(`${loc.label} ("${matches[0][0]}")`);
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
    /\b(no known (?:drug |medication )?allergies|no allergies|not allergic to anything)\b/i
  );
  const allergyMatch = clean.match(
    /\b(?<!not\s)(?:allergic to|allergy to)\s+([a-z0-9 ,/-]+?)(?:[.!?;]|$)/i
  );
  if (nkdaMatch) {
    allergies = { extracted: true, value: `None reported ("${nkdaMatch[0]}")` };
  } else if (allergyMatch) {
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
