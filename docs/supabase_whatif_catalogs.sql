-- Phase 3D: What-If Simulator reference catalogs (Activity Compendium METs + Insulin Formulations)
CREATE TABLE IF NOT EXISTS public.whatif_activity_catalog (
  code text PRIMARY KEY,
  label text NOT NULL,
  compendium_code text NOT NULL,
  met numeric NOT NULL,
  intensity text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS public.whatif_insulin_formulations (
  code text PRIMARY KEY,
  label text NOT NULL,
  onset_minutes integer NOT NULL,
  peak_minutes integer NOT NULL,
  duration_minutes integer NOT NULL,
  sort_order integer NOT NULL DEFAULT 0
);

ALTER TABLE public.whatif_activity_catalog ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.whatif_insulin_formulations ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'whatif_activity_catalog' AND policyname = 'Authenticated users read whatif_activity_catalog') THEN
    CREATE POLICY "Authenticated users read whatif_activity_catalog"
      ON public.whatif_activity_catalog FOR SELECT TO authenticated USING (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'whatif_insulin_formulations' AND policyname = 'Authenticated users read whatif_insulin_formulations') THEN
    CREATE POLICY "Authenticated users read whatif_insulin_formulations"
      ON public.whatif_insulin_formulations FOR SELECT TO authenticated USING (true);
  END IF;
END
$$;

INSERT INTO public.whatif_activity_catalog (code, label, compendium_code, met, intensity, sort_order) VALUES
  ('light_walk', 'Light walking', '17170', 2.8, 'light', 1),
  ('brisk_walk', 'Brisk walking', '17200', 4.3, 'moderate', 2),
  ('jogging', 'Jogging', '12020', 7.0, 'vigorous', 3),
  ('cycling_leisure', 'Leisure cycling', '01015', 4.0, 'moderate', 4),
  ('cycling_vigorous', 'Vigorous cycling', '01040', 8.0, 'vigorous', 5),
  ('swimming', 'Swimming', '18310', 6.0, 'moderate', 6),
  ('resistance', 'Resistance training', '02050', 5.0, 'moderate', 7),
  ('yoga', 'Yoga / stretching', '02150', 2.5, 'light', 8),
  ('hiit', 'High-intensity interval training', '02040', 8.5, 'vigorous', 9)
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.whatif_insulin_formulations (code, label, onset_minutes, peak_minutes, duration_minutes, sort_order) VALUES
  ('rapid', 'Rapid-acting bolus (e.g. NovoRapid / Humalog)', 15, 60, 240, 1),
  ('regular', 'Short-acting regular bolus (e.g. Novolin R / Actrapid)', 30, 120, 360, 2)
ON CONFLICT (code) DO NOTHING;
