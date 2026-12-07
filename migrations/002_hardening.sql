-- Hardening migration for the EST Smart Proctor Attendance System.
-- Safe to run more than once.

ALTER TABLE qr_tokens ADD COLUMN IF NOT EXISTS token_text TEXT;

CREATE TABLE IF NOT EXISTS qr_token_scans (
    id SERIAL PRIMARY KEY,
    jti TEXT NOT NULL REFERENCES qr_tokens(jti) ON DELETE CASCADE,
    proctor_id INTEGER NOT NULL REFERENCES proctors(id) ON DELETE CASCADE,
    scanned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (jti, proctor_id)
);

CREATE INDEX IF NOT EXISTS idx_qr_token_scans_jti ON qr_token_scans(jti);
CREATE INDEX IF NOT EXISTS idx_sessions_token ON user_sessions(session_token);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON user_sessions(expires_at);
CREATE INDEX IF NOT EXISTS idx_proctor_assignments_session_room ON proctor_assignments(session_id, room_id, status);
CREATE INDEX IF NOT EXISTS idx_proctor_assignments_proctor ON proctor_assignments(session_id, proctor_id, status);
CREATE INDEX IF NOT EXISTS idx_attendance_records_att_session ON attendance_records(attendance_session_id);
CREATE INDEX IF NOT EXISTS idx_attendance_records_session ON attendance_records(session_id, room_id);
CREATE INDEX IF NOT EXISTS idx_qr_tokens_attendance ON qr_tokens(attendance_session_id, is_revoked);
CREATE INDEX IF NOT EXISTS idx_replacement_requests_status ON replacement_requests(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC);

-- A replacement request may only be resolved once by the approval endpoint.
UPDATE replacement_requests
SET status = 'PENDING'
WHERE status IS NULL;
