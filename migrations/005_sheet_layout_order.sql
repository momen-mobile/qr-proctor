-- 005_sheet_layout_order.sql
-- Preserves exact sheet tab order, row order, and center subtitle for paper register printing.

ALTER TABLE public.proctor_assignments
  ADD COLUMN IF NOT EXISTS sheet_order INTEGER NOT NULL DEFAULT 0;

ALTER TABLE public.proctor_assignments
  ADD COLUMN IF NOT EXISTS row_order INTEGER NOT NULL DEFAULT 0;

ALTER TABLE public.proctor_assignments
  ADD COLUMN IF NOT EXISTS center_subtitle TEXT;

CREATE INDEX IF NOT EXISTS idx_pa_sheet_order
  ON public.proctor_assignments(building_id, session_id, sheet_order, row_order);
