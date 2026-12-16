import { createContext, useContext, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeft, ChevronLeft, ChevronRight, KeyRound, Loader2, Plus, Printer, ShieldCheck, Trash2, UserPlus,
} from 'lucide-react';
import api, { getErrorMessage } from '../api.js';
import Alert from '../components/Alert.jsx';

// Reference lists for Jamaican parishes, photo ID types, clinical conditions, and pain descriptors.
const ID_TYPES = [
  ['national_id', 'National ID'],
  ['drivers_licence', "Driver's licence"],
  ['passport', 'Passport'],
  ['other', 'Other government ID'],
];

const PARISHES = [
  'Kingston', 'St. Andrew', 'St. Thomas', 'Portland', 'St. Mary', 'St. Ann', 'Trelawny',
  'St. James', 'Hanover', 'Westmoreland', 'St. Elizabeth', 'Manchester', 'Clarendon', 'St. Catherine',
];

const MEDICAL_CONDITIONS = [
  ['anemia', 'Anemia'], ['arthritis', 'Arthritis conditions'], ['asthma', 'Asthma'], ['atrial_fibrillation', 'Atrial fibrillation'],
  ['bleeding_problems', 'Bleeding problems'], ['bph', 'Benign prostatic hyperplasia'], ['coronary_artery_disease', 'Coronary artery disease'],
  ['cancer', 'Cancer'], ['cardiac_arrest', 'Cardiac arrest'], ['celiac_disease', 'Celiac disease'], ['chest_pain', 'Chest pain'],
  ['congestive_heart_failure', 'Congestive heart failure'], ['chronic_fatigue_syndrome', 'Chronic fatigue syndrome'], ['depression', 'Depression'],
  ['diabetes', 'Diabetes'], ['drug_alcohol_abuse', 'Drug/alcohol abuse'], ['erectile_dysfunction', 'Erectile dysfunction'],
  ['fibromyalgia', 'Fibromyalgia'], ['gerd', 'GERD (acid reflux)'], ['heart_disease', 'Heart disease'], ['hyperinsulinemia', 'Hyperinsulinemia'],
  ['hyperlipidemia', 'Hyperlipidemia'], ['hypertension', 'Hypertension'], ['male_hypogonadism', 'Male hypogonadism'], ['hypothyroidism', 'Hypothyroidism'],
  ['infection_problems', 'Infection problems'], ['insomnia', 'Insomnia'], ['ibs', 'Irritable bowel syndrome'], ['kidney_problems', 'Kidney problems'],
  ['menopause', 'Menopause'], ['migraines', 'Migraines/headaches'], ['neuropathy', 'Neuropathy'], ['onychomycosis', 'Onychomycosis (nail fungus)'],
  ['organ_injury', 'Organ injury'], ['osteoporosis', 'Osteoporosis'], ['pulmonary_embolism', 'Pulmonary embolism'], ['seizure_disorders', 'Seizure disorders'],
  ['shortness_of_breath', 'Shortness of breath'], ['sinus_conditions', 'Sinus conditions'], ['stroke', 'Stroke'], ['syndrome_x', 'Syndrome X'],
  ['tremors', 'Tremors'], ['wheat_allergy', 'Wheat allergy'],
];

const PAIN_DESCRIPTORS = [
  ['aching', 'Aching'], ['numbness', 'Numbness'], ['spasming', 'Spasming'], ['throbbing', 'Throbbing'], ['cramping', 'Cramping'],
  ['shock_like', 'Shock-like'], ['squeezing', 'Squeezing'], ['tingling', 'Tingling'], ['dull', 'Dull'], ['shooting', 'Shooting'],
  ['stabbing', 'Stabbing/sharp'], ['tiring', 'Tiring/exhausting'], ['burning', 'Hot/burning'],
];

const BLOOD_TYPES = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const INSURANCE_TYPES = [
  ['nhf', 'NHF card'], ['private', 'Private insurer'], ['government', 'Government programme'], ['none', 'No insurance'], ['other', 'Other'],
];
const POLICYHOLDERS = [
  ['self', 'Myself'], ['spouse', 'Spouse'], ['child', 'Child'], ['parent', 'Parent'], ['other', 'Other'],
];

// Wizard step definitions controlling the progress bar and which sections appear on each page.
const STEPS = [
  { key: 'details', title: 'Patient details', sections: ['patient', 'emergency'] },
  { key: 'insurance', title: 'Insurance & doctors', sections: ['insurance', 'physicians'] },
  { key: 'meds', title: 'Allergies & medication', sections: ['allergies', 'medications'] },
  { key: 'history', title: 'Medical history', sections: ['conditions', 'family', 'surgical'] },
  { key: 'concerns', title: 'Health concerns', sections: ['concerns', 'social', 'reproductive'] },
  { key: 'consent', title: 'Pharmacy, consent & registration', sections: ['pharmacy'] },
];

