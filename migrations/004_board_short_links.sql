-- 004_board_short_links.sql
-- Short, unguessable HMAC-derived codes for compact, instant-scan QR codes.

CREATE TABLE IF NOT EXISTS public.board_short_links (
  code TEXT PRIMARY KEY,
  senior_proctor_id INTEGER NOT NULL REFERENCES public.senior_proctors(id) ON DELETE CASCADE,
  session_id INTEGER REFERENCES public.examination_sessions(id) ON DELETE SET NULL,
  sheet_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_board_short_links_senior
  ON public.board_short_links(senior_proctor_id);
