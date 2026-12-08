-- 003_head_and_co_senior.sql
-- Additive, nullable, backward-compatible changes only.
-- Safe to run on a live database: no existing row is updated, no column is dropped
-- or renamed, and no current query references the new columns.

BEGIN;

-- Durable link from a building to the senior proctor who heads it.
-- ON DELETE SET NULL so removing a senior never blocks on a building.
ALTER TABLE public.buildings
  ADD COLUMN IF NOT EXISTS head_senior_proctor_id integer
  REFERENCES public.senior_proctors(id) ON DELETE SET NULL;

-- Co-senior flag. A co-senior sits under a senior and sees what that senior
-- assigns to him. NULL or FALSE both mean "not a co-senior".
ALTER TABLE public.senior_proctors
  ADD COLUMN IF NOT EXISTS is_co_senior boolean DEFAULT false;

-- Who a co-senior reports to (self reference).
ALTER TABLE public.senior_proctors
  ADD COLUMN IF NOT EXISTS reports_to_senior_proctor_id integer
  REFERENCES public.senior_proctors(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_buildings_head_senior
  ON public.buildings(head_senior_proctor_id);

CREATE INDEX IF NOT EXISTS idx_senior_proctors_reports_to
  ON public.senior_proctors(reports_to_senior_proctor_id);

COMMIT;
