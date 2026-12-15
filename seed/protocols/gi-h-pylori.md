---
id: gi-h-pylori
title: Helicobacter pylori Primary Care Pathway
specialty: Gastroenterology
version: 1.0.0
status: active
sponsor:
  name: Sam Okonkwo, MD
  role: Lead gastroenterologist and pathway sponsor
  organization: Harbor Digestive Health
  email: sam.okonkwo@harbordigestive.example
  phone: 555-0142
  reviewed: "2026-10-01"
summary: >-
  Who to test for H. pylori, how to test, which eradication regimen to use by line of
  therapy and penicillin allergy, and how to confirm eradication. Refer when an alarm
  feature is present or after three failed rounds of treatment.
source:
  name: Helicobacter pylori Primary Care Pathway, Alberta Health Services Digestive Health Strategic Clinical Network and Primary Care Networks (October 2021)
  url: https://www.albertahealthservices.ca/assets/about/scn/ahs-scn-dh-pathway-hpylori.pdf
  note: Adapted for demonstration. Not for clinical use.

parameters:
  alarm_age:
    value: 60
    label: Age above which new, persistent symptoms count as an alarm feature
    unit: years
  weight_loss_pct:
    value: 5
    label: Unintended weight loss over 6-12 months that counts as an alarm feature
    unit: "% of body weight"
  treatment_days:
    value: 14
    label: Length of each eradication regimen
    unit: days
  max_rounds_before_referral:
    value: 3
    label: Failed treatment rounds after which GI referral is an option
    unit: rounds

triggers:
  icd10: [B96.81, K29.7, K27]
  keywords: [h. pylori, h pylori, helicobacter, hpsat, urea breath test, stool antigen]

facts:
  age:
    label: Age
    type: number
    unit: years
    kind: demographic
  h_pylori_result:
    label: H. pylori test (stool antigen or urea breath test)
    type: enum
    values: [negative, positive]
    kind: lab
    max_age_days: 365
    order: lab.hpsat
    how: The patient must be off antibiotics for 4 weeks and off PPIs for at least 2 weeks before testing.
  penicillin_allergy:
    label: Allergy to penicillin or amoxicillin
    type: boolean
    kind: history
    how: Allergy list in the chart.
  pregnant_or_nursing:
    label: Pregnant or nursing
    type: boolean
    kind: history
  prior_hp_treatment_rounds:
    label: Completed rounds of H. pylori treatment so far
    type: number
    unit: rounds
    kind: treatment
    how: Use 0 if never treated.
  h_pylori_eradicated:
    label: H. pylori eradication confirmed by a repeat test after treatment
    type: boolean
    kind: treatment
    how: False if H. pylori has not been treated or no test of cure has been done.
  symptoms_resolved:
    label: Symptoms resolved after eradication
    type: boolean
    kind: history
  new_onset:
    label: Symptoms are new (no long-standing history of the same symptoms)
    type: boolean
    kind: history
  symptom_duration_months:
    label: Duration of symptoms
    type: number
    unit: months
    kind: history
  fhx_upper_gi_cancer:
    label: First-degree relative with esophageal or gastric cancer
    type: boolean
    kind: history
  hx_peptic_ulcer:
    label: Personal history of peptic ulcer disease
    type: boolean
    kind: history
  weight_loss_pct:
    label: Unintended weight loss over the last 6-12 months
    type: number
    unit: "% of body weight"
    kind: exam
    how: Compare measured weights. Use 0 if weight is stable or up.
  progressive_dysphagia:
    label: Progressive dysphagia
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

entry:
  label: A positive H. pylori test
  rule: h_pylori_result == 'positive'

red_flags:
  - id: fhx_upper_gi_cancer
    label: Family history (first-degree relative) of esophageal or gastric cancer
    rule: fhx_upper_gi_cancer == true
    referral_note: Test for H. pylori while the patient waits for consultation and start treatment if positive.
  - id: hx_peptic_ulcer
    label: Personal history of peptic ulcer disease
    rule: hx_peptic_ulcer == true
  - id: age_new_persistent
    label: Age > {{alarm_age}} with new and persistent symptoms (> 3 months)
    rule: age > params.alarm_age and new_onset == true and symptom_duration_months > 3
  - id: weight_loss
    label: Unintended weight loss (> {{weight_loss_pct}}% over 6-12 months)
    rule: weight_loss_pct > params.weight_loss_pct
  - id: progressive_dysphagia
    label: Progressive dysphagia
    rule: progressive_dysphagia == true
  - id: persistent_vomiting
    label: Persistent vomiting (not associated with cannabis use)
    rule: persistent_vomiting == true
  - id: gi_bleeding
    label: Black stool or blood in vomit
    rule: gi_bleeding == true
    referral_note: Do CBC, INR and BUN as part of the referral.

