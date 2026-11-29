-- Allow authenticated users (patients, doctors, admins) to search the shared
-- food_composition reference catalog directly via Supabase RLS (fixes Issue 2).
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'food_composition'
      AND policyname = 'Authenticated users can read food_composition'
  ) THEN
    CREATE POLICY "Authenticated users can read food_composition"
      ON public.food_composition
      FOR SELECT
      TO authenticated
      USING (true);
  END IF;
END
$$;
