/**
 * Server copy of the enrolment form seed and the completion check.
 * The client keeps the same questions in shared/studio/healthForm.ts.
 * Answers are validated here so a booking cannot skip a required question.
 */

export type HealthSectionId = 'details' | 'emergency' | 'medical' | 'injury' | 'exercise'

export interface HealthQuestion {
  id: string
  section: HealthSectionId
  label: string
  type: 'text' | 'yesno' | 'chips'
  required: boolean
  order: number
  hidden?: boolean
  flag?: string
  options?: { id: string; label: string }[]
}

export interface HealthAnswer {
  text?: string
  yes?: boolean
  detail?: string
  selected?: string[]
}

export type HealthAnswers = Record<string, HealthAnswer>

const injuryAreas = [
  ['head', 'Head'],
  ['neck', 'Neck'],
  ['shoulders', 'Shoulders'],
  ['arms', 'Arms'],
  ['hands', 'Hands/wrists'],
  ['back', 'Back'],
  ['hip', 'Hip/pelvis'],
  ['legs', 'Legs'],
  ['knees', 'Knees'],
  ['ankles', 'Ankles/feet'],
  ['other', 'Other'],
].map(([id, label]) => ({ id, label }))

function yesno(
  id: string,
  section: HealthSectionId,
  label: string,
  order: number,
  flag: string,
): HealthQuestion {
  return { id, section, label, type: 'yesno', required: true, order, flag }
}

export const HEALTH_FORM_SEED: HealthQuestion[] = [
  { id: 'name', section: 'details', label: 'Name', type: 'text', required: true, order: 0 },
  { id: 'dob', section: 'details', label: 'Date of birth', type: 'text', required: true, order: 1 },
  { id: 'address', section: 'details', label: 'Address', type: 'text', required: true, order: 2 },
  { id: 'phone', section: 'details', label: 'Phone', type: 'text', required: true, order: 3 },
  { id: 'email', section: 'details', label: 'Email', type: 'text', required: true, order: 4 },
  {
    id: 'emergencyName',
    section: 'emergency',
    label: 'Emergency contact name',
    type: 'text',
    required: true,
    order: 0,
  },
  {
    id: 'emergencyPhone',
    section: 'emergency',
    label: 'Emergency contact phone',
    type: 'text',
    required: true,
    order: 1,
  },
  yesno(
    'consulting',
    'medical',
    'Are you currently consulting a doctor, physiotherapist, dietician or other health professional?',
    0,
    'Under care',
  ),
  yesno('heart', 'medical', 'Heart conditions?', 1, 'Heart'),
  yesno('chest', 'medical', 'Chest pains?', 2, 'Chest pain'),
  yesno('bloodPressure', 'medical', 'High or low blood pressure?', 3, 'Blood pressure'),
  yesno('cholesterol', 'medical', 'High cholesterol?', 4, 'Cholesterol'),
  yesno('arthritis', 'medical', 'Arthritis or other bone/joint problem?', 5, 'Joints'),
  yesno('asthma', 'medical', 'Asthma?', 6, 'Asthma'),
  yesno('epilepsy', 'medical', 'Epilepsy?', 7, 'Epilepsy'),
  yesno('diabetes', 'medical', 'Diabetes?', 8, 'Diabetes'),
  yesno('faint', 'medical', 'Faint, dizziness, or loss of consciousness?', 9, 'Dizziness'),
  yesno(
    'familyHeart',
    'medical',
    'Family history of heart disease or heart attack in your immediate family?',
    10,
    'Family heart',
  ),
  yesno('smoke', 'medical', 'Do you smoke, or have you ever smoked?', 11, 'Smoking'),
  yesno('pregnant', 'medical', 'Are you pregnant?', 12, 'Pregnant'),
  yesno('otherReason', 'medical', 'Any other reason you should not exercise?', 13, 'Other limit'),
  yesno('medication', 'medical', 'Are you currently taking any medication?', 14, 'Medication'),
  {
    id: 'injuries',
    section: 'injury',
    label: 'Current or past injuries',
    type: 'chips',
    required: false,
    order: 0,
    options: injuryAreas,
  },
  {
    id: 'exerciseHistory',
    section: 'exercise',
    label: 'Exercise over the last few years',
    type: 'text',
    required: false,
    order: 0,
  },
  {
    id: 'exerciseNow',
    section: 'exercise',
    label: 'Current exercise routine',
    type: 'text',
    required: false,
    order: 1,
  },
  {
    id: 'exerciseEnjoy',
    section: 'exercise',
    label: 'Exercise you enjoy most',
    type: 'text',
    required: false,
    order: 2,
  },
  {
    id: 'goals6',
    section: 'exercise',
    label: 'Goals for the next 6 weeks',
    type: 'text',
    required: false,
    order: 3,
  },
  {
    id: 'goals12',
    section: 'exercise',
    label: 'Goals for the next 12 months',
    type: 'text',
    required: false,
    order: 4,
  },
]

export function answersComplete(questions: HealthQuestion[], answers: HealthAnswers): boolean {
  return questions
    .filter((q) => !q.hidden && q.required)
    .every((q) => {
      const answer = answers[q.id]
      if (!answer) return false
      if (q.type === 'yesno') return typeof answer.yes === 'boolean'
      if (q.type === 'chips') return Array.isArray(answer.selected)
      return Boolean(String(answer.text ?? '').trim())
    })
}