required_data: [h_pylori_result]

steps:
  - id: eradication_therapy
    phase: 1
    title: Eradication therapy for {{treatment_days}} days, then confirm eradication
    applies: prior_hp_treatment_rounds < params.max_rounds_before_referral
    complete: h_pylori_eradicated == true
    orders: [lab.hpsat_test_of_cure]
    instruction: >-
      Give the regimen below for {{treatment_days}} days, ideally in a blister pack to improve adherence.
      Standard triple therapy is no longer recommended. Retest with a stool antigen or breath test no
      sooner than 4 weeks after treatment ends, with the patient off all antibiotics for 4 weeks and
      off PPIs for at least 2 weeks. After a failed round, explore adherence and intolerance, then move
      to the next line; never repeat the same regimen.
    options:
      - when: pregnant_or_nursing == true
        label: Do not treat now
        detail: Pregnant and nursing women should not be treated for H. pylori. Defer treatment.
      - when: prior_hp_treatment_rounds == 0 and penicillin_allergy == false
        label: "First line: CLAMET quad (PAMC) or BMT quad (PBMT)"
        detail: "CLAMET quad: PPI standard dose BID + amoxicillin 1000 mg BID + metronidazole 500 mg BID + clarithromycin 500 mg BID. Or BMT quad: PPI standard dose BID + bismuth subsalicylate 524 mg QID + metronidazole 500 mg QID + tetracycline 500 mg QID."
        order: rx.hp_clamet_quad
      - when: prior_hp_treatment_rounds == 0 and penicillin_allergy == true
        label: "First line, penicillin allergy: bismuth quadruple regimen (PBMT)"
        detail: "PPI standard dose BID + bismuth subsalicylate 2 tabs (524 mg) QID + metronidazole 500 mg QID + tetracycline 500 mg QID. Do not use the amoxicillin-containing CLAMET regimen."
        order: rx.hp_bmt_quad
      - when: prior_hp_treatment_rounds == 1 and penicillin_allergy == false
        label: "Second line: the quadruple regimen not used first"
        detail: If CLAMET quad was used first, use BMT quad. If BMT quad was used first, use CLAMET quad or consider Levo-Amox.
      - when: prior_hp_treatment_rounds == 1 and penicillin_allergy == true
        label: "Second line, penicillin allergy: modified triple therapy (PCM)"
        detail: "Pantoprazole 40 mg BID + clarithromycin 500 mg BID + metronidazole 500 mg BID, or refer for allergy testing."
      - when: prior_hp_treatment_rounds == 2 and penicillin_allergy == false
        label: "Third line: Levo-Amox (PAL)"
        detail: "PPI standard dose BID + amoxicillin 1000 mg BID + levofloxacin 500 mg daily."
      - when: prior_hp_treatment_rounds == 2 and penicillin_allergy == true
        label: Third line, penicillin allergy
        detail: Seek specialist advice or refer for allergy testing before a third regimen.

redirects:
  - id: hp_negative
    label: H. pylori test is negative
    rule: h_pylori_result == 'negative'
    to: gi-dyspepsia
  - id: eradicated_symptoms_persist
    label: H. pylori eradicated but symptoms persist
    rule: h_pylori_eradicated == true and symptoms_resolved == false
    to: gi-dyspepsia

resolution:
  label: H. pylori eradicated and symptoms resolved
  rule: h_pylori_eradicated == true and symptoms_resolved == true
  instruction: Pathway care is complete. Re-infection after cure is under 2%.

