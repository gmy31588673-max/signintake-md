// Deterministic, Zero-Hallucination Clinical Intake Field Extractor (v1.4.7 Final Matrix-Verified Release)
//
// Upgrades in v1.4.7 (Final Comprehensive Negation-Scope & Red-Flag Variant Architecture):
// 1. Clause-Scoped Two-Tier Negation Engine (`isNegatedInContext`):
//    - Strips closed parenthetical remarks `(...)` (e.g. "(which is not like before)") and relative
//      comparison sub-clauses ("which/that is not ...") before evaluating downstream symptoms so an
//      embedded `not` NEVER leaks across `)` or `,` onto coordinated main-clause symptoms.
//    - Excludes ALL comparative & identity idioms (`not like before`, `not like usual`, `not like normal`,
//      `not like oneself`, `not like yourself/myself/himself/herself/themselves`, `not like your/my/... normal/usual self`,
//      `not acting/feeling/seeming like ...`, `not yourself/oneself`) from acting as symptom negators.
//    - Splits negation scope cleanly:
//      * List-capable negators (`no`, `denies`, `without`, `negative for`, `do/does/did/have not have`,
//        `not having/experiencing/feeling`) span bare noun lists ("no fever, chest pain, or difficulty waking")
//        until a hard clause break or an affirmative verb/clause reset (`, or have`, `or have`, `or are`,
//        `or feel`, `or experience`, `or get`, `when you have`, `patient has`, etc.).
//      * Local predicate `not` / `never` ("not confused", "is not usual") NEVER crosses a comma `,`,
//        parenthesis `)`, or coordinated verb boundary.
// 2. Full 4-Category Emergency Red-Flag Coverage (Counted Independently, Zero Anatomical Hallucination):
//    - Respiratory (`dyspnea`): difficulty/trouble/problems/hard time breathing, shortness/short of breath,
//      hard to breathe, can't/cannot/unable to breathe, struggling to breathe, gasping (deduplicated as 1).
//    - Thoracic vs. Site-Unspecified Pressure/Pain (`chest_pain` vs. `persistent_pressure_or_pain`):
//      `chest_pain` matches only when "chest" is stated ("constant chest pressure or pain", "chest pain",
//      "chest pressure", "pressure in the chest"); `persistent_pressure_or_pain` captures unlocalized
//      "pressure or pain", "persistent/constant/on-going pain or pressure" without inventing "chest" and
//      is suppressed whenever `chest_pain` is positive (zero double-counting, zero blood/peer/work pressure false alarms).
//    - Cognitive Confusion (`confusion`): confused, confusion, new/acute/sudden confusion, difficulty/trouble
//      thinking, plus positive behavioural idioms ("not acting like self/yourself", "not like your normal self").
//    - Arousal / Wake Deficit (`arousal_wake_deficit`, counted separately from `confusion`):
//      hard time waking (up), difficulty waking (up), trouble waking (up), can't/cannot/unable/inability to wake (up),
//      hard time staying awake, difficulty/trouble/unable to stay awake, unresponsive (zero insomnia "staying awake late" false alarms).

const CLOSED_PAREN_REGEX = /\([^()]*\)/g;

// Relative comparison clauses e.g. "which is not like before", "that is not normal/usual"
const RELATIVE_COMPARISON_CLAUSE_REGEX =
  /\b(?:which|that)\s+(?:is|was|are|were|seems?|feels?)\s+not\s+(?:like\b[^,.;!?\n]*|(?:normal|usual|typical)\b)/gi;

const HARD_CLAUSE_BREAK_REGEX =
  /(?:[.;!?\n—–)]|\b(?:but|however|although|though|except|yet|whereas|which|while|when|whenever|if|because)\b)/gi;

// Comparative idioms where "not" modifies a comparison/identity standard rather than negating a symptom
const COMPARATIVE_NOT_LOOKAHEAD =
  "(?!\\s+(?:(?:acting|feeling|seeming|behaving)\\s+)?like\\b)(?!\\s+acting\\s+(?:normal(?:ly)?|usual(?:ly)?|right)\\b)(?!\\s+(?:your|my|his|her|their|one'?s)\\s+(?:normal|usual)\\s+self\\b)(?!\\s+(?:yourself|myself|himself|herself|themselves|oneself)\\b)";

// Tier A: List-capable negators that can govern coordinated bare noun lists ("no chest pain, confusion, or difficulty waking")
const LIST_NEGATION_CUE_REGEX = new RegExp(
  "\\b(?:negative\\s+for|free\\s+of|ruled?\\s+out|" +
    "(?:don'?t|do\\s+not|doesn'?t|does\\s+not|didn'?t|did\\s+not|haven'?t|have\\s+not|hasn'?t|has\\s+not|never)\\s+(?:have|had|feel|felt|experience|experienced|report|reported)\\b|" +
    "not\\s+(?:having|experiencing|feeling|reporting)\\b|" +
    "no(?!\\s+longer\\b)|without|denies|denied|denying|neither|nor)\\b",
  "gi"
);

