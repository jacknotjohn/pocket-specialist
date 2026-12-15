---
id: gi-dyspepsia
title: Dyspepsia Primary Care Pathway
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
  Work-up and stepwise management of dyspepsia in primary care: screen for alarm
  features, review medications and lifestyle, complete baseline investigations,
  test and treat for H. pylori, then a PPI trial. Refer when an alarm feature is
  present or the response to the pathway is unsatisfactory.
source:
  name: Dyspepsia Primary Care Pathway, Alberta Health Services Digestive Health Strategic Clinical Network and Primary Care Networks (July 2023 revision)
  url: https://www.albertahealthservices.ca/assets/info/aph/if-aph-scn-dh-pathway-dyspepsia.pdf
  note: Adapted for demonstration. Lab values use US conventional units and the anemia thresholds are demo settings. Not for clinical use.

parameters:
  alarm_age:
    value: 60
    label: Age above which new, persistent symptoms count as an alarm feature
    unit: years
  persistent_months:
    value: 3
    label: Symptom duration that counts as persistent
    unit: months
  weight_loss_pct:
    value: 5
    label: Unintended weight loss over 6-12 months that counts as an alarm feature
    unit: "% of body weight"
  ferritin_low:
    value: 30
    label: Ferritin below this value is treated as iron deficiency
    unit: ng/mL
  hgb_low_f:
    value: 12.0
    label: Hemoglobin below this value is anemia (female)
    unit: g/dL
  hgb_low_m:
    value: 13.5
    label: Hemoglobin below this value is anemia (male)
    unit: g/dL
  ppi_trial_min_weeks:
    value: 4
    label: Minimum length of each PPI trial before judging response
    unit: weeks
  ppi_trial_max_weeks:
    value: 8
    label: Maximum length of each PPI trial
    unit: weeks

triggers:
  icd10: [K30, R10.13, R14.0]
  keywords: [dyspepsia, epigastric, indigestion, bloating, upper abdominal, early satiety, postprandial fullness]

facts:
  age:
    label: Age
    type: number
    unit: years
    kind: demographic
  sex:
    label: Sex
    type: enum
    values: [F, M]
    kind: demographic
  predominant_symptom:
    label: Predominant symptom
    type: enum
    values: [epigastric_pain_or_bloating, heartburn_or_regurgitation, lower_abdominal_pain_with_bowel_change, other]
    kind: history
    how: From the history. Epigastric discomfort/pain or upper abdominal distension/bloating is dyspepsia; predominant heartburn or regurgitation is GERD.
  symptom_duration_months:
    label: Duration of symptoms
    type: number
    unit: months
    kind: history
  new_onset:
    label: Symptoms are new (no long-standing history of the same symptoms)
    type: boolean
    kind: history
  fhx_upper_gi_cancer:
    label: First-degree relative with esophageal or gastric cancer
    type: boolean
    kind: history
    how: Family history in the chart, or ask the patient.
  hx_peptic_ulcer:
    label: Personal history of peptic ulcer disease
    type: boolean
    kind: history
  weight_loss_pct:
    label: Unintended weight loss over the last 6-12 months
    type: number
    unit: "% of body weight"
    kind: exam
    how: Compare a measured weight from this visit with one from 6-12 months ago. Use 0 if weight is stable or up. A patient's impression without a measured weight is not enough.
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
  hemoglobin:
    label: Hemoglobin
    type: number
    unit: g/dL
    kind: lab
    loinc: 718-7
    max_age_days: 180
    order: lab.cbc
  ferritin:
    label: Ferritin
    type: number
    unit: ng/mL
    kind: lab
    loinc: 2276-4
    max_age_days: 180
    order: lab.ferritin
  ttg_iga:
    label: Celiac disease screen (tTG-IgA)
    type: enum
    values: [negative, positive]
    kind: lab
    loinc: 31017-7
    max_age_days: 1825
    order: lab.ttg_iga
  h_pylori_result:
    label: H. pylori test (stool antigen or urea breath test)
    type: enum
    values: [negative, positive]
    kind: lab
    max_age_days: 365
    order: lab.hpsat
    how: Stool antigen test (HpSAT) or urea breath test. The patient must be off antibiotics for 4 weeks and off PPIs for at least 2 weeks before testing, or the result may be falsely negative.
  h_pylori_eradicated:
    label: H. pylori eradication confirmed by a repeat test after treatment
    type: boolean
    kind: treatment
    how: False if H. pylori has not been treated or no test of cure has been done.
  nsaid_use:
    label: Current regular use of ASA, NSAIDs or COX-2 inhibitors
    type: boolean
    kind: medication
    how: Medication list including over-the-counter products.
  med_lifestyle_review_done:
    label: Medication and lifestyle review completed and documented
    type: boolean
    kind: treatment
    how: False unless a review of culprit medications and lifestyle triggers is documented.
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
    how: Use 0 if none.
  ppi_bid_response:
    label: Response to the twice-daily PPI trial
    type: enum
    values: [resolved, inadequate, not_assessed]
    kind: treatment

