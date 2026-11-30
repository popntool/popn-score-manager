-- v3.3.97: Allow only the logged-in owner to delete their saved update history.
-- Does not alter existing scores, history snapshots, or other tables.
BEGIN;
GRANT DELETE ON TABLE public.update_histories TO authenticated;
DROP POLICY IF EXISTS update_histories_delete_self ON public.update_histories;
CREATE POLICY update_histories_delete_self ON public.update_histories
 FOR DELETE TO authenticated USING (user_id = (SELECT auth.uid()));
COMMIT;
