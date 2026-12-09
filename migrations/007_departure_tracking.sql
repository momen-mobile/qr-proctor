ALTER TABLE attendance_records
  ADD COLUMN IF NOT EXISTS departure_status TEXT NOT NULL DEFAULT 'NOT_DEPARTED',
  ADD COLUMN IF NOT EXISTS departure_timestamp TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS departure_by_user_id INTEGER REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS departure_by_senior_id INTEGER REFERENCES senior_proctors(id);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'attendance_records_departure_status_check'
  ) THEN
    ALTER TABLE attendance_records
      ADD CONSTRAINT attendance_records_departure_status_check
      CHECK (departure_status IN ('NOT_DEPARTED', 'DEPARTED'));
  END IF;
END $$;
