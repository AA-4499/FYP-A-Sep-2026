-- Apply after supabase_admin_workspace.sql. Saved predictions are immutable snapshots.
begin;
create table if not exists public.patient_prediction_results (
  id uuid primary key,
  patient_id text not null references public.patient_summary("Patient Number"),
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  event_summary text not null check (length(event_summary) <= 4000),
  engine text not null check (engine in ('gru', 'physiology')),
  output jsonb not null check (jsonb_typeof(output) = 'object' and coalesce(output->>'patient_id' = patient_id, false)),
  scenario jsonb,
  model_sha256 text not null,
  submission_origin text not null default 'authenticated_client'
    check (submission_origin in ('authenticated_client', 'service_role', 'legacy_unknown'))
);
create index if not exists patient_prediction_results_patient_time_idx
  on public.patient_prediction_results(patient_id, created_at desc);

-- Stamp the Supabase JWT role that inserted each immutable snapshot. This is
-- insertion-path provenance only; it does not attest that the submitted model
-- output was independently recomputed by a trusted inference service.
alter table public.patient_prediction_results
  add column if not exists submission_origin text;
-- Drop an older, narrower origin check before backfilling legacy rows; otherwise
-- the legacy_unknown value could be rejected by that previous constraint.
alter table public.patient_prediction_results
  drop constraint if exists patient_prediction_results_submission_origin_check;
-- Remove any earlier trigger implementation while historical NULL values are
-- backfilled; an older UPDATE trigger may otherwise preserve NULL and block
-- the NOT NULL migration below.
drop trigger if exists patient_prediction_results_stamp_submission_origin on public.patient_prediction_results;
update public.patient_prediction_results
   set submission_origin = 'legacy_unknown'
 where submission_origin is null;
alter table public.patient_prediction_results
  alter column submission_origin set default 'authenticated_client';
alter table public.patient_prediction_results
  alter column submission_origin set not null;
alter table public.patient_prediction_results
  add constraint patient_prediction_results_submission_origin_check
  check (submission_origin in ('authenticated_client', 'service_role', 'legacy_unknown'));

create or replace function public.stamp_prediction_result_submission_origin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Preserve the original insert-route stamp if a trusted service later updates
  -- another snapshot field. It describes who inserted the row, not who last wrote it.
  if tg_op = 'UPDATE' then
    -- Migration backfills a historical NULL with legacy_unknown; preserve all
    -- already stamped values on ordinary service-role updates.
    new.submission_origin := coalesce(old.submission_origin, 'legacy_unknown');
    return new;
  end if;
  if auth.role() = 'service_role' then
    new.submission_origin := 'service_role';
  elsif auth.role() = 'authenticated' then
    new.submission_origin := 'authenticated_client';
  else
    raise exception 'Unsupported prediction submission role' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.stamp_prediction_result_submission_origin() from public, anon, authenticated;
create trigger patient_prediction_results_stamp_submission_origin
before insert or update on public.patient_prediction_results
for each row execute function public.stamp_prediction_result_submission_origin();
comment on column public.patient_prediction_results.submission_origin is
  'Supabase JWT insertion role when stamped (authenticated_client or service_role); legacy_unknown means the original role was unavailable. This does not attest to model execution.';
alter table public.patient_prediction_results enable row level security;
revoke all on public.patient_prediction_results from public, anon, authenticated;
grant select, insert on public.patient_prediction_results to authenticated;
-- The Supabase service role is the trusted server-side database caller. Its
-- JWT role is stamped separately; the stamp does not prove model inference.
grant all on public.patient_prediction_results to service_role;

create or replace function public.can_access_prediction_results(p_patient_id text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p where p.id = auth.uid() and p.status::text = 'active'
    and (p.role::text = 'admin'
      or (p.role::text = 'patient' and p.patient_id = p_patient_id)
      or (p.role::text in ('doctor', 'clinician') and exists (
        select 1 from public.clinician_patient_assignments a
        where a.clinician_id = p.id and a.patient_id = p_patient_id)))
  );
$$;
revoke all on function public.can_access_prediction_results(text) from public, anon;
grant execute on function public.can_access_prediction_results(text) to authenticated;
drop policy if exists prediction_results_read on public.patient_prediction_results;
create policy prediction_results_read on public.patient_prediction_results for select to authenticated
  using (public.can_access_prediction_results(patient_id));
drop policy if exists prediction_results_save on public.patient_prediction_results;
create policy prediction_results_save on public.patient_prediction_results for insert to authenticated
  with check (created_by = auth.uid() and public.can_access_prediction_results(patient_id));
commit;