entry:
  label: Predominant epigastric discomfort/pain or upper abdominal distension/bloating for more than 1 month
  rule: symptom_duration_months >= 1 and predominant_symptom != 'other'

redirects:
  - id: is_gerd
    label: Predominant symptom is heartburn or regurgitation
    rule: predominant_symptom == 'heartburn_or_regurgitation'
    to: gi-gerd
  - id: is_ibs
    label: Predominant symptom is lower abdominal pain related to bowel habit
    rule: predominant_symptom == 'lower_abdominal_pain_with_bowel_change'
    to: gi-ibs

red_flags:
  - id: fhx_upper_gi_cancer
    label: Family history (first-degree relative) of esophageal or gastric cancer
    rule: fhx_upper_gi_cancer == true
    referral_note: It is appropriate to test for H. pylori while the patient waits for consultation, and to treat a positive result.
  - id: hx_peptic_ulcer
    label: Personal history of peptic ulcer disease
    rule: hx_peptic_ulcer == true
  - id: age_new_persistent
    label: Age > {{alarm_age}} with new and persistent symptoms (> {{persistent_months}} months)
    rule: age > params.alarm_age and new_onset == true and symptom_duration_months > params.persistent_months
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
    referral_note: Do CBC, INR and BUN as part of the referral. If the patient is actively bleeding, call GI on call or send to the emergency department.
  - id: iron_deficiency_anemia
    label: Iron deficiency anemia
    rule: ferritin < params.ferritin_low and ((sex == 'F' and hemoglobin < params.hgb_low_f) or (sex == 'M' and hemoglobin < params.hgb_low_m))

required_data: [hemoglobin, ferritin, ttg_iga, h_pylori_result]

steps:
  - id: med_lifestyle_review
    phase: 1
    title: Medication and lifestyle review
    complete: med_lifestyle_review_done == true and nsaid_use == false
    instruction: >-
      Review prescription, over-the-counter and supplement use. Common culprits are ASA/NSAIDs/COX-2
      inhibitors, corticosteroids, bisphosphonates, antibiotics, dabigatran, metformin, and iron or
      magnesium supplements. Stop or substitute a culprit where possible. Address dietary triggers,
      alcohol, weight, stress, caffeine and smoking.
  - id: hp_treat
    phase: 1
    title: Treat H. pylori and confirm eradication
    applies: h_pylori_result == 'positive'
    complete: h_pylori_eradicated == true
    see_protocol: gi-h-pylori
    instruction: >-
      H. pylori is positive. Treat using the H. pylori pathway (evaluate protocol gi-h-pylori for the
      regimen), then confirm eradication with a stool antigen or breath test at least 4 weeks after
      treatment ends, off PPIs for at least 2 weeks. If symptoms persist after eradication, continue
      to the PPI trial.
  - id: ppi_daily
    phase: 2
    title: PPI trial, once daily for {{ppi_trial_min_weeks}}-{{ppi_trial_max_weeks}} weeks
    complete: ppi_daily_weeks >= params.ppi_trial_min_weeks and ppi_daily_response in ['resolved', 'inadequate']
    orders: [rx.ppi_daily]
    instruction: >-
      Start a standard-dose PPI once daily, 30 minutes before breakfast on an empty stomach, for
      {{ppi_trial_min_weeks}}-{{ppi_trial_max_weeks}} weeks, then reassess. There are no major
      differences in efficacy between PPIs.
  - id: ppi_bid
    phase: 3
    title: Optimize PPI, twice daily for {{ppi_trial_min_weeks}}-{{ppi_trial_max_weeks}} weeks
    applies: ppi_daily_response == 'inadequate'
    complete: ppi_bid_weeks >= params.ppi_trial_min_weeks and ppi_bid_response in ['resolved', 'inadequate']
    orders: [rx.ppi_bid]
    instruction: >-
      Response to once-daily PPI was inadequate. Step up to twice-daily dosing for another
      {{ppi_trial_min_weeks}}-{{ppi_trial_max_weeks}} weeks, then reassess.

resolution:
  label: Symptoms resolved on the pathway
  rule: ppi_daily_response == 'resolved' or ppi_bid_response == 'resolved'
  instruction: Titrate the PPI down to the lowest effective dose and attempt to taper or stop once a year. Pathway care is complete.

