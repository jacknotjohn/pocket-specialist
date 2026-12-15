// Synthetic patients for the demo. No real people. Dates are written as
// "days ago" so the charts always look current.

const d = (daysAgo) => new Date(Date.now() - daysAgo * 86_400_000).toISOString().slice(0, 10);

export const CLINIC = {
  ehr_name: "ChartView",
  clinic: "Harbor Family Medicine",
  provider: { name: "Priya Raman, MD", role: "Family Medicine" },
};

export const ORDER_CATALOG = [
  { id: "lab.cbc", type: "Lab", label: "CBC with differential" },
  { id: "lab.ferritin", type: "Lab", label: "Ferritin" },
  { id: "lab.ttg_iga", type: "Lab", label: "Celiac screen (tTG-IgA with total IgA)" },
  { id: "lab.hpsat", type: "Lab", label: "H. pylori stool antigen", prep: "Off antibiotics 4 weeks and off PPIs at least 2 weeks before collection." },
  { id: "lab.hpsat_test_of_cure", type: "Lab", label: "H. pylori stool antigen, test of cure", prep: "Collect no sooner than 4 weeks after treatment ends; off PPIs at least 2 weeks." },
  { id: "lab.inr", type: "Lab", label: "INR" },
  { id: "lab.bun", type: "Lab", label: "BUN" },
  { id: "nursing.weight", type: "Nursing", label: "Obtain measured weight" },
  { id: "rx.hp_bmt_quad", type: "Medication", label: "H. pylori bismuth quadruple therapy (PBMT), 14 days", detail: "PPI standard dose BID + bismuth subsalicylate 524 mg QID + metronidazole 500 mg QID + tetracycline 500 mg QID" },
  { id: "rx.hp_clamet_quad", type: "Medication", label: "H. pylori CLAMET quadruple therapy (PAMC), 14 days", detail: "PPI standard dose BID + amoxicillin 1000 mg BID + metronidazole 500 mg BID + clarithromycin 500 mg BID" },
  { id: "rx.ppi_daily", type: "Medication", label: "Pantoprazole 40 mg once daily before breakfast, 8 weeks" },
  { id: "rx.ppi_bid", type: "Medication", label: "Pantoprazole 40 mg twice daily, 8 weeks" },
  { id: "med.stop_nsaid", type: "Medication change", label: "Discontinue NSAID; use acetaminophen for pain" },
  { id: "med.hold_ppi", type: "Medication change", label: "Hold PPI for 2 weeks before H. pylori testing" },
  { id: "visit.followup", type: "Follow-up", label: "Follow-up visit to reassess symptoms" },
];