referral:
  when: >-
    Refer for consultation/endoscopy if an alarm feature is identified, or after
    {{max_rounds_before_referral}} failed rounds of treatment. A fourth-line rifabutin regimen can be
    given in primary care if the clinician is comfortable doing so.
  advice_option: After an unsatisfactory response, consider a specialist advice service before referring.
  requirements:
    - id: alarm_features
      label: Alarm features assessed, with any identified features listed
      rule: known(fhx_upper_gi_cancer) and known(hx_peptic_ulcer) and known(weight_loss_pct) and known(progressive_dysphagia) and known(persistent_vomiting) and known(gi_bleeding)
    - id: testing
      label: H. pylori test results, including tests of cure
      rule: known(h_pylori_result)
    - id: treatment_history
      label: Each treatment regimen given, with dates and adherence
      rule: known(prior_hp_treatment_rounds)
    - id: allergy
      label: Penicillin allergy status
      rule: known(penicillin_allergy)
---

# Helicobacter pylori Primary Care Pathway

## 1. Who should be tested

- Patients with dyspepsia symptoms
- Patients with current or past gastric or duodenal ulcers or upper GI bleed
- Patients with a personal or first-degree relative history of gastric cancer
- First-generation immigrants from Asia, Africa, and Central and South America

Most studies suggest H. pylori plays no role in GERD; reflux symptoms often do not improve after eradication.

## 2. Alarm features

Dyspepsia symptoms or an H. pylori diagnosis plus any of the following: **refer for consultation/endoscopy.**

- Family history (first-degree relative) of esophageal or gastric cancer. Test for H. pylori while the
  patient waits, and treat a positive result.
- Personal history of peptic ulcer disease
- Age > {{alarm_age}} with new and persistent symptoms (> 3 months)
- Unintended weight loss (> {{weight_loss_pct}}% over 6-12 months)
- Progressive dysphagia
- Persistent vomiting (not associated with cannabis use)
- Black stool or blood in vomit. Do CBC, INR and BUN as part of the referral.
- Iron deficiency anemia

## 3. Diagnosis

Test with the stool antigen test (HpSAT) or urea breath test (UBT). False negatives follow recent
antibiotics or acid suppression, so before testing the patient must be:

- off antibiotics for at least 4 weeks
- off bismuth preparations for 2 weeks
- off PPIs for at least 2 weeks (antacids are allowed up to 24 hours before)

A negative result: follow the **Dyspepsia pathway**.

## 4. Treatment

Standard triple therapy (PAC, PMC, PAM) is no longer recommended because of resistance. Pregnant and
nursing women should not be treated. All regimens run {{treatment_days}} days unless stated.

**Not allergic to penicillin**

| Line | Regimen |
|---|---|
| First | **CLAMET quad (PAMC):** PPI BID, amoxicillin 1000 mg BID, metronidazole 500 mg BID, clarithromycin 500 mg BID. **Or BMT quad (PBMT):** PPI BID, bismuth subsalicylate 524 mg QID, metronidazole 500 mg QID, tetracycline 500 mg QID |
| Second | The quadruple regimen not used first (or consider Levo-Amox after BMT quad) |
| Third | **Levo-Amox (PAL):** PPI BID, amoxicillin 1000 mg BID, levofloxacin 500 mg daily |
| Fourth | **Rif-Amox (PAR), 10 days:** PPI BID, amoxicillin 1000 mg BID, rifabutin 150 mg BID, or refer to GI. Rifabutin has rarely caused serious myelotoxicity |

**Allergic to penicillin or amoxicillin**

| Line | Regimen |
|---|---|
| First | **Bismuth quadruple (PBMT):** PPI BID, bismuth subsalicylate 524 mg QID, metronidazole 500 mg QID, tetracycline 500 mg QID |
| Second | **Modified triple (PCM):** pantoprazole 40 mg BID, clarithromycin 500 mg BID, metronidazole 500 mg BID, or refer for allergy testing |

## 5. Confirm eradication

Retest no sooner than 4 weeks after treatment ends, off all antibiotics for 4 weeks and off PPIs for
2 weeks. If symptoms persist after cure, follow the **Dyspepsia pathway**.

## 6. Treatment failure

Explore intolerance and adherence. Do not retry the same line. GI referral is an option after
{{max_rounds_before_referral}} failed rounds.

## 7. When to refer

- Alarm features are identified
- After {{max_rounds_before_referral}} rounds of failed treatment

Include identified alarm features, important findings, and each treatment trialed.
