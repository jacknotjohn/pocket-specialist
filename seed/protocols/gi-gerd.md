---
id: gi-gerd
title: GERD Primary Care Pathway (abbreviated)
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
  Management of gastroesophageal reflux disease in primary care: screen for alarm
  features, lifestyle measures, then a once-daily and a twice-daily PPI trial. Refer
  when an alarm feature is present or symptoms persist on optimized PPI therapy.
source:
  name: Abbreviated demo protocol in the style of the Alberta primary care GI pathways
  note: Shortened for demonstration and not checked line by line against a published pathway. Not for clinical use.

parameters:
  weight_loss_pct:
    value: 5
    label: Unintended weight loss over 6-12 months that counts as an alarm feature
    unit: "% of body weight"
  ppi_trial_min_weeks:
    value: 4
    label: Minimum length of each PPI trial before judging response
    unit: weeks
  ppi_trial_max_weeks:
    value: 8
    label: Maximum length of each PPI trial
    unit: weeks

triggers:
  icd10: [K21, R12]
  keywords: [gerd, reflux, heartburn, regurgitation, acid reflux]

facts:
  predominant_symptom:
    label: Predominant symptom
    type: enum
    values: [epigastric_pain_or_bloating, heartburn_or_regurgitation, lower_abdominal_pain_with_bowel_change, other]
    kind: history
  weight_loss_pct:
    label: Unintended weight loss over the last 6-12 months
    type: number
    unit: "% of body weight"
    kind: exam
    how: Compare measured weights. Use 0 if weight is stable or up.
  progressive_dysphagia:
    label: Progressive dysphagia or painful swallowing
    type: boolean
    kind: history
  persistent_vomiting:
    label: Persistent vomiting (not associated with cannabis use)
    type: boolean
    kind: history
  gi_bleeding:
    label: Black stool or blood in vomit
    type: boolean
    kind: history
  lifestyle_advice_given:
    label: Lifestyle measures discussed and documented
    type: boolean
    kind: treatment
  ppi_daily_weeks:
    label: Weeks of continuous once-daily PPI so far
    type: number
    unit: weeks
    kind: treatment
    how: Include over-the-counter PPI use. Use 0 if none.
  ppi_daily_response:
    label: Response to the once-daily PPI trial
    type: enum
    values: [resolved, inadequate, not_assessed]
    kind: treatment
  ppi_bid_weeks:
    label: Weeks of continuous twice-daily PPI so far
    type: number
    unit: weeks
    kind: treatment
  ppi_bid_response:
    label: Response to the twice-daily PPI trial
    type: enum
    values: [resolved, inadequate, not_assessed]
    kind: treatment

entry:
  label: Predominant heartburn with or without regurgitation
  rule: predominant_symptom == 'heartburn_or_regurgitation'

redirects:
  - id: is_dyspepsia
    label: Predominant symptom is epigastric pain or bloating
    rule: predominant_symptom == 'epigastric_pain_or_bloating'
    to: gi-dyspepsia

red_flags:
  - id: progressive_dysphagia
    label: Progressive dysphagia or painful swallowing
    rule: progressive_dysphagia == true
  - id: weight_loss
    label: Unintended weight loss (> {{weight_loss_pct}}% over 6-12 months)
    rule: weight_loss_pct > params.weight_loss_pct
  - id: persistent_vomiting
    label: Persistent vomiting (not associated with cannabis use)
    rule: persistent_vomiting == true
  - id: gi_bleeding
    label: Black stool or blood in vomit
    rule: gi_bleeding == true

steps:
  - id: lifestyle
    phase: 1
    title: Lifestyle measures
    complete: lifestyle_advice_given == true
    instruction: Weight loss if overweight, smoking cessation, avoiding late meals and trigger foods, and raising the head of the bed for night-time symptoms.
  - id: ppi_daily
    phase: 2
    title: PPI trial, once daily for {{ppi_trial_min_weeks}}-{{ppi_trial_max_weeks}} weeks
    complete: ppi_daily_weeks >= params.ppi_trial_min_weeks and ppi_daily_response in ['resolved', 'inadequate']
    orders: [rx.ppi_daily]
    instruction: Standard-dose PPI once daily, 30 minutes before breakfast, then reassess.
  - id: ppi_bid
    phase: 3
    title: Optimize PPI, twice daily for {{ppi_trial_min_weeks}}-{{ppi_trial_max_weeks}} weeks
    applies: ppi_daily_response == 'inadequate'
    complete: ppi_bid_weeks >= params.ppi_trial_min_weeks and ppi_bid_response in ['resolved', 'inadequate']
    orders: [rx.ppi_bid]
    instruction: Step up to twice-daily dosing, then reassess.

resolution:
  label: Symptoms controlled on PPI
  rule: ppi_daily_response == 'resolved' or ppi_bid_response == 'resolved'
  instruction: Titrate to the lowest effective dose and try to taper or stop once a year.

referral:
  when: Refer if an alarm feature is identified or symptoms persist despite optimized twice-daily PPI therapy.
  requirements:
    - id: alarm_features
      label: Alarm features assessed, with any identified features listed
      rule: known(progressive_dysphagia) and known(weight_loss_pct) and known(persistent_vomiting) and known(gi_bleeding)
    - id: treatments_trialed
      label: PPI trials with dose, duration and response
      rule: known(ppi_daily_weeks)
---

# GERD Primary Care Pathway (abbreviated)

> Abbreviated demo protocol. It follows the structure of the published primary care GI pathways but
> has not been checked line by line against one.

## 1. Suspected GERD

Predominant heartburn with or without regurgitation. If epigastric pain or bloating predominates,
follow the **Dyspepsia pathway**.

## 2. Alarm features

Refer for consultation/endoscopy if any is present:

- Progressive dysphagia or painful swallowing
- Unintended weight loss (> {{weight_loss_pct}}% over 6-12 months)
- Persistent vomiting
- Black stool or blood in vomit

## 3. Management

1. Lifestyle measures.
2. PPI once daily for {{ppi_trial_min_weeks}}-{{ppi_trial_max_weeks}} weeks.
3. If the response is inadequate, PPI twice daily for {{ppi_trial_min_weeks}}-{{ppi_trial_max_weeks}} weeks.
4. Once controlled, titrate to the lowest effective dose.

## 4. When to refer

An alarm feature, or persistent symptoms on optimized PPI therapy.