// Legal and clinical consent statements agreed to before registration.
const CONSENT_TEXT = [
  'I confirm the information on this form is accurate and complete to the best of my knowledge.',
  'I understand my information is confidential and will be used only for my care, for identifying me, and for processing insurance claims, in line with applicable Jamaican data-protection law and the institution\'s privacy notice.',
  'I agree that the institution and the doctors, nurses and other staff involved in my care may use this information for my treatment, and may share it with my referring or primary care physician and any doctor I am referred to.',
  'I agree to receive appointment reminders, test results and other care-related messages by phone, email or other channels.',
];

// Factory function creating an empty insurance policy object.
const blankPolicy = () => ({
  company: '', group_number: '', member_id: '', type: '', type_other: '',
  policyholder: '', policyholder_other: '', policyholder_name: '', policyholder_dob: '',
});

// Factory function creating the complete, controlled initial state for the intake form.
const blankIntake = (prefill = {}) => ({
  patient: {
    first_name: prefill.first_name || '',
    last_name: prefill.last_name || '',
    date_of_birth: prefill.dob || '',
    gender: '',
    address_street: prefill.address || '',
    city_town: '',
    parish: '',
    home_phone: '',
    mobile_phone: prefill.phone || '',
    email: prefill.email || '',
    ethnicity: '',
    weight_kg: '',
    height_cm: '',
    blood_type: '',
    primary_language: 'english',
    language_other: '',
    marital_status: '',
    spouse_name: '',
    spouse_phone: '',
  },
  emergency_contact: { name: '', relationship: '', email: '', home_phone: '', mobile_phone: '' },
  insurance: { primary: blankPolicy(), secondary: blankPolicy() },
  physicians: { primary_care: { name: '', phone: '' }, others: [] },
  allergies: [],
  medications: [],
  family_history: [],
  surgical_history: [],
  medical_history: {
    conditions: Object.fromEntries(MEDICAL_CONDITIONS.map(([k]) => [k, ''])),
    other: '',
  },
  health_concerns: {
    primary: prefill.reason || '',
    onset: '',
    pain: '',
    pain_location: '',
    pain_change: '',
    pain_onset: '',
    pain_frequency: '',
    pain_worst: '',
    symptoms: '',
    pain_descriptors: [],
    other: '',
  },
  social_history: {
    alcohol: '', drinks_per_week: '', smoke: '', smoke_what: [], smoke_other: '', cigarettes_per_day: '',
    other_drugs: '', drugs_what: '', drugs_frequency: '', caffeine: '', cups_per_day: '',
    sexually_active: '', sti_check: '', exercise: '', special_diet: '', diet: '',
  },
  reproductive: { planning_pregnancy: '', pregnant: '', contraception: '', last_menstrual_period: '' },
  pharmacy: { name: '', phone: '', address: '', parish: '' },
});

// Safely reads nested object properties using dot-notation paths (e.g., "patient.first_name").
const getIn = (obj, path) => path.split('.').reduce((o, k) => (o == null ? o : o[k]), obj);

// Immutably updates nested object properties using dot-notation paths.
const setIn = (obj, path, value) => {
  const [head, ...rest] = path.split('.');
  return { ...obj, [head]: rest.length ? setIn(obj[head] ?? {}, rest.join('.'), value) : value };
};

// Context allowing reusable form controls to read and update form data without losing input focus on re-render.
const FormCtx = createContext(null);

// Standard labeled text/date/tel/email input bound to a dot-notation path.
const TextField = ({ label, path, type = 'text', placeholder, max, required, span2, inputMode }) => {
  const { data, set, today } = useContext(FormCtx);
  return (
    <div className={span2 ? 'sm:col-span-2' : ''}>
      <label htmlFor={`i_${path}`} className="label">{label}</label>
      <input
        id={`i_${path}`}
        type={type}
        className="input"
        placeholder={placeholder}
        maxLength={max}
        required={required}
        inputMode={inputMode}
        max={type === 'date' ? today : undefined}
        value={getIn(data, path) ?? ''}
        onChange={(e) => set(path, e.target.value)}
      />
    </div>
  );
};

// Single-select pill button group; clicking an active pill clears the selection.
const ChoicePills = ({ label, path, options, span2 }) => {
  const { data, set } = useContext(FormCtx);
  const value = getIn(data, path);
  return (
    <div className={span2 ? 'sm:col-span-2' : ''}>
      <p className="label">{label}</p>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={label}>
        {options.map(([v, l]) => (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={value === v}
            onClick={() => set(path, value === v ? '' : v)}
            className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
              value === v ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            {l}
          </button>
        ))}
      </div>
    </div>
  );
};

// Shorthand Yes/No pill selector.
const YesNoPills = ({ label, path, span2 }) => (
  <ChoicePills label={label} path={path} options={[['yes', 'Yes'], ['no', 'No']]} span2={span2} />
);