referral:
  when: >-
    Refer for consultation/endoscopy if an alarm feature is identified, or if the response to
    management and pharmacological therapy is unsatisfactory. Consider an advice service before referring.
  advice_option: A low-dose tricyclic antidepressant or (if age < 60 with a normal QT interval) a domperidone trial is optional and can run while awaiting consultation. Neither is required before referral.
  requirements:
    - id: alarm_features
      label: Alarm features assessed, with any identified features listed
      rule: known(fhx_upper_gi_cancer) and known(hx_peptic_ulcer) and known(weight_loss_pct) and known(progressive_dysphagia) and known(persistent_vomiting) and known(gi_bleeding)
    - id: baseline_investigations
      label: Baseline investigations (CBC, ferritin, celiac screen) with results
      rule: known(hemoglobin) and known(ferritin) and known(ttg_iga)
    - id: h_pylori_status
      label: H. pylori test result and any treatment given
      rule: known(h_pylori_result)
    - id: treatments_trialed
      label: Management strategies trialed (medication review, PPI trials and response)
      rule: known(nsaid_use) and known(ppi_daily_weeks)
---

# Dyspepsia Primary Care Pathway

This pathway supports primary care clinicians in caring for adults with dyspepsia within the
medical home. Most patients with dyspepsia have no organic disease and a normal battery of
investigations, including endoscopy.

## 1. Suspected dyspepsia

Predominant symptoms for more than 1 month:

- Epigastric discomfort or pain
- Upper abdominal distension or bloating

It may be accompanied by early satiety, belching, nausea or loss of appetite.

## 2. Is it GERD?

If the predominant symptom is heartburn with or without regurgitation, follow the **GERD pathway**.
Dyspepsia also overlaps with irritable bowel syndrome, where pain relates to defecation. Biliary pain
(post-prandial right upper quadrant pain that builds and then dissipates) should also be considered.

## 3. Alarm features

If any of the following is identified, **refer for consultation/endoscopy** and list every identified
feature in the referral:

- Family history (first-degree relative) of esophageal or gastric cancer
- Personal history of peptic ulcer disease
- Age > {{alarm_age}} with new and persistent symptoms (> {{persistent_months}} months)
- Unintended weight loss (> {{weight_loss_pct}}% over 6-12 months)
- Progressive dysphagia
- Persistent vomiting (not associated with cannabis use)
- Black stool or blood in vomit
- Iron deficiency anemia

FIT testing is not required or suggested; it is validated only for screening asymptomatic people.

Alarm features poorly predict clinically significant pathology. Weigh them with the whole
presentation, and give stronger consideration to symptoms lasting more than 3 months that have
failed a PPI trial. Guidelines vary on the age threshold: Choosing Wisely Canada uses 65.

## 4. Medication and lifestyle review

- **Medications.** Common culprits include ASA/NSAIDs/COX-2 inhibitors, corticosteroids,
  bisphosphonates, antibiotics, dabigatran, metformin, and iron or magnesium supplements. Any new
  prescription, over-the-counter or herbal product may be implicated.
- **Lifestyle.** Dietary triggers, alcohol, weight management, stress, caffeine and smoking. Heavy
  cannabis use can cause persistent vomiting.

If symptoms improve, no further action is required.

## 5. Baseline investigations

- CBC, ferritin and celiac disease screen. Add INR and BUN if bleeding is a concern.
- Abdominal ultrasound, ALT, ALP, bilirubin and lipase if hepatobiliary or pancreatic disease is suspected.
- An upper GI series is not recommended.

## 6. Test and treat for H. pylori

Test with the H. pylori stool antigen test (HpSAT) or urea breath test (UBT). Before testing the
patient must be **off antibiotics for 4 weeks and off PPIs for at least 2 weeks**. If positive, follow
the **H. pylori pathway**.

## 7. Pharmacological therapy

For ongoing symptoms with no obvious findings:

1. **PPI once daily for {{ppi_trial_min_weeks}}-{{ppi_trial_max_weeks}} weeks**, 30 minutes before breakfast.
   Common agents: rabeprazole 10 mg, omeprazole 20 mg, pantoprazole 40 mg, lansoprazole 30 mg,
   dexlansoprazole 30 mg, esomeprazole 40 mg.
2. **Inadequate response: PPI twice daily for {{ppi_trial_min_weeks}}-{{ppi_trial_max_weeks}} weeks.**
3. **Symptoms resolve:** titrate down to the lowest effective dose and try to taper or stop once a year.

Optional, or while awaiting specialist consultation (weak evidence, not required before referral):

- Low-dose tricyclic antidepressant, e.g. nortriptyline or amitriptyline 10-25 mg at bedtime.
- Domperidone 5 mg three times daily, up to 10 mg three times daily, only if age < 60, QT interval
  normal and no family history of sudden cardiac death.

## 8. When to refer

- An alarm feature is identified.
- Unsatisfactory response to management and pharmacological therapy.

Provide as much information as possible on the referral: identified alarm features, important
findings, and the treatment and management strategies trialed.

## Still concerned about your patient?

The primary care clinician knows the patient best. If a "gut feeling" persists despite normal
investigations, refer and document the concern in detail, or use a specialist advice service.
