alter table public.english_learner_profiles
  add column if not exists profile_schema_version integer not null default 1,
  add column if not exists learning_state jsonb not null default '{}'::jsonb;

comment on column public.english_learner_profiles.profile_schema_version is
  'Version of the evidence-based learner profile payload.';

comment on column public.english_learner_profiles.learning_state is
  'Measured language evidence and confidence metadata; never use client-editable auth claims for authorization.';