// Standard dropdown select input bound to a dot-notation path.
const SelectField = ({ label, path, options, span2 }) => {
  const { data, set } = useContext(FormCtx);
  return (
    <div className={span2 ? 'sm:col-span-2' : ''}>
      <label htmlFor={`i_${path}`} className="label">{label}</label>
      <select id={`i_${path}`} className="input" value={getIn(data, path) ?? ''} onChange={(e) => set(path, e.target.value)}>
        <option value="">Choose...</option>
        {options.map((o) => (Array.isArray(o) ? <option key={o[0]} value={o[0]}>{o[1]}</option> : <option key={o} value={o}>{o}</option>))}
      </select>
    </div>
  );
};

// Multi-select pill toggle group for array fields (e.g., pain descriptors or smoked substances).
const MultiPills = ({ label, path, options }) => {
  const { data, set } = useContext(FormCtx);
  const chosen = getIn(data, path) || [];
  const toggle = (v) => set(path, chosen.includes(v) ? chosen.filter((x) => x !== v) : [...chosen, v]);
  return (
    <div className="sm:col-span-2">
      <p className="label">{label}</p>
      <div className="flex flex-wrap gap-2">
        {options.map(([v, l]) => (
          <button
            key={v}
            type="button"
            aria-pressed={chosen.includes(v)}
            onClick={() => toggle(v)}
            className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
              chosen.includes(v) ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            {l}
          </button>
        ))}
      </div>
    </div>
  );
};

// Section wrapper providing consistent title, hint text, and vertical spacing.
const SectionBox = ({ title, hint, children }) => (
  <section className="space-y-4">
    <div>
      <h2 className="text-base font-semibold text-slate-900">{title}</h2>
      {hint && <p className="text-sm text-slate-500">{hint}</p>}
    </div>
    {children}
  </section>
);

// Two-column responsive field grid.
const FieldGrid = ({ children }) => <div className="grid gap-4 sm:grid-cols-2">{children}</div>;

// Individual input cell used inside repeatable list rows.
const RowCell = ({ label, value, onChange, placeholder, max, type = 'text' }) => (
  <div>
    <label className="label">{label}</label>
    <input className="input" type={type} value={value ?? ''} placeholder={placeholder} maxLength={max} onChange={(e) => onChange(e.target.value)} />
  </div>
);

// Dynamic repeatable list builder for allergies, medications, doctors, family history, and surgeries.
const RepeatableRows = ({ path, blank, addLabel, render }) => {
  const { data, set } = useContext(FormCtx);
  const rows = getIn(data, path) || [];
  const update = (i, field, value) => set(path, rows.map((r, idx) => (idx === i ? { ...r, [field]: value } : r)));
  return (
    <div className="space-y-3">
      {rows.map((r, i) => (
        <div key={i} className="flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
          <div className="grid flex-1 gap-3 sm:grid-cols-2">{render(r, (field, value) => update(i, field, value), i)}</div>
          <button type="button" aria-label="Remove row" onClick={() => set(path, rows.filter((_, idx) => idx !== i))} className="btn-danger !px-2.5 !py-2">
            <Trash2 size={14} />
          </button>
        </div>
      ))}
      <button type="button" className="btn-secondary !py-2" onClick={() => set(path, [...rows, blank])}>
        <Plus size={14} /> {addLabel}
      </button>
    </div>
  );
};

