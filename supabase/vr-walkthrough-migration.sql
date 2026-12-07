-- VR walkthrough interest form (QR code → public form → admin dashboard)
-- Run once in Supabase → SQL Editor.

CREATE TABLE IF NOT EXISTS public.vr_walkthrough_leads (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name       TEXT NOT NULL,
  phone           TEXT NOT NULL,
  email           TEXT,
  age_group       TEXT,
  gender          TEXT,
  preferred_date  DATE,
  preferred_time  TEXT,
  interested_plan TEXT,
  fitness_goal    TEXT,
  heard_from      TEXT,
  message         TEXT,
  consent         BOOLEAN NOT NULL DEFAULT false,
  status          TEXT NOT NULL DEFAULT 'NEW'
                  CHECK (status IN ('NEW', 'CONTACTED', 'COMPLETED', 'NOT_INTERESTED')),
  staff_notes     TEXT,
  source          TEXT NOT NULL DEFAULT 'qr',
  user_agent      TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS vr_walkthrough_leads_created_idx ON public.vr_walkthrough_leads (created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS vr_walkthrough_leads_phone_key ON public.vr_walkthrough_leads (phone);
CREATE INDEX IF NOT EXISTS vr_walkthrough_leads_status_idx  ON public.vr_walkthrough_leads (status);

-- Only the server (service role) reads or writes this table; the public form goes through the API.
ALTER TABLE public.vr_walkthrough_leads ENABLE ROW LEVEL SECURITY;

NOTIFY pgrst, 'reload schema';
