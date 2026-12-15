---
id: gi-ibs
title: Irritable Bowel Syndrome Primary Care Pathway (abbreviated)
specialty: Gastroenterology
version: 0.9.0
status: active
sponsor:
  name: Sam Okonkwo, MD
  role: Lead gastroenterologist and pathway sponsor
  organization: Harbor Digestive Health
  email: sam.okonkwo@harbordigestive.example
  phone: 555-0142
  reviewed: "2026-10-01"
summary: >-
  Positive diagnosis and first-line management of irritable bowel syndrome in primary
  care: confirm symptom criteria, screen for alarm features, complete limited baseline
  tests, then treat by predominant bowel pattern.
source:
  name: Abbreviated demo protocol in the style of the Alberta primary care GI pathways
  note: Shortened for demonstration and not checked line by line against a published pathway. Not for clinical use.

parameters:
  alarm_onset_age:
    value: 50
    label: Symptom onset after this age counts as an alarm feature
    unit: years
  weight_loss_pct:
    value: 5
    label: Unintended weight loss over 6-12 months that counts as an alarm feature
    unit: "% of body weight"

triggers:
  icd10: [K58]
  keywords: [ibs, irritable bowel, constipation, diarrhea, diarrhoea, bowel habit, lower abdominal, cramping]

facts:
  age:
    label: Age
    type: number
    unit: years
    kind: demographic
  predominant_symptom:
    label: Predominant symptom
    type: enum
    values: [epigastric_pain_or_bloating, heartburn_or_regurgitation, lower_abdominal_pain_with_bowel_change, other]
    kind: history
  new_onset:
    label: Symptoms are new (no long-standing history of the same symptoms)
    type: boolean
    kind: history
  fhx_crc_or_ibd:
    label: First-degree relative with colorectal cancer or inflammatory bowel disease
    type: boolean
    kind: history
  rectal_bleeding:
    label: Rectal bleeding
    type: boolean
    kind: history
  nocturnal_symptoms:
    label: Symptoms that wake the patient from sleep
    type: boolean
    kind: history
  weight_loss_pct:
    label: Unintended weight loss over the last 6-12 months
    type: number
    unit: "% of body weight"
    kind: exam
    how: Compare measured weights. Use 0 if weight is stable or up.
  hemoglobin:
    label: Hemoglobin
    type: number
    unit: g/dL
    kind: lab
    max_age_days: 180
    order: lab.cbc
  ttg_iga:
    label: Celiac disease screen (tTG-IgA)
    type: enum
    values: [negative, positive]
    kind: lab
    max_age_days: 1825
    order: lab.ttg_iga
  first_line_measures_weeks:
    label: Weeks of diet and first-line symptom-directed treatment so far
    type: number
    unit: weeks
    kind: treatment
    how: Use 0 if none.

entry:
  label: Recurrent abdominal pain related to defecation or a change in bowel habit
  rule: predominant_symptom == 'lower_abdominal_pain_with_bowel_change'

redirects:
  - id: is_dyspepsia
    label: Predominant symptom is epigastric pain or bloating
    rule: predominant_symptom == 'epigastric_pain_or_bloating'
    to: gi-dyspepsia

red_flags:
  - id: late_onset
    label: New symptoms after age {{alarm_onset_age}}
    rule: age > params.alarm_onset_age and new_onset == true
  - id: fhx_crc_or_ibd
    label: First-degree relative with colorectal cancer or inflammatory bowel disease
    rule: fhx_crc_or_ibd == true
  - id: rectal_bleeding
    label: Rectal bleeding
    rule: rectal_bleeding == true
  - id: nocturnal_symptoms
    label: Nocturnal symptoms
    rule: nocturnal_symptoms == true
  - id: weight_loss
    label: Unintended weight loss (> {{weight_loss_pct}}% over 6-12 months)
    rule: weight_loss_pct > params.weight_loss_pct

required_data: [hemoglobin, ttg_iga]

steps:
  - id: first_line
    phase: 1
    title: Explain the diagnosis and start first-line measures
    complete: first_line_measures_weeks >= 8
    instruction: Make a positive diagnosis, explain it, and start dietary measures (regular meals, soluble fibre, a trial of reduced fermentable carbohydrates) with symptom-directed treatment for the predominant bowel pattern. Reassess after 8 weeks.

referral:
  when: Refer if an alarm feature is identified or symptoms remain troublesome after first-line measures.
  requirements:
    - id: alarm_features
      label: Alarm features assessed, with any identified features listed
      rule: known(fhx_crc_or_ibd) and known(rectal_bleeding) and known(nocturnal_symptoms) and known(weight_loss_pct)
    - id: baseline_investigations
      label: CBC and celiac screen with results
      rule: known(hemoglobin) and known(ttg_iga)
---

# Irritable Bowel Syndrome Primary Care Pathway (abbreviated)

> Abbreviated demo protocol. It follows the structure of the published primary care GI pathways but
> has not been checked line by line against one.

## 1. Suspected IBS

Recurrent abdominal pain, on average at least one day a week over the last three months, related to
defecation or associated with a change in stool frequency or form.

## 2. Alarm features

Refer if any is present:

- New symptoms after age {{alarm_onset_age}}
- First-degree relative with colorectal cancer or inflammatory bowel disease
- Rectal bleeding
- Nocturnal symptoms
- Unintended weight loss (> {{weight_loss_pct}}% over 6-12 months)

## 3. Baseline investigations

CBC and celiac disease screen.

## 4. Management

Explain the diagnosis, start dietary measures, and treat the predominant bowel pattern. Reassess
after 8 weeks.
