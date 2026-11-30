-- v3.3.93: Update history is private to each authenticated owner.
BEGIN;
CREATE TABLE IF NOT EXISTS public.update_histories (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 game_version_id uuid NOT NULL REFERENCES public.game_versions(id),
 game_version_name text NOT NULL DEFAULT '',
 created_at timestamptz NOT NULL DEFAULT now(),
 previous_saved_at timestamptz,
 source text NOT NULL CHECK (source IN ('sync','manual')),
 official_before numeric, official_after numeric,
 psr_before numeric NOT NULL DEFAULT 0, psr_after numeric NOT NULL DEFAULT 0,
 changed_count integer NOT NULL DEFAULT 0,
 before_snapshot jsonb NOT NULL DEFAULT '[]'::jsonb,
 after_snapshot jsonb NOT NULL DEFAULT '[]'::jsonb,
 changes jsonb NOT NULL DEFAULT '[]'::jsonb
);
CREATE INDEX IF NOT EXISTS update_histories_owner_version_date_idx
 ON public.update_histories(user_id,game_version_id,created_at DESC);
ALTER TABLE public.update_histories ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.update_histories FROM anon;
GRANT SELECT,INSERT ON public.update_histories TO authenticated;
DROP POLICY IF EXISTS update_histories_select_self ON public.update_histories;
CREATE POLICY update_histories_select_self ON public.update_histories FOR SELECT TO authenticated USING (user_id=(SELECT auth.uid()));
DROP POLICY IF EXISTS update_histories_insert_self ON public.update_histories;
CREATE POLICY update_histories_insert_self ON public.update_histories FOR INSERT TO authenticated WITH CHECK (user_id=(SELECT auth.uid()));
COMMIT;
