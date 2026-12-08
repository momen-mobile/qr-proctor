-- 006_rounds_2027.sql
-- Seeds the 6 upcoming 2027 exam rounds alongside December 2026.

UPDATE public.examinations
SET round_label = COALESCE(NULLIF(round_label, ''), 'December 2026 (Current Round)')
WHERE code = 'EST-DEC-2026';

INSERT INTO public.examinations (code, name, round_label, start_date, end_date, status)
VALUES
  ('EST-FEB-2027', 'Round 1 — February 2027', 'Round 1 — February 2027', '2027-02-12', '2027-02-13', 'PLANNED'),
  ('EST-APR-2027', 'Round 2 — April 2027',    'Round 2 — April 2027',    '2027-04-09', '2027-04-10', 'PLANNED'),
  ('EST-JUN-2027', 'Round 3 — June 2027',     'Round 3 — June 2027',     '2027-06-11', '2027-06-12', 'PLANNED'),
  ('EST-AUG-2027', 'Round 4 — August 2027',   'Round 4 — August 2027',   '2027-08-13', '2027-08-14', 'PLANNED'),
  ('EST-OCT-2027', 'Round 5 — October 2027',  'Round 5 — October 2027',  '2027-10-08', '2027-10-09', 'PLANNED'),
  ('EST-DEC-2027', 'Round 6 — December 2027', 'Round 6 — December 2027', '2027-12-10', '2027-12-11', 'PLANNED')
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name,
  round_label = EXCLUDED.round_label;
