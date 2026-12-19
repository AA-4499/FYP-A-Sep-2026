-- Phase 2: Personalized profiles, Doctor-in-the-Loop Recommendations,
-- Traditional Health Reports (table + private storage), and Clinical Logging RPCs.
--
-- Apply AFTER the base patient schema/auth migrations AND
-- docs/supabase_admin_workspace.sql. This script uses the active-account,
-- patient-number, assigned-Doctor and active-Admin helper functions defined
-- by the admin workspace migration. Do not run it before those helpers exist.

-- 1. Profile personalization column + safe self-update RPC
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS avatar_color text DEFAULT 'teal';

CREATE OR REPLACE FUNCTION public.update_my_profile(
  p_full_name text,
  p_avatar_color text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_name text := NULLIF(BTRIM(COALESCE(p_full_name, '')), '');
  v_color text := NULLIF(BTRIM(COALESCE(p_avatar_color, '')), '');
  v_row public.profiles%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT public.current_account_active() THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  IF v_name IS NULL THEN
    RAISE EXCEPTION 'Display name cannot be empty';
  END IF;
  IF v_color IS NOT NULL AND v_color NOT IN ('teal', 'blue', 'indigo', 'emerald', 'amber', 'rose', 'slate') THEN
    v_color := 'teal';
  END IF;

  UPDATE public.profiles
  SET full_name = v_name,
      avatar_color = COALESCE(v_color, avatar_color, 'teal')
  WHERE id = v_uid
  RETURNING * INTO v_row;

  RETURN jsonb_build_object(
    'id', v_row.id,
    'full_name', v_row.full_name,
    'avatar_color', COALESCE(v_row.avatar_color, 'teal'),
    'role', v_row.role,
    'patient_id', v_row.patient_id,
    'department', v_row.department
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.update_my_profile(text, text) TO authenticated;

-- 2. Doctor-in-the-Loop Patient Recommendations table + RLS
CREATE TABLE IF NOT EXISTS public.patient_recommendations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id text NOT NULL,
  title text NOT NULL,
  patient_message text NOT NULL,
  rationale text,
  category text NOT NULL DEFAULT 'Monitoring',
  priority text NOT NULL DEFAULT 'Routine',
  timing text,
  source text NOT NULL DEFAULT 'doctor_authored' CHECK (source IN ('auto_generated', 'doctor_authored')),
  status text NOT NULL DEFAULT 'pending_review' CHECK (status IN ('pending_review', 'approved', 'rejected')),
  source_fingerprint text,
  doctor_note text,
  created_by uuid REFERENCES auth.users(id),
  reviewed_by uuid REFERENCES auth.users(id),
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_patient_recommendations_fingerprint
  ON public.patient_recommendations (patient_id, source_fingerprint)
  WHERE source_fingerprint IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_patient_recommendations_patient_status
  ON public.patient_recommendations (patient_id, status, created_at DESC);

ALTER TABLE public.patient_recommendations ENABLE ROW LEVEL SECURITY;

-- Stable helper results that do not depend on the current row are wrapped in
-- scalar SELECTs so PostgreSQL can cache them per statement. Keep
-- is_assigned_to_patient(patient_id) row-dependent: its argument changes per row.
DROP POLICY IF EXISTS "Patients read approved own recommendations" ON public.patient_recommendations;
CREATE POLICY "Patients read approved own recommendations"
  ON public.patient_recommendations FOR SELECT TO authenticated
  USING ((select public.current_account_active()) AND (select public.current_patient_number()) = patient_id AND status = 'approved');

DROP POLICY IF EXISTS "Patients enqueue auto-generated pending recommendations" ON public.patient_recommendations;
CREATE POLICY "Patients enqueue auto-generated pending recommendations"
  ON public.patient_recommendations FOR INSERT TO authenticated
  WITH CHECK (
    (select public.current_account_active())
    AND (select public.current_patient_number()) = patient_id
    AND source = 'auto_generated'
    AND status = 'pending_review'
  );

DROP POLICY IF EXISTS "Doctors manage assigned patient recommendations" ON public.patient_recommendations;
CREATE POLICY "Doctors manage assigned patient recommendations"
  ON public.patient_recommendations FOR ALL TO authenticated
  USING ((select public.current_account_active()) AND (public.is_assigned_to_patient(patient_id) OR (select public.is_active_admin())))
  WITH CHECK ((select public.current_account_active()) AND (public.is_assigned_to_patient(patient_id) OR (select public.is_active_admin())));

-- Explicit grants and restrictive guards keep future permissive policies from
-- widening the intended patient/Doctor boundary. RLS policies combine permissive
-- rules with OR, but every restrictive rule below must also pass.
REVOKE ALL ON public.patient_recommendations FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.patient_recommendations TO authenticated;

DROP POLICY IF EXISTS "Patient recommendations read boundary" ON public.patient_recommendations;
CREATE POLICY "Patient recommendations read boundary"
  ON public.patient_recommendations AS RESTRICTIVE FOR SELECT TO authenticated
  USING (
    (select public.current_account_active())
    AND (
      ((select public.current_patient_number()) = patient_id AND status = 'approved')
      OR public.is_assigned_to_patient(patient_id)
      OR (select public.is_active_admin())
    )
  );

DROP POLICY IF EXISTS "Patient recommendations insert boundary" ON public.patient_recommendations;
CREATE POLICY "Patient recommendations insert boundary"
  ON public.patient_recommendations AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (
    (select public.current_account_active())
    AND (
      ((select public.current_patient_number()) = patient_id AND source = 'auto_generated' AND status = 'pending_review')
      OR public.is_assigned_to_patient(patient_id)
      OR (select public.is_active_admin())
    )
  );

DROP POLICY IF EXISTS "Patient recommendations update boundary" ON public.patient_recommendations;
CREATE POLICY "Patient recommendations update boundary"
  ON public.patient_recommendations AS RESTRICTIVE FOR UPDATE TO authenticated
  USING ((select public.current_account_active()) AND (public.is_assigned_to_patient(patient_id) OR (select public.is_active_admin())))
  WITH CHECK ((select public.current_account_active()) AND (public.is_assigned_to_patient(patient_id) OR (select public.is_active_admin())));

DROP POLICY IF EXISTS "Patient recommendations delete boundary" ON public.patient_recommendations;
CREATE POLICY "Patient recommendations delete boundary"
  ON public.patient_recommendations AS RESTRICTIVE FOR DELETE TO authenticated
  USING ((select public.current_account_active()) AND (public.is_assigned_to_patient(patient_id) OR (select public.is_active_admin())));

-- 3. Traditional Health Reports table + RLS
CREATE TABLE IF NOT EXISTS public.patient_health_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id text NOT NULL,
  report_date date NOT NULL DEFAULT current_date,
  report_type text NOT NULL DEFAULT 'General Health Checkup',
  title text NOT NULL,
  clinic_name text,
  summary_metrics jsonb NOT NULL DEFAULT '{}'::jsonb,
  notes text,
  file_path text,
  file_name text,
  file_mime text,
  verified_by_doctor boolean NOT NULL DEFAULT false,
  verified_by uuid REFERENCES auth.users(id),
  verified_at timestamptz,
  uploaded_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_patient_health_reports_patient_date
  ON public.patient_health_reports (patient_id, report_date DESC, created_at DESC);

ALTER TABLE public.patient_health_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Patients read own health reports" ON public.patient_health_reports;
CREATE POLICY "Patients read own health reports"
  ON public.patient_health_reports FOR SELECT TO authenticated
  USING (public.current_account_active() AND public.current_patient_number() = patient_id);

DROP POLICY IF EXISTS "Patients upload own health reports" ON public.patient_health_reports;
CREATE POLICY "Patients upload own health reports"
  ON public.patient_health_reports FOR INSERT TO authenticated
  WITH CHECK (public.current_account_active() AND public.current_patient_number() = patient_id AND verified_by_doctor = false);

DROP POLICY IF EXISTS "Patients delete own unverified health reports" ON public.patient_health_reports;
CREATE POLICY "Patients delete own unverified health reports"
  ON public.patient_health_reports FOR DELETE TO authenticated
  USING (public.current_account_active() AND public.current_patient_number() = patient_id AND verified_by_doctor = false);

DROP POLICY IF EXISTS "Doctors manage assigned patient health reports" ON public.patient_health_reports;
CREATE POLICY "Doctors manage assigned patient health reports"
  ON public.patient_health_reports FOR ALL TO authenticated
  USING (public.current_account_active() AND (public.is_assigned_to_patient(patient_id) OR public.is_active_admin()))
  WITH CHECK (public.current_account_active() AND (public.is_assigned_to_patient(patient_id) OR public.is_active_admin()));

-- 4. Private Storage Bucket for Traditional Health Reports
INSERT INTO storage.buckets (id, name, public)
VALUES ('patient-reports', 'patient-reports', false)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Patients and assigned doctors read patient-reports" ON storage.objects;
CREATE POLICY "Patients and assigned doctors read patient-reports"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'patient-reports'
    AND public.current_account_active()
    AND (
      public.current_patient_number() = (storage.foldername(name))[1]
      OR public.is_assigned_to_patient((storage.foldername(name))[1])
      OR public.is_active_admin()
    )
  );

DROP POLICY IF EXISTS "Patients and assigned doctors upload patient-reports" ON storage.objects;
CREATE POLICY "Patients and assigned doctors upload patient-reports"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'patient-reports'
    AND public.current_account_active()
    AND (
      public.current_patient_number() = (storage.foldername(name))[1]
      OR public.is_assigned_to_patient((storage.foldername(name))[1])
      OR public.is_active_admin()
    )
  );

