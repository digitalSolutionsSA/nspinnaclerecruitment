import type { Handler } from '@netlify/functions';
import { createClient } from '@supabase/supabase-js';

function isAuthorized(event: Parameters<Handler>[0]): boolean {
  const token = event.headers['authorization']?.replace('Bearer ', '');
  const validTokens = [
    process.env.ADMIN_SECRET ?? 'ns-admin-secret-2024',
    process.env.VITE_ADMIN_TOKEN ?? 'ns-admin-secret-2024',
  ];
  return !!token && validTokens.includes(token);
}

// Only these application fields may be changed by the admin edit form.
// Anything else in the request body (id, created_at, document URLs, etc.) is ignored.
const TEXT_FIELDS = [
  'first_name', 'last_name', 'email', 'contact_number', 'id_number', 'age',
  'physical_address', 'driver_license_code', 'social_security_number',
  'smoking', 'alcohol', 'english_proficient', 'health_issues', 'criminal_record',
  'marital_status', 'spouse_name', 'spouse_contact', 'spouse_email', 'usa_relatives',
  'nok_name', 'nok_relationship', 'nok_contact', 'nok_email', 'nok_address',
  'passport_number', 'previous_visa_application', 'visa_outcome',
  'highest_education', 'tertiary_education',
  'current_employer', 'current_contact_person', 'current_job_duties',
  'previous_employer', 'previous_contact_person', 'previous_job_duties',
  'tractors', 'combines', 'tillage_cultivation', 'silage_haymaking', 'sprayers',
  'other_farm_equipment', 'earthmoving', 'trucks',
  'other_skills', 'mechanical_skills', 'livestock_farming', 'crop_farming', 'irrigation_farming',
] as const;

// Date columns: an empty string must be stored as NULL or Postgres rejects it.
const DATE_FIELDS = [
  'date_of_birth', 'spouse_dob', 'date_of_marriage', 'passport_issued', 'passport_expiry',
  'current_start_date', 'previous_start_date', 'previous_end_date',
] as const;

// Same rule the registration form uses to decide whether a profile is complete.
const COMPLETENESS_FIELDS = [
  'id_number', 'date_of_birth', 'physical_address', 'smoking', 'alcohol',
  'english_proficient', 'marital_status', 'nok_name', 'nok_relationship', 'nok_contact',
  'passport_number', 'passport_issued', 'passport_expiry',
  'doc_photo', 'doc_passport', 'doc_id', 'doc_criminal_record',
];

export const handler: Handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: 'Method Not Allowed' };
  }
  if (!isAuthorized(event)) {
    return { statusCode: 401, body: JSON.stringify({ error: 'Unauthorized' }) };
  }

  let body: { candidateId?: string; values?: Record<string, unknown> };
  try {
    body = JSON.parse(event.body ?? '{}');
  } catch {
    return { statusCode: 400, body: 'Invalid JSON' };
  }

  const { candidateId, values } = body;
  if (!candidateId || !values || typeof values !== 'object') {
    return { statusCode: 400, body: JSON.stringify({ error: 'candidateId and values are required' }) };
  }

  const update: Record<string, string | null> = {};
  for (const f of TEXT_FIELDS) {
    if (f in values) update[f] = String(values[f] ?? '').trim();
  }
  for (const f of DATE_FIELDS) {
    if (f in values) {
      const v = String(values[f] ?? '').trim();
      update[f] = v === '' ? null : v;
    }
  }

  if (update.first_name === '' || update.last_name === '') {
    return { statusCode: 400, body: JSON.stringify({ error: 'First and last name cannot be empty' }) };
  }
  if (update.contact_number === '') {
    return { statusCode: 400, body: JSON.stringify({ error: 'Contact number cannot be empty' }) };
  }

  const supabase = createClient(
    process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? '',
    process.env.SUPABASE_SERVICE_ROLE_KEY ?? '',
  );

  const { data: existing, error: fetchError } = await supabase
    .from('candidates')
    .select('*')
    .eq('id', candidateId)
    .single();
  if (fetchError || !existing) {
    return { statusCode: 404, body: JSON.stringify({ error: fetchError?.message ?? 'Candidate not found' }) };
  }

  const merged = { ...existing, ...update } as Record<string, unknown>;
  const isComplete = COMPLETENESS_FIELDS.every(f => !!merged[f]);

  const { data, error } = await supabase
    .from('candidates')
    .update({ ...update, is_complete: isComplete })
    .eq('id', candidateId)
    .select('*')
    .single();
  if (error) {
    return { statusCode: 500, body: JSON.stringify({ error: error.message }) };
  }

  return { statusCode: 200, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) };
};