// Tier B: Local adverbial/predicate negators ("not confused", "no longer dizzy") — strictly local to current comma-free sub-clause
const LOCAL_NEGATION_CUE_REGEX = new RegExp(
  `\\b(?:no\\s+longer|stopped|never|(?:(?:is|are|was|were)n'?t|not)${COMPARATIVE_NOT_LOOKAHEAD})\\b`,
  "gi"
);

// Resets negation scope when a new affirmative predicate or coordinated verb phrase starts
// (e.g. ", or have a hard time waking up", "or feel ...", "or are ...", "and patient has ...")
const AFFIRMATIVE_RESET_REGEX =
  /(?:(?:,\s*|\b(?:or|and)\s+)(?:have|has|had|feel|feels|feeling|am|is|are|was|were|experience|experiences|experiencing|get|gets|getting|develop|develops|developed|start|starts|started|begin|begins|began)\b|\b(?:now\s+(?:has|have|feels?|experiencing)|still\s+(?:has|have|feels?)|also\s+(?:has|have|feels?)|reports?|reporting|complains?\s+of|complaining\s+of|presents?\s+with|presenting\s+with|developed|started\s+having|(?:i|you|he|she|they|we|patient|person|adults?|children)\s+(?:have|has|had|feel|feels|felt|am|is|are|got|get|gets|experience|experiences|experienced|experiencing))\b)/i;

const POST_NEGATION_REGEX =
  /^(?:\s*(?::|-|—|–|is|are|was|were|has|have|now)?\s*(?:none|not\s+present|absent|negative|gone|all\s+gone|resolved|subsided|ruled\s+out|stopped|cleared)\b)/i;

export function isNegatedInContext(fullText, matchIndex, matchLength = 0) {
  // 1. Post-position ASL / clinical charting negation (e.g. "Chest pain: none", "Headache: gone")
  if (matchLength > 0) {
    const rawSuffix = fullText.slice(
      matchIndex + matchLength,
      Math.min(fullText.length, matchIndex + matchLength + 36)
    );
    if (POST_NEGATION_REGEX.test(rawSuffix)) {
      return true;
    }
  }

  // 2. Sanitize preceding window: neutralize already-closed parentheticals `(...)` and
  //    relative comparison clauses (`which is not like before`, `that is not normal`)
  const windowStart = Math.max(0, matchIndex - 180);
  let precedingWindow = fullText.slice(windowStart, matchIndex);
  precedingWindow = precedingWindow.replace(CLOSED_PAREN_REGEX, (m) => " ".repeat(m.length));
  precedingWindow = precedingWindow.replace(RELATIVE_COMPARISON_CLAUSE_REGEX, (m) =>
    " ".repeat(m.length)
  );

  // 3. Slice from most recent hard clause break (`; . ! ? ) but which when if ...`)
  let clauseStartIdx = 0;
  for (const brk of precedingWindow.matchAll(HARD_CLAUSE_BREAK_REGEX)) {
    clauseStartIdx = (brk.index ?? 0) + brk[0].length;
  }
  const clausePrefix = precedingWindow.slice(clauseStartIdx);

  // 4. Evaluate Tier A (list-capable negators: `no`, `denies`, `without`, `do not have`, etc.)
  const listNegs = [...clausePrefix.matchAll(LIST_NEGATION_CUE_REGEX)];
  if (listNegs.length > 0) {
    const lastListNeg = listNegs[listNegs.length - 1];
    const betweenList = clausePrefix.slice((lastListNeg.index ?? 0) + lastListNeg[0].length);
    if (betweenList.length <= 135 && !AFFIRMATIVE_RESET_REGEX.test(betweenList)) {
      return true;
    }
  }

  // 5. Evaluate Tier B (local predicate `not` / `no longer` / `stopped`):
  //    Strictly confined within the current comma-free sub-clause and cannot cross `,` or `\bor\b` + verb/article
  const localNegs = [...clausePrefix.matchAll(LOCAL_NEGATION_CUE_REGEX)];
  if (localNegs.length > 0) {
    const lastLocalNeg = localNegs[localNegs.length - 1];
    const betweenLocal = clausePrefix.slice((lastLocalNeg.index ?? 0) + lastLocalNeg[0].length);
    const crossedSubClause =
      /,|\s[-—–]\s/.test(betweenLocal) ||
      /\b(?:or|and)\s+(?:a|an|the|when|if|have|has|had|feel|feels|feeling|are|is|am|experience|experiencing|get|getting|hard|difficult(?:y)?|trouble|problems?|unable|inability|can'?t|cannot|persistent|constant|ongoing|on-?going|chest|short(?:ness)?|bluish|blue)\b/i.test(
        betweenLocal
      );
    if (
      !crossedSubClause &&
      betweenLocal.length <= 60 &&
      !AFFIRMATIVE_RESET_REGEX.test(betweenLocal)
    ) {
      return true;
    }
  }

  return false;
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

const NON_CLINICAL_PRESSURE_PREFIX =
  "(?<!blood[\\s-])(?<!peer[\\s-])(?<!social[\\s-])(?<!work[\\s-])(?<!time[\\s-])(?<!academic[\\s-])(?<!financial[\\s-])(?<!family[\\s-])(?<!water[\\s-])(?<!air[\\s-])(?<!tire[\\s-])(?<!barometric[\\s-])";

const SYMPTOM_AND_CLINICAL_PATTERNS = [
  // ================= P0: HIGH-ACUITY EMERGENCY RED FLAGS =================
  {
    id: "dyspnea",
    tier: "P0",
    label: "Respiratory Distress / Dyspnea",
    regex:
      /\b((?:difficulty|difficult|trouble|problems?|hard(?:\s+time)?)\s+breathing|breathing\s+(?:difficulty|trouble|problems?)|short(?:ness)?\s+of\s+breath|can'?t\s+breathe|cannot\s+breathe|(?:unable|hard|difficult|struggling)\s+to\s+breathe|gasping(?:\s+for\s+air)?)\b/gi,
    redFlag: true
  },
  {
    id: "chest_pain",
    tier: "P0",
    label: "Chest Pain / Thoracic Pressure",
    regex:
      /\b((?:(?:persistent|on-?going|ongoing|continuing|constant|continuous|unrelenting|crushing|severe|heavy|acute)\s+)?chest\s+(?:feels\s+|is\s+)?(?:tight|tightness|pain(?:ful)?|pressure|squeezing|hurts?|hurting|aching|burning|discomfort|heavy|heaviness)(?:\s+(?:or|and)\s+(?:(?:persistent|ongoing|on-?going|constant)\s+)?(?:pain|pressure|tightness|discomfort))?|(?:(?:persistent|on-?going|ongoing|continuing|constant|continuous|unrelenting|crushing|severe|heavy|acute)\s+)?(?:pain|pressure|tightness|hurting|aching|squeezing)(?:\s+(?:or|and)\s+(?:pain|pressure|tightness))?\s+in\s+(?:the\s+|my\s+|your\s+|his\s+|her\s+|their\s+)?chest)\b/gi,
    redFlag: true
  },
  {
    id: "persistent_pressure_or_pain",
    tier: "P0",
    excludeOverlappingFrom: ["chest_pain"],
    suppressIfPositiveIds: ["chest_pain"],
    label: "Persistent Pressure or Pain",
    regex: new RegExp(
      "\\b(" +
        `(?:(?:persistent|on-?going|ongoing|continuing|constant|continuous|unrelenting|crushing|severe|heavy)\\s+)?(?:${NON_CLINICAL_PRESSURE_PREFIX}pressure\\s+(?:or|and)\\s+(?:pain|tightness)|pain\\s+(?:or|and)\\s+(?:pressure|tightness))` +
        "|(?:severe|excruciating|unbearable|sharp|persistent|on-?going|ongoing|continuing|constant|continuous|unrelenting|crushing)\\s+pain" +
        `|(?:persistent|on-?going|ongoing|continuing|constant|continuous|unrelenting|crushing)\\s+(?!blood\\b|peer\\b|social\\b|work\\b|time\\b|academic\\b|financial\\b|family\\b|water\\b|air\\b|tire\\b|barometric\\b)${NON_CLINICAL_PRESSURE_PREFIX}pressure(?!\\s+(?:at|from|in)\\s+(?:work|school|class|peers?|friends?|family)\\b)` +
        ")\\b",
      "gi"
    ),
    redFlag: true
  },
  {
    id: "confusion",
    tier: "P0",
    label: "Altered Mental Status / Confusion",
    regex:
      /\b(new\s+confusion|acute\s+confusion|sudden\s+confusion|confused|confusion|disoriented|disorientation|delirious|delirium|(?:difficulty|difficult|trouble|hard(?:\s+time)?)\s+thinking|can'?t\s+think\s+clearly|not\s+acting\s+(?:normal(?:ly)?|like\s+(?:(?:your|my|his|her|their|one'?s)\s+(?:(?:normal|usual)\s+)?)?(?:self|yourself|myself|himself|herself|themselves|oneself))|not\s+like\s+(?:your|my|his|her|their|one'?s)\s+(?:normal|usual)\s+self)\b/gi,
    redFlag: true
  },
  {
    id: "arousal_wake_deficit",
    tier: "P0",
    label: "Difficulty Waking / Inability to Stay Awake",
    regex:
      /\b((?:difficulty|difficult|trouble|problems?|hard(?:\s+time)?|struggling)\s+waking(?:\s+(?:them|him|her|you|me|someone))?(?:\s+up)?|(?:inability|unable|hard|difficult|struggling)\s+to\s+wake(?:\s+(?:them|him|her|you|me|someone))?(?:\s+up)?|(?:can'?t|cannot|won'?t)\s+wake(?:\s+(?:them|him|her|you|me|someone))?(?:\s+up)?|(?:difficulty|difficult|trouble|problems?|hard(?:\s+time)?|inability|struggling)\s+staying\s+awake|(?:unable|hard|difficult|inability|struggling)\s+to\s+stay\s+awake|(?:can'?t|cannot)\s+stay\s+awake|unresponsive)\b/gi,
    redFlag: true
  },
  {
    id: "cyanosis",
    tier: "P0",
    label: "Cyanosis (Bluish Lips or Face)",
    regex:
      /\b(cyanosis|pale,?\s+gray(?:ish)?,?\s+or\s+blue(?:-colored)?\s+(?:skin,?\s+)?(?:lips?|face|nail\s*beds?)(?:,?\s*(?:or\s+)?(?:lips?|face|nail\s*beds?))*|(?:bluish|blue(?:-colored)?|grayish|purplish|purple|pale\s+or\s+blue)\s+(?:skin,?\s+)?(?:lips?|face|nail\s*beds?)(?:,?\s*(?:or\s+)?(?:face|lips?|nail\s*beds?))*|(?:blue|bluish|grayish|purplish|purple)\s+(?:color\s+)?(?:around|on|in)\s+(?:the\s+|your\s+|my\s+|his\s+|her\s+)?(?:lips?|mouth|face|nail\s*beds?)|(?:lips?|face|nail\s*beds?)(?:\s+or\s+(?:face|lips?|nail\s*beds?))?\s+(?:(?:(?:are|is|were|was)\s+)?(?:look(?:s|ing)?|turn(?:ed|ing)?|appear(?:s|ing)?|becoming)|are|is)\s+(?:blue|bluish|gray|grayish|purple|purplish))\b/gi,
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
  const matchedSpansById = new Map();
  const positiveIds = new Set();

  for (const item of SYMPTOM_AND_CLINICAL_PATTERNS) {
    if (
      Array.isArray(item.suppressIfPositiveIds) &&
      item.suppressIfPositiveIds.some((supId) => positiveIds.has(supId))
    ) {
      continue;
    }

    let matches = [...clean.matchAll(item.regex)];
    if (matches.length === 0) continue;

    if (Array.isArray(item.excludeOverlappingFrom) && item.excludeOverlappingFrom.length > 0) {
      const excludedSpans = item.excludeOverlappingFrom.flatMap(
        (refId) => matchedSpansById.get(refId) || []
      );
      if (excludedSpans.length > 0) {
        matches = matches.filter((m) => {
          const mStart = m.index ?? 0;
          const mEnd = mStart + m[0].length;
          return !excludedSpans.some(([eStart, eEnd]) => mStart < eEnd && mEnd > eStart);
        });
      }
      if (matches.length === 0) continue;
    }

    matchedSpansById.set(
      item.id,
      matches.map((m) => {
        const s = m.index ?? 0;
        return [s, s + m[0].length];
      })
    );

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
      positiveIds.add(item.id);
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
  if (activeFindings.length > 0) {
    for (const loc of BODY_LOCATION_PATTERNS) {
      const matches = [...clean.matchAll(loc.regex)];
      const positiveLoc = matches.find(
        (m) => !isNegatedInContext(clean, m.index ?? 0, m[0].length)
      );
      if (positiveLoc) {
        matchedLocations.push(`${loc.label} ("${positiveLoc[0]}")`);
      }
    }
  }
  const bodyLocation =
    matchedLocations.length > 0
      ? { extracted: true, value: matchedLocations.join(", ") }
      : {
          extracted: false,
          value: "Not stated in signing — use Prompt #2 (Pain Site & Onset) below"
        };

  const uniqueDurations =
    activeFindings.length > 0
      ? [...new Set([...clean.matchAll(DURATION_REGEX)].map((m) => m[1].trim()))]
      : [];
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