// Renders the detailed clinical and demographic intake sections active for the current wizard step.
function IntakeSections({ data, onChange, sections }) {
  const set = (path, value) => onChange(setIn(data, path, value));
  const show = (key) => sections.includes(key);
  const today = new Date().toISOString().split('T')[0];
  const ctx = { data, set, today };

  // Renders primary or secondary insurance policy inputs.
  const renderPolicyFields = (base, title) => (
    <SectionBox title={title}>
      <FieldGrid>
        <TextField label="Insurance company" path={`${base}.company`} />
        <SelectField label="Type" path={`${base}.type`} options={INSURANCE_TYPES} />
        {getIn(data, `${base}.type`) === 'other' && <TextField label="Other type" path={`${base}.type_other`} />}
        <TextField label="Group / policy number" path={`${base}.group_number`} />
        <TextField label="Member ID" path={`${base}.member_id`} />
        <SelectField label="Policyholder" path={`${base}.policyholder`} options={POLICYHOLDERS} />
        {getIn(data, `${base}.policyholder`) && getIn(data, `${base}.policyholder`) !== 'self' && (
          <>
            <TextField label="Policyholder name" path={`${base}.policyholder_name`} />
            <TextField label="Policyholder date of birth" path={`${base}.policyholder_dob`} type="date" />
          </>
        )}
      </FieldGrid>
    </SectionBox>
  );

  const showReproductive = data.patient.gender !== 'male';

  return (
    <FormCtx.Provider value={ctx}>
      <div className="space-y-8">
        {/* Patient Demographics */}
        {show('patient') && (
          <SectionBox title="Patient details">
            <FieldGrid>
              <TextField label="First name" path="patient.first_name" required max={80} />
              <TextField label="Last name" path="patient.last_name" required max={80} />
              <TextField label="Date of birth" path="patient.date_of_birth" type="date" required />
              <ChoicePills label="Gender" path="patient.gender" options={[['male', 'Male'], ['female', 'Female']]} />
              <TextField label="Street address" path="patient.address_street" span2 />
              <TextField label="Community / town" path="patient.city_town" />
              <SelectField label="Parish" path="patient.parish" options={PARISHES} />
              <TextField label="Home phone" path="patient.home_phone" type="tel" />
              <TextField label="Mobile phone" path="patient.mobile_phone" type="tel" placeholder="876-000-0000" />
              <TextField label="Email" path="patient.email" type="email" span2 />
              <SelectField label="Blood type (if known)" path="patient.blood_type" options={[...BLOOD_TYPES, ['unknown', "I don't know"]]} />
              <TextField label="Ethnicity (optional)" path="patient.ethnicity" />
              <TextField label="Weight (kg)" path="patient.weight_kg" inputMode="decimal" />
              <TextField label="Height (cm)" path="patient.height_cm" inputMode="decimal" />
              <ChoicePills label="Primary language" path="patient.primary_language" options={[['english', 'English'], ['patois', 'Patois'], ['spanish', 'Spanish'], ['other', 'Other']]} />
              {data.patient.primary_language === 'other' && <TextField label="Which language?" path="patient.language_other" />}
              <ChoicePills label="Marital status" path="patient.marital_status" options={[['single', 'Single'], ['married', 'Married'], ['divorced', 'Divorced'], ['separated', 'Separated'], ['widowed', 'Widowed']]} span2 />
              {data.patient.marital_status === 'married' && (
                <>
                  <TextField label="Spouse name" path="patient.spouse_name" />
                  <TextField label="Spouse phone" path="patient.spouse_phone" type="tel" />
                </>
              )}
            </FieldGrid>
          </SectionBox>
        )}

        {/* Emergency Contact */}
        {show('emergency') && (
          <SectionBox title="Emergency contact">
            <FieldGrid>
              <TextField label="Name" path="emergency_contact.name" />
              <TextField label="Relationship" path="emergency_contact.relationship" />
              <TextField label="Home phone" path="emergency_contact.home_phone" type="tel" />
              <TextField label="Mobile phone" path="emergency_contact.mobile_phone" type="tel" />
              <TextField label="Email" path="emergency_contact.email" type="email" span2 />
            </FieldGrid>
          </SectionBox>
        )}

        {/* Primary & Secondary Insurance */}
        {show('insurance') && (
          <>
            {renderPolicyFields('insurance.primary', 'Primary insurance')}
            {renderPolicyFields('insurance.secondary', 'Secondary insurance (if any)')}
          </>
        )}

        {/* Treating Physicians */}
        {show('physicians') && (
          <SectionBox title="Treating doctors">
            <FieldGrid>
              <TextField label="Primary care doctor" path="physicians.primary_care.name" />
              <TextField label="Phone" path="physicians.primary_care.phone" type="tel" />
            </FieldGrid>
            <p className="text-sm font-medium text-slate-700">Other doctors treating you</p>
            <RepeatableRows
              path="physicians.others"
              blank={{ name: '', specialty: '', Phone: '' }}
              addLabel="Add a doctor"
              render={(r, up) => (
                <>
                  <RowCell label="Doctor's name" value={r.name} onChange={(v) => up('name', v)} />
                  <RowCell label="Specialty" value={r.specialty} onChange={(v) => up('specialty', v)} />
                  <RowCell label="Phone" value={r.phone} onChange={(v) => up('phone', v)} />
                </>
              )}
            />
          </SectionBox>
        )}

        {/* Allergies List */}
        {show('allergies') && (
          <SectionBox title="Allergies" hint="Medicine, food or anything else, and what happens when you are exposed.">
            <RepeatableRows
              path="allergies"
              blank={{ allergy: '', reaction: '', type: 'medication' }}
              addLabel="Add an allergy"
              render={(r, up) => (
                <>
                  <RowCell label="Allergy" value={r.allergy} onChange={(v) => up('allergy', v)} />
                  <RowCell label="Reaction" value={r.reaction} onChange={(v) => up('reaction', v)} />
                  <div>
                    <label className="label">Kind</label>
                    <select className="input" value={r.type} onChange={(e) => up('type', e.target.value)}>
                      <option value="medication">Medication</option>
                      <option value="food">Food</option>
                      <option value="other">Other</option>
                    </select>
                  </div>
                </>
              )}
            />
          </SectionBox>
        )}

        {/* Current Medications List */}
        {show('medications') && (
          <SectionBox title="Current medication" hint="Everything you take now, including the dose.">
            <RepeatableRows
              path="medications"
              blank={{ name: '', dose: '' }}
              addLabel="Add a medication"
              render={(r, up) => (
                <>
                  <RowCell label="Medication" value={r.name} onChange={(v) => up('name', v)} />
                  <RowCell label="Dose" value={r.dose} onChange={(v) => up('dose', v)} placeholder="e.g. 5 mg once daily" />
                </>
              )}
            />
          </SectionBox>
        )}

        {/* Past Medical Conditions Checklist */}
        {show('conditions') && (
          <SectionBox title="Medical history" hint="Have you ever had any of these? Leave blank if you are not sure.">
            <div className="grid gap-x-8 gap-y-2 sm:grid-cols-2">
              {MEDICAL_CONDITIONS.map(([k, label]) => {
                const v = data.medical_history.conditions[k];
                return (
                  <div key={k} className="flex items-center justify-between gap-3 border-b border-slate-100 py-1.5">
                    <span className="text-sm text-slate-700">{label}</span>
                    <span className="flex gap-1.5">
                      {[['yes', 'Y'], ['no', 'N']].map(([val, short]) => (
                        <button
                          key={val}
                          type="button"
                          aria-pressed={v === val}
                          aria-label={`${label}: ${val}`}
                          onClick={() => set(`medical_history.conditions.${k}`, v === val ? '' : val)}
                          className={`h-7 w-8 rounded-md text-xs font-semibold transition ${
                            v === val ? (val === 'yes' ? 'bg-brand-600 text-white' : 'bg-slate-600 text-white') : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                          }`}
                        >
                          {short}
                        </button>
                      ))}
                    </span>
                  </div>
                );
              })}
            </div>
            <div>
              <label htmlFor="i_other_med" className="label">Any other medical problems you have had</label>
              <textarea
                id="i_other_med"
                rows={3}
                maxLength={1000}
                className="input"
                value={data.medical_history.other}
                onChange={(e) => set('medical_history.other', e.target.value)}
              />
            </div>
          </SectionBox>
        )}

        {/* Family Health History */}
        {show('family') && (
          <SectionBox title="Family health history" hint="Major conditions in your mother, father, brothers, sisters or other close relatives.">
            <RepeatableRows
              path="family_history"
              blank={{ relative: '', condition: '', living: '', age_at_death: '' }}
              addLabel="Add a relative"
              render={(r, up) => (
                <>
                  <RowCell label="Relative" value={r.relative} onChange={(v) => up('relative', v)} placeholder="Mother, Father, Sibling..." />
                  <RowCell label="Condition" value={r.condition} onChange={(v) => up('condition', v)} />
                  <div>
                    <label className="label">Living?</label>
                    <select className="input" value={r.living} onChange={(e) => up('living', e.target.value)}>
                      <option value="">-</option>
                      <option value="yes">Yes</option>
                      <option value="no">No</option>
                    </select>
                  </div>
                  {r.living === 'no' && <RowCell label="Age at death" value={r.age_at_death} onChange={(v) => up('age_at_death', v)} max={3} />}
                </>
              )}
            />
          </SectionBox>
        )}

        {/* Surgical History */}
        {show('surgical') && (
          <SectionBox title="Surgical history" hint="Surgeries, fractures, major illnesses or hospital stays.">
            <RepeatableRows
              path="surgical_history"
              blank={{ description: '', doctor: '', location: '', year: '' }}
              addLabel="Add an entry"
              render={(r, up) => (
                <>
                  <RowCell label="Description" value={r.description} onChange={(v) => up('description', v)} />
                  <RowCell label="Doctor" value={r.doctor} onChange={(v) => up('doctor', v)} />
                  <RowCell label="Hospital / location" value={r.location} onChange={(v) => up('location', v)} />
                  <RowCell label="Year" value={r.year} onChange={(v) => up('year', v)} max={4} />
                </>
              )}
            />
          </SectionBox>
        )}

        {/* Presenting Health Concerns & Pain Assessment */}
        {show('concerns') && (
          <SectionBox title="Health concerns">
            <FieldGrid>
              <TextField label="What is your main health concern?" path="health_concerns.primary" span2 />
              <TextField label="When did it begin?" path="health_concerns.onset" />
              <YesNoPills label="Does it cause you pain?" path="health_concerns.pain" />
              {data.health_concerns.pain === 'yes' && (
                <>
                  <TextField label="Where?" path="health_concerns.pain_location" span2 />
                  <ChoicePills label="How has the pain changed?" path="health_concerns.pain_change" options={[['increased', 'Increased'], ['decreased', 'Decreased'], ['unchanged', 'Unchanged']]} />
                  <ChoicePills label="How quickly did it begin?" path="health_concerns.pain_onset" options={[['gradually', 'Gradually'], ['suddenly', 'Suddenly']]} />
                  <ChoicePills label="How often does it occur?" path="health_concerns.pain_frequency" options={[['constantly', 'Constantly'], ['occasionally', 'Occasionally'], ['rarely', 'Rarely']]} />
                  <ChoicePills label="When is it worst?" path="health_concerns.pain_worst" options={[['morning', 'Morning'], ['afternoon', 'Afternoon'], ['evening', 'Evening'], ['night', 'Night']]} />
                  <MultiPills label="Which words describe the pain?" path="health_concerns.pain_descriptors" options={PAIN_DESCRIPTORS} />
                </>
              )}
              <TextField label="Current symptoms" path="health_concerns.symptoms" span2 />
              <div className="sm:col-span-2">
                <label htmlFor="i_hc_other" className="label">Anything else you would like us to know</label>
                <textarea
                  id="i_hc_other"
                  rows={3}
                  maxLength={1000}
                  className="input"
                  value={data.health_concerns.other}
                  onChange={(e) => set('health_concerns.other', e.target.value)}
                />
              </div>
            </FieldGrid>
          </SectionBox>
        )}

        {/* Lifestyle & Social History */}
        {show('social') && (
          <SectionBox title="Lifestyle" hint="Your answers help your doctor give safe advice.">
            <FieldGrid>
              <YesNoPills label="Do you drink alcohol?" path="social_history.alcohol" />
              {data.social_history.alcohol === 'yes' && <TextField label="Drinks per week" path="social_history.drinks_per_week" inputMode="numeric" max={4} />}
              <YesNoPills label="Do you smoke?" path="social_history.smoke" />
              {data.social_history.smoke === 'yes' && (
                <>
                  <MultiPills label="What do you smoke?" path="social_history.smoke_what" options={[['tobacco', 'Tobacco'], ['marijuana', 'Marijuana'], ['other', 'Other']]} />
                  {data.social_history.smoke_what.includes('other') && <TextField label="Other (what?)" path="social_history.smoke_other" />}
                  <TextField label="Cigarettes per day" path="social_history.cigarettes_per_day" inputMode="numeric" max={4} />
                </>
              )}
              <YesNoPills label="Do you use any other drugs?" path="social_history.other_drugs" />
              {data.social_history.other_drugs === 'yes' && (
                <>
                  <TextField label="Which drugs?" path="social_history.drugs_what" />
                  <ChoicePills label="How often?" path="social_history.drugs_frequency" options={[['daily', 'Daily'], ['weekly', 'Weekly'], ['occasionally', 'Occasionally'], ['rarely', 'Rarely']]} />
                </>
              )}
              <YesNoPills label="Do you drink caffeine?" path="social_history.caffeine" />
              {data.social_history.caffeine === 'yes' && <TextField label="Cups per day" path="social_history.cups_per_day" inputMode="numeric" max={3} />}
              <YesNoPills label="Are you sexually active?" path="social_history.sexually_active" />
              <YesNoPills label="Would you like to be checked for STIs?" path="social_history.sti_check" />
              <ChoicePills label="How often do you exercise?" path="social_history.exercise" options={[['daily', 'Daily'], ['weekly', 'Weekly'], ['occasionally', 'Occasionally'], ['rarely', 'Rarely']]} />
              <YesNoPills label="Are you on a special diet?" path="social_history.special_diet" />
              {data.social_history.special_diet === 'yes' && <TextField label="Which diet?" path="social_history.diet" />}
            </FieldGrid>
          </SectionBox>
        )}

        {/* Reproductive Health (Hidden when gender is male) */}
        {show('reproductive') && showReproductive && (
          <SectionBox title="If applicable" hint="Skip this section if it does not apply to you.">
            <FieldGrid>
              <YesNoPills label="Are you planning a pregnancy?" path="reproductive.planning_pregnancy" />
              <YesNoPills label="Are you pregnant now?" path="reproductive.pregnant" />
              <TextField label="Contraception you use" path="reproductive.contraception" />
              <TextField label="Start of last menstrual period" path="reproductive.last_menstrual_period" type="date" />
            </FieldGrid>
          </SectionBox>
        )}

        {/* Preferred Pharmacy */}
        {show('pharmacy') && (
          <SectionBox title="Preferred pharmacy">
            <FieldGrid>
              <TextField label="Pharmacy name" path="pharmacy.name" />
              <TextField label="Phone" path="pharmacy.phone" type="tel" />
              <TextField label="Address" path="pharmacy.address" />
              <SelectField label="Parish" path="pharmacy.parish" options={PARISHES} />
            </FieldGrid>
          </SectionBox>
        )}
      </div>
    </FormCtx.Provider>
  );
}

