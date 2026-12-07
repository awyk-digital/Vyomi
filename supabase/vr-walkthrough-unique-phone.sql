-- One VR walkthrough registration per mobile number.
-- Run once in Supabase → SQL Editor (after vr-walkthrough-migration.sql).
-- If it fails with "could not create unique index", some numbers are already duplicated:
-- delete the extra rows from the admin dashboard first, then run it again.

DROP INDEX IF EXISTS public.vr_walkthrough_leads_phone_idx;
CREATE UNIQUE INDEX IF NOT EXISTS vr_walkthrough_leads_phone_key ON public.vr_walkthrough_leads (phone);

NOTIFY pgrst, 'reload schema';