export function seedPatients() {
  return [
    {
      id: "pt-1001",
      name: "Elena Marquez",
      age: 57,
      sex: "F",
      mrn: "HFM-204417",
      scenario: "Workup complete, H. pylori positive",
      allergies: [{ substance: "Penicillin", reaction: "Rash (childhood)" }],
      problems: [
        { name: "Dyspepsia", icd10: "K30", onset: d(14) },
        { name: "Osteoarthritis, right knee", icd10: "M17.11", onset: d(900) },
        { name: "Hypertension", icd10: "I10", onset: d(2200) },
        { name: "Postmenopausal", icd10: "Z78.0", onset: d(1800) },
      ],
      medications: [
        { name: "Ibuprofen 400 mg", sig: "1 tablet two to three times daily as needed for knee pain", source: "Over the counter", started: d(180) },
        { name: "Lisinopril 10 mg", sig: "1 tablet daily", source: "Prescribed", started: d(2100) },
      ],
      vitals: [
        { date: d(0), weight_lb: 157.0, bp: "128/78", hr: 72 },
        { date: d(14), weight_lb: 156.8, bp: "132/80", hr: 74 },
        { date: d(245), weight_lb: 156.4, bp: "130/82", hr: 70 },
      ],
      family_history: [
        "Mother: hypertension",
        "Father: myocardial infarction at 70",
        "No family history of esophageal, gastric or colorectal cancer",
      ],
      social_history: "Non-smoker. Alcohol: one glass of wine a week. Two cups of coffee a day. No cannabis.",
      labs: [
        { date: d(14), name: "Hemoglobin", loinc: "718-7", value: 13.4, unit: "g/dL", ref: "12.0-15.5", flag: "" },
        { date: d(14), name: "MCV", loinc: "787-2", value: 89, unit: "fL", ref: "80-100", flag: "" },
        { date: d(14), name: "Platelets", loinc: "777-3", value: 262, unit: "10^3/uL", ref: "150-400", flag: "" },
        { date: d(14), name: "Ferritin", loinc: "2276-4", value: 58, unit: "ng/mL", ref: "15-150", flag: "" },
        { date: d(14), name: "tTG-IgA", loinc: "31017-7", value: "Negative (<2 U/mL)", unit: "", ref: "Negative", flag: "" },
        { date: d(14), name: "H. pylori stool antigen", loinc: "17780-8", value: "POSITIVE", unit: "", ref: "Negative", flag: "A" },
      ],
      notes: [
        {
          date: d(0), type: "Office visit", author: "Priya Raman, MD",
          text: `CC: Follow-up of upper abdominal pain; review of lab results.

HPI: 57-year-old woman with about 4 months of burning epigastric pain and bloating after meals. This is new for her; she has never had similar symptoms. Pain is not relieved by antacids. Heartburn is not a prominent symptom and she has no regurgitation. She has taken ibuprofen 400 mg two to three times a day for right knee osteoarthritis for roughly 6 months. She has not taken any acid-suppressing medication and has had no antibiotics in the past 3 months.

ROS: Denies difficulty or pain with swallowing. No nausea or vomiting. No black or tarry stools, no blood in stool, no hematemesis. Appetite normal. Weight stable.

PMH: Hypertension, right knee OA. No history of peptic ulcer disease or GI bleeding.
FH: No esophageal, gastric or colorectal cancer.

Exam: Weight 157.0 lb (156.4 lb eight months ago). Abdomen soft, mild epigastric tenderness, no masses, no organomegaly.

Results (2 weeks ago): Hgb 13.4, ferritin 58, tTG-IgA negative, H. pylori stool antigen POSITIVE.

A/P: Dyspepsia with positive H. pylori. Patient is anxious about the result and asks to see a stomach specialist. Will refer to GI for evaluation and possible upper endoscopy. Medication and lifestyle factors not yet reviewed in detail.`,
        },
        {
          date: d(14), type: "Office visit", author: "Priya Raman, MD",
          text: `CC: Upper abdominal pain for 3-4 months.
A/P: Dyspepsia. Ordered CBC, ferritin, celiac screen and H. pylori stool antigen. Return in 2 weeks.`,
        },
      ],
      orders: [],
    },
    {
      id: "pt-1002",
      name: "Daniel Okafor",
      age: 44,
      sex: "M",
      mrn: "HFM-198260",
      scenario: "Workup incomplete",
      allergies: [{ substance: "No known drug allergies", reaction: "" }],
      problems: [
        { name: "Dyspepsia", icd10: "K30", onset: d(0) },
        { name: "Hyperlipidemia", icd10: "E78.5", onset: d(700) },
      ],
      medications: [
        { name: "Omeprazole 20 mg", sig: "1 capsule daily (self-started about 3 weeks ago)", source: "Over the counter", started: d(21) },
        { name: "Atorvastatin 20 mg", sig: "1 tablet daily", source: "Prescribed", started: d(690) },
        { name: "Acetaminophen 500 mg", sig: "As needed for headache", source: "Over the counter", started: d(1500) },
      ],
      vitals: [
        { date: d(0), weight_lb: null, bp: "Not taken (video visit)", hr: null },
        { date: d(425), weight_lb: 203.0, bp: "126/80", hr: 68 },
      ],
      family_history: [
        "Father: colon polyps",
        "No family history of esophageal or gastric cancer",
      ],
      social_history: "Non-smoker. Alcohol: 3-4 beers on weekends. No cannabis.",
      labs: [
        { date: d(425), name: "LDL cholesterol", loinc: "13457-7", value: 96, unit: "mg/dL", ref: "<100", flag: "" },
        { date: d(1110), name: "Hemoglobin", loinc: "718-7", value: 15.1, unit: "g/dL", ref: "13.5-17.5", flag: "" },
      ],
      notes: [
        {
          date: d(0), type: "Video visit", author: "Priya Raman, MD",
          text: `CC: Upper abdominal discomfort and bloating.

HPI: 44-year-old man with about 3 months of upper abdominal bloating and epigastric discomfort after meals. New for him. He started over-the-counter omeprazole 20 mg daily about 3 weeks ago with partial relief. No heartburn. He thinks he may have lost some weight because his clothes feel looser, but he has not weighed himself.

PMH: Hyperlipidemia. No history of peptic ulcer disease.
FH: Father with colon polyps. No esophageal or gastric cancer.
Medications reviewed: no aspirin or NSAID use; takes acetaminophen occasionally.

Exam: Video visit, no weight or abdominal exam obtained.

A/P: Dyspepsia, only partly better on omeprazole. Refer to GI for evaluation and possible endoscopy.`,
        },
      ],
      orders: [],
    },
  ];
}

/** Text the provider would plausibly type into the referral form for each patient. */
export const REFERRAL_DEFAULTS = {
  "pt-1001": {
    specialty: "Gastroenterology",
    priority: "Routine",
    icd10: "K30",
    reason: "Dyspepsia, H. pylori positive",
    message: "57F with 4 months of epigastric pain and bloating. H. pylori stool antigen came back positive. She is worried and would like to see a specialist. Please evaluate and consider upper endoscopy.",
  },
  "pt-1002": {
    specialty: "Gastroenterology",
    priority: "Routine",
    icd10: "K30",
    reason: "Dyspepsia not resolving on omeprazole",
    message: "44M with 3 months of epigastric discomfort and bloating, only partial relief on OTC omeprazole. Possible weight loss. Please evaluate; does he need an EGD?",
  },
};