// Combines the multi-step intake wizard with patient TRN/ID verification and registers the patient via the API.
export default function RegisterPatient() {
  const navigate = useNavigate();
  const { state } = useLocation();
  const walkIn = state?.walkIn || null;

  // Initialize intake form state, prefilling details if navigated from a Schedule walk-in.
  const initialData = useMemo(() => {
    const parts = (walkIn?.name || '').trim().split(/\s+/).filter(Boolean);
    return blankIntake({
      first_name: parts[0] || '',
      last_name: parts.slice(1).join(' ') || '',
      phone: walkIn?.phone || '',
      reason: walkIn?.reason || '',
    });
  }, [walkIn]);

  const [intake, setIntake] = useState(initialData);
  const [step, setStep] = useState(0);
  const [stepError, setStepError] = useState('');

  // Consent, electronic signature, and staff photo-ID / TRN registration fields.
  const [intakeConsent, setIntakeConsent] = useState(false);
  const [signature, setSignature] = useState('');
  const [reg, setReg] = useState({
    trn: '',
    id_type: 'national_id',
    id_last4: '',
    id_checked: false,
    record_consent: false,
  });

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(null);

  const isLastStep = step === STEPS.length - 1;
  const currentStep = STEPS[step];
  const progressPct = Math.round(((step + 1) / STEPS.length) * 100);

  const updateReg = (field) => (e) => setReg((r) => ({ ...r, [field]: e.target.value }));
  const tickReg = (field) => (e) => setReg((r) => ({ ...r, [field]: e.target.checked }));

  // Validates required fields per step, advances the progress bar, or submits the registration to the API.
  const handleNextOrSubmit = async (e) => {
    e.preventDefault();
    setStepError('');
    setError('');

    if (step === 0) {
      const p = intake.patient;
      if (!p.first_name.trim() || !p.last_name.trim() || !p.date_of_birth) {
        setStepError('First name, last name, and date of birth are required.');
        return;
      }
      if (new Date(p.date_of_birth) > new Date()) {
        setStepError('Date of birth cannot be in the future.');
        return;
      }
    }

    if (!isLastStep) {
      setStep((s) => s + 1);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    const cleanTrn = reg.trn.replace(/[\s-]/g, '');
    if (!/^\d{9}$/.test(cleanTrn)) {
      setError('TRN must be exactly 9 digits.');
      return;
    }
    if (!intakeConsent || signature.trim().length < 2) {
      setError('The patient must agree to the intake consent statement and provide their full name as signature.');
      return;
    }

    setLoading(true);
    try {
      const p = intake.patient;
      const fullAddress = [p.address_street, p.city_town, p.parish].filter(Boolean).join(', ');

      // Calls the existing patient registration endpoint with both core registration fields and full intake data.
      const { data } = await api.post('/api/patients/register', {
        first_name: p.first_name.trim(),
        last_name: p.last_name.trim(),
        trn: cleanTrn,
        dob: p.date_of_birth,
        phone: p.mobile_phone || p.home_phone || undefined,
        email: p.email || undefined,
        address: fullAddress || undefined,
        id_type: reg.id_type,
        id_last4: reg.id_last4,
        id_checked: reg.id_checked,
        consent: reg.record_consent,
        intake: {
          ...intake,
          consent_given: intakeConsent,
          signature_name: signature.trim(),
        },
      });
      setDone(data);
    } catch (err) {
      setError(getErrorMessage(err, 'Unable to register the patient.'));
    } finally {
      setLoading(false);
    }
  };

  // Displays the newly generated JAMEDIS ID and one-time portal claim code after successful registration.
  if (done) {
    return (
      <div className="mx-auto max-w-xl space-y-6">
        <div className="card p-8">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <KeyRound size={22} />
            </div>
            <div>
              <h1 className="text-xl font-semibold text-slate-900">
                {done.patient.first_name} {done.patient.last_name} is registered
              </h1>
              <p className="text-sm text-slate-500">Give the patient this slip. It is shown only once.</p>
            </div>
          </div>
          <dl className="mt-6 grid gap-4 rounded-xl bg-slate-50 p-5 sm:grid-cols-2">
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-slate-400">JAMEDIS ID</dt>
              <dd className="mt-1 font-mono text-lg font-semibold">{done.patient.jamedis_id}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                Claim code (valid {done.claim_expires_in_days} days)
              </dt>
              <dd className="mt-1 font-mono text-lg font-semibold">{done.claim_code}</dd>
            </div>
          </dl>
          <p className="mt-4 text-sm text-slate-600">
            With these, the patient creates their own account at <strong>/portal/register</strong>, links an authenticator app, and from then on confirms every check-in with a code only they can see.
          </p>
          <div className="mt-6 flex flex-col gap-3 sm:flex-row">
            <button type="button" className="btn-secondary" onClick={() => window.print()}>
              <Printer size={16} /> Print slip
            </button>
            <button
              type="button"
              className="btn-primary flex-1"
              onClick={() =>
                navigate(
                  done.scope === 'pharmacy' ? `/pharmacy/patients/${done.patient.id}` : `/patients/${done.patient.id}`,
                  { state: { flash: done.message } }
                )
              }
            >
              Continue to the patient
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link to="/check-in" className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-700">
        <ArrowLeft size={16} /> Back to search
      </Link>

      <div className="card p-6 sm:p-8">
        {/* Form Header */}
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
            <UserPlus size={22} />
          </div>
          <div>
            <h1 className="text-xl font-semibold text-slate-900">Register a new patient</h1>
            <p className="text-sm text-slate-500">Only for patients with no JAMEDIS record. Search first to avoid duplicates.</p>
          </div>
        </div>

        {/* Step Progress Bar */}
        <div className="mt-6">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Step {step + 1} of {STEPS.length}: {currentStep.title}</span>
            <span>{progressPct}%</span>
          </div>
          <div
            className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100"
            role="progressbar"
            aria-valuemin={1}
            aria-valuemax={STEPS.length}
            aria-valuenow={step + 1}
          >
            <div className="h-full rounded-full bg-brand-600 transition-all" style={{ width: `${progressPct}%` }} />
          </div>
        </div>

        {(stepError || error) && (
          <div className="mt-6">
            <Alert>{stepError || error}</Alert>
          </div>
        )}

        <form onSubmit={handleNextOrSubmit} className="mt-6 space-y-8">
          {/* Active Step Intake Sections */}
          <IntakeSections data={intake} onChange={setIntake} sections={currentStep.sections} />

          {/* Final Step: Intake Consent, Electronic Signature & Identity Verification */}
          {isLastStep && (
            <>
              <section className="space-y-4 rounded-xl border border-slate-200 bg-slate-50 p-5">
                <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
                  <ShieldCheck size={18} className="text-brand-700" /> Intake consent
                </h2>
                <ul className="list-disc space-y-1.5 pl-5 text-sm text-slate-700">
                  {CONSENT_TEXT.map((c) => <li key={c}>{c}</li>)}
                </ul>
                <label className="flex items-start gap-3 text-sm text-slate-800">
                  <input
                    type="checkbox"
                    checked={intakeConsent}
                    onChange={(e) => setIntakeConsent(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300"
                  />
                  <span>I have read the statements above and I agree.</span>
                </label>
                <div>
                  <label htmlFor="i_signature" className="label">Electronic signature (type patient's full name)</label>
                  <input
                    id="i_signature"
                    className="input"
                    value={signature}
                    onChange={(e) => setSignature(e.target.value)}
                    maxLength={160}
                  />
                </div>
              </section>

              <section className="space-y-4 rounded-xl border border-slate-200 bg-slate-50 p-5">
                <h2 className="text-base font-semibold text-slate-900">Identity verification &amp; registration</h2>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="g_trn" className="label">TRN</label>
                    <input
                      id="g_trn"
                      required
                      inputMode="numeric"
                      maxLength={11}
                      value={reg.trn}
                      onChange={updateReg('trn')}
                      placeholder="123-456-789"
                      className="input"
                    />
                  </div>
                  <div>
                    <label htmlFor="g_idtype" className="label">Type of photo ID checked</label>
                    <select id="g_idtype" value={reg.id_type} onChange={updateReg('id_type')} className="input">
                      {ID_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="g_last4" className="label">Last 4 characters of the ID (optional)</label>
                    <input id="g_last4" maxLength={4} value={reg.id_last4} onChange={updateReg('id_last4')} className="input" />
                  </div>
                </div>

                <label className="flex items-start gap-3 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={reg.id_checked}
                    onChange={tickReg('id_checked')}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300"
                  />
                  <span>
                    I checked the patient's government photo ID and it matches the person in front of me. (We record the ID type only, never a copy of the document.)
                  </span>
                </label>

                <label className="flex items-start gap-3 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={reg.record_consent}
                    onChange={tickReg('record_consent')}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300"
                  />
                  <span>
                    The patient has consented to a digital health record being created and shared with institutions involved in their care. Their details are used only for identification and clinical safety.
                  </span>
                </label>
              </section>
            </>
          )}

          {/* Wizard Navigation & Submit Controls */}
          <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-5">
            <button
              type="button"
              className="btn-secondary"
              disabled={step === 0}
              onClick={() => {
                setStep((s) => s - 1);
                setStepError('');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            >
              <ChevronLeft size={16} /> Back
            </button>

            <button
              type="submit"
              disabled={
                loading ||
                (isLastStep && (!intakeConsent || signature.trim().length < 2 || !reg.id_checked || !reg.record_consent))
              }
              className="btn-primary"
            >
              {loading && <Loader2 size={18} className="animate-spin" />}
              {isLastStep ? (
                loading ? 'Registering...' : 'Register and check in'
              ) : (
                <>Next <ChevronRight size={16} /></>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
 