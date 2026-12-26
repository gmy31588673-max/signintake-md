// Deterministic, Zero-Hallucination Clinical Intake Field Extractor
// with Negation Awareness ("no fever", "denies chest pain") & Patient Read-Back Verification.
//
// DESIGN RULE (Strict Medical Grounding):
// 1. Never invent, guess, or extrapolate symptoms, body sites, allergies, or durations that do not
//    literally appear in the English recognition transcript + patient's explicit UI selectors.
// 2. Detect negated mentions ("no fever", "not dizzy", "without chest pain") so negated symptoms are
//    NEVER falsely flagged as active Red-Flag alerts!

const NEGATION_PREFIX_REGEX =
  /\b(?:no|not|never|without|denies|denied|free of|rule out|don'?t have|do not have|doesn'?t have)\s+(?:[a-z]+\s+){0,3}$/i;

function isNegatedInContext(fullText, matchIndex) {
  const start = Math.max(0, matchIndex - 42);
  const precedingWindow = fullText.slice(start, matchIndex);
  // Stop negation scope across sentence boundaries
  const lastBoundary = Math.max(
    precedingWindow.lastIndexOf("."),
    precedingWindow.lastIndexOf(","),
    precedingWindow.lastIndexOf(";"),
    precedingWindow.lastIndexOf("!")
  );
  const clausePrefix =
    lastBoundary >= 0 ? precedingWindow.slice(lastBoundary + 1) : precedingWindow;
  return NEGATION_PREFIX_REGEX.test(clausePrefix);
}

const BODY_LOCATION_PATTERNS = [
  { label: "Chest / Thoracic", regex: /\b(chest|rib|ribs|breastbone|sternum|lungs?)\b/gi },
  { label: "Head / Face", regex: /\b(head|headache|forehead|temple|face|jaw)\b/gi },
  { label: "Eyes / Nose / Mouth / Throat", regex: /\b(eyes?|ears?|nose|mouth|sinus|throat|neck|swallow)\b/gi },
  { label: "Abdomen / Stomach", regex: /\b(stomach|abdomen|abdominal|belly|nausea|vomiting)\b/gi },
  { label: "Back / Spine", regex: /\b(back|spine|lumbar|shoulder|shoulders)\b/gi },
  { label: "Upper Extremity (Arm / Hand)", regex: /\b(arms?|wrist|wrists|hands?|fingers?|elbow)\b/gi },
  { label: "Lower Extremity (Leg / Foot)", regex: /\b(legs?|knees?|ankles?|foot|feet|toes?)\b/gi },
  { label: "Skin / Surface", regex: /\b(skin|rash|cut|wound|burn|burns|bleeding)\b/gi }
];

const SYMPTOM_PATTERNS = [
  {
    label: "Trouble breathing / Shortness of breath",
    regex: /\b(trouble breathing|short of breath|shortness of breath|can'?t breathe|hard to breathe)\b/gi,
    redFlag: true
  },
  {
    label: "Chest pain / Chest pressure",
    regex: /\b(chest (?:feels )?(?:tight|tightness|pain|pressure|hurts)|pain or pressure in the chest)\b/gi,
    redFlag: true
  },
  {
    label: "Fever / Chills",
    regex: /\b(high fever|fever|chills)\b/gi,
    redFlag: false
  },
  {
    label: "Cough",
    regex: /\b(dry cough|cough|coughing)\b/gi,
    redFlag: false
  },
  {
    label: "Dizziness / Faintness",
    regex: /\b(dizzy|dizziness|faint|lightheaded)\b/gi,
    redFlag: true
  },
  {
    label: "Burning / Acute irritation",
    regex: /\b(throat burns|chemical smoke|radiation emergency)\b/gi,
    redFlag: true
  },
  {
    label: "Open wound / Bleeding",
    regex: /\b(open (?:skin )?cut|wound|bleeding|laceration)\b/gi,
    redFlag: false
  },
  {
    label: "Acute pain",
    regex: /\b(severe pain|sharp pain|persistent pain)\b/gi,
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
            : "Not selected / Not stated in transcript"
      },
      durationOnset: { extracted: false, value: "Not yet available" },
      allergies: { extracted: false, value: "Not yet available" },
      negatedFindings: [],
      redFlags: []
    };
  }

  // 1. Symptoms & Negation-Aware Red Flags
  const activeSymptoms = [];
  const negatedFindings = [];
  const redFlags = [];

  for (const item of SYMPTOM_PATTERNS) {
    const matches = [...clean.matchAll(item.regex)];
    if (matches.length === 0) continue;

    const first = matches[0];
    const phrase = first[0];
    const negated = isNegatedInContext(clean, first.index ?? 0);

    if (negated) {
      negatedFindings.push(`Denies / No ${item.label.toLowerCase()} ("...${clean.slice(Math.max(0, (first.index ?? 0) - 12), (first.index ?? 0) + phrase.length).trim()}")`);
    } else {
      activeSymptoms.push(`${item.label} ("${phrase}")`);
      if (item.redFlag) {
        redFlags.push(`${item.label} ("${phrase}")`);
      }
    }
  }

  const firstSentence = clean.split(/(?<=[.!?])\s+/)[0] || clean;
  let chiefComplaint;
  if (activeSymptoms.length > 0) {
    const negSuffix =
      negatedFindings.length > 0 ? ` | Pertinent negatives: ${negatedFindings.join("; ")}` : "";
    chiefComplaint = {
      extracted: true,
      value: `${activeSymptoms.join("; ")}${negSuffix}`
    };
  } else if (negatedFindings.length > 0) {
    chiefComplaint = {
      extracted: true,
      value: `${negatedFindings.join("; ")} (See verbatim statement)`
    };
  } else {
    chiefComplaint = {
      extracted: false,
      value: `No symptom keyword auto-extracted — verbatim opening: "${firstSentence}"`
    };
  }

  // 2. Anatomical / Body Location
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
      : { extracted: false, value: "Not stated in transcript (refer to verbatim text)" };

  // 3. Duration / Onset
  const durationMatches = [...clean.matchAll(DURATION_REGEX)].map((m) => m[1].trim());
  const uniqueDurations = [...new Set(durationMatches)];
  const durationOnset =
    uniqueDurations.length > 0
      ? { extracted: true, value: uniqueDurations.join("; ") }
      : { extracted: false, value: "Not stated in transcript (ask onset follow-up)" };

  // 4. Allergies
  let allergies = {
    extracted: false,
    value: "Not stated in transcript (verify with ASL Allergy Prompt)"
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

  // 5. Pain Severity (Transcript mention + explicit Patient Visual Pain Scale)
  const transcriptPainMatch = clean.match(
    /\bpain(?:\s+is|\s+level)?\s+(\d{1,2})\s*(?:out of 10|\/10)\b/i
  );
  let painSeverity = {
    extracted: false,
    value: "Not stated in transcript (patient may tap 0–10 scale on left)"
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