DROP POLICY IF EXISTS "Patients and assigned doctors delete patient-reports" ON storage.objects;
CREATE POLICY "Patients and assigned doctors delete patient-reports"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'patient-reports'
    AND public.current_account_active()
    AND (
      public.current_patient_number() = (storage.foldername(name))[1]
      OR public.is_assigned_to_patient((storage.foldername(name))[1])
      OR public.is_active_admin()
    )
  );

-- 5. Safe Clinical Self-Logging RPC (appends into patient_detail)
CREATE OR REPLACE FUNCTION public.log_patient_glucose_entry(
  p_patient_id text,
  p_date text,
  p_cgm numeric DEFAULT NULL,
  p_cbg numeric DEFAULT NULL,
  p_dietary_intake text DEFAULT NULL,
  p_insulin_sc text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_allowed boolean;
BEGIN
  IF auth.uid() IS NULL OR NOT public.current_account_active() THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  v_allowed := (public.current_patient_number() = p_patient_id)
    OR public.is_assigned_to_patient(p_patient_id)
    OR public.is_active_admin();
  IF NOT v_allowed THEN
    RAISE EXCEPTION 'Not authorized to log readings for this patient';
  END IF;
  IF p_cgm IS NULL AND p_cbg IS NULL AND NULLIF(BTRIM(COALESCE(p_dietary_intake, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Provide at least a glucose reading or meal note';
  END IF;

  INSERT INTO public.patient_detail (
    "Patient Number",
    "Date",
    "CGM (mg / dl)",
    "CBG (mg / dl)",
    "Dietary intake",
    "Insulin dose - s.c."
  ) VALUES (
    p_patient_id,
    p_date,
    p_cgm,
    p_cbg,
    NULLIF(BTRIM(COALESCE(p_dietary_intake, '')), ''),
    NULLIF(BTRIM(COALESCE(p_insulin_sc, '')), '')
  );

  RETURN jsonb_build_object('saved', true, 'patient_id', p_patient_id, 'date', p_date);
END;
$$;

GRANT EXECUTE ON FUNCTION public.log_patient_glucose_entry(text, text, numeric, numeric, text, text) TO authenticated;

-- 6. Safe Doctor Clinical Profile Update RPC (updates patient_summary)
CREATE OR REPLACE FUNCTION public.doctor_update_patient_summary(
  p_patient_id text,
  p_hba1c_mmol numeric DEFAULT NULL,
  p_weight_kg numeric DEFAULT NULL,
  p_bmi numeric DEFAULT NULL,
  p_fasting_glucose numeric DEFAULT NULL,
  p_hypoglycemic_agents text DEFAULT NULL,
  p_comorbidities text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.current_account_active() THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  IF NOT (public.is_assigned_to_patient(p_patient_id) OR public.is_active_admin()) THEN
    RAISE EXCEPTION 'Only assigned doctors or admins can update clinical summary';
  END IF;

  UPDATE public.patient_summary
  SET
    "HbA1c (mmol/mol)" = COALESCE(p_hba1c_mmol, "HbA1c (mmol/mol)"),
    "Weight (kg)" = COALESCE(p_weight_kg, "Weight (kg)"),
    "BMI (kg/m²)" = COALESCE(p_bmi, "BMI (kg/m²)"),
    "Fasting Plasma Glucose (mg/dl)" = COALESCE(p_fasting_glucose, "Fasting Plasma Glucose (mg/dl)"),
    "Hypoglycemic Agents" = COALESCE(NULLIF(BTRIM(p_hypoglycemic_agents), ''), "Hypoglycemic Agents"),
    "Comorbidities" = COALESCE(NULLIF(BTRIM(p_comorbidities), ''), "Comorbidities")
  WHERE "Patient Number" = p_patient_id;

  RETURN jsonb_build_object('updated', true, 'patient_id', p_patient_id);
END;
$$;

GRANT EXECUTE ON FUNCTION public.doctor_update_patient_summary(text, numeric, numeric, numeric, numeric, text, text) TO authenticated;
