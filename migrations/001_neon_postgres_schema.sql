CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    full_name TEXT NOT NULL,
    email TEXT,
    mobile_normalized TEXT,
    role TEXT NOT NULL CHECK (role IN ('ADMIN', 'SENIOR')),
    password_hash TEXT NOT NULL,
    password_salt TEXT NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_sessions (
    session_token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    csrf_token TEXT NOT NULL,
    ip_address TEXT,
    user_agent TEXT,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS proctors (
    id SERIAL PRIMARY KEY,
    employee_id TEXT UNIQUE,
    full_name TEXT NOT NULL,
    normalized_name TEXT NOT NULL,
    mobile_raw TEXT,
    mobile_normalized TEXT,
    mobile_secondary TEXT,
    mobile_status TEXT NOT NULL DEFAULT 'VALID' CHECK (mobile_status IN ('VALID', 'MISSING', 'INVALID')),
    default_role_type TEXT NOT NULL DEFAULT 'Proctor',
    affiliation_type TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS senior_proctors (
    id SERIAL PRIMARY KEY,
    user_id INTEGER UNIQUE REFERENCES users(id) ON DELETE SET NULL,
    employee_id TEXT UNIQUE,
    full_name TEXT NOT NULL,
    normalized_name TEXT NOT NULL,
    mobile_normalized TEXT,
    is_head_of_building BOOLEAN NOT NULL DEFAULT FALSE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS buildings (
    id SERIAL PRIMARY KEY,
    code TEXT UNIQUE,
    name TEXT NOT NULL UNIQUE,
    governorate TEXT,
    head_of_building_name TEXT,
    head_of_building_mobile TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS rooms (
    id SERIAL PRIMARY KEY,
    building_id INTEGER NOT NULL REFERENCES buildings(id) ON DELETE CASCADE,
    room_number TEXT NOT NULL,
    floor_label TEXT NOT NULL DEFAULT '',
    room_category TEXT NOT NULL DEFAULT 'EXAM_ROOM',
    capacity INTEGER,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(building_id, room_number, floor_label)
);

CREATE TABLE IF NOT EXISTS examinations (
    id SERIAL PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    round_label TEXT,
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    status TEXT NOT NULL DEFAULT 'ACTIVE',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS examination_sessions (
    id SERIAL PRIMARY KEY,
    examination_id INTEGER NOT NULL REFERENCES examinations(id) ON DELETE CASCADE,
    session_code TEXT NOT NULL,
    session_name TEXT NOT NULL,
    exam_date DATE NOT NULL,
    est_type TEXT NOT NULL,
    start_time TEXT,
    end_time TEXT,
    status TEXT NOT NULL DEFAULT 'SCHEDULED',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(examination_id, exam_date, session_code)
);

CREATE TABLE IF NOT EXISTS senior_room_assignments (
    id SERIAL PRIMARY KEY,
    session_id INTEGER NOT NULL REFERENCES examination_sessions(id) ON DELETE CASCADE,
    building_id INTEGER NOT NULL REFERENCES buildings(id) ON DELETE CASCADE,
    room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    senior_proctor_id INTEGER NOT NULL REFERENCES senior_proctors(id) ON DELETE CASCADE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    assigned_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    revoked_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS proctor_assignments (
    id SERIAL PRIMARY KEY,
    session_id INTEGER NOT NULL REFERENCES examination_sessions(id) ON DELETE CASCADE,
    building_id INTEGER NOT NULL REFERENCES buildings(id) ON DELETE CASCADE,
    room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    proctor_id INTEGER NOT NULL REFERENCES proctors(id) ON DELETE CASCADE,
    senior_proctor_id INTEGER REFERENCES senior_proctors(id) ON DELETE SET NULL,
    role_in_room TEXT NOT NULL DEFAULT 'Proctor',
    affiliation_type TEXT,
    source_file TEXT,
    source_sheet TEXT,
    source_row_json JSONB,
    status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'REASSIGNED', 'REPLACED', 'REMOVED')),
    change_reason TEXT,
    replaced_by_proctor_id INTEGER REFERENCES proctors(id) ON DELETE SET NULL,
    created_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ended_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS attendance_sessions (
    id SERIAL PRIMARY KEY,
    session_id INTEGER NOT NULL REFERENCES examination_sessions(id) ON DELETE CASCADE,
    building_id INTEGER NOT NULL REFERENCES buildings(id) ON DELETE CASCADE,
    room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    senior_proctor_id INTEGER NOT NULL REFERENCES senior_proctors(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CLOSED')),
    qr_rotation_seconds INTEGER NOT NULL DEFAULT 45,
    opened_by_user_id INTEGER NOT NULL REFERENCES users(id),
    opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    closed_by_user_id INTEGER REFERENCES users(id),
    closed_at TIMESTAMPTZ,
    closing_notes TEXT,
    UNIQUE(session_id, room_id)
);

CREATE TABLE IF NOT EXISTS qr_tokens (
    jti TEXT PRIMARY KEY,
    attendance_session_id INTEGER NOT NULL REFERENCES attendance_sessions(id) ON DELETE CASCADE,
    session_id INTEGER NOT NULL REFERENCES examination_sessions(id) ON DELETE CASCADE,
    room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    issued_by_user_id INTEGER NOT NULL REFERENCES users(id),
    issued_at TIMESTAMPTZ NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    is_revoked BOOLEAN NOT NULL DEFAULT FALSE,
    scan_count INTEGER NOT NULL DEFAULT 0,
    last_scanned_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS attendance_records (
    id SERIAL PRIMARY KEY,
    attendance_session_id INTEGER NOT NULL REFERENCES attendance_sessions(id) ON DELETE CASCADE,
    session_id INTEGER NOT NULL REFERENCES examination_sessions(id) ON DELETE CASCADE,
    building_id INTEGER NOT NULL REFERENCES buildings(id) ON DELETE CASCADE,
    room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    proctor_id INTEGER NOT NULL REFERENCES proctors(id) ON DELETE CASCADE,
    assignment_id INTEGER NOT NULL REFERENCES proctor_assignments(id),
    status TEXT NOT NULL DEFAULT 'PENDING_APPROVAL' CHECK (
        status IN ('PENDING_APPROVAL', 'PRESENT_APPROVED', 'REJECTED', 'ABSENT', 'MANUALLY_ADDED_APPROVED')
    ),
    approval_method TEXT NOT NULL DEFAULT 'QR_SELF_CHECKIN',
    qr_jti_used TEXT,
    request_timestamp TIMESTAMPTZ,
    request_ip TEXT,
    request_user_agent TEXT,
    idempotency_key TEXT UNIQUE,
    approved_by_user_id INTEGER REFERENCES users(id),
    approving_senior_id INTEGER REFERENCES senior_proctors(id),
    approval_timestamp TIMESTAMPTZ,
    rejection_reason TEXT,
    manual_entry_reason TEXT,
    senior_notes TEXT,
    is_locked BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(session_id, proctor_id)
);

CREATE TABLE IF NOT EXISTS replacement_requests (
    id SERIAL PRIMARY KEY,
    session_id INTEGER NOT NULL REFERENCES examination_sessions(id) ON DELETE CASCADE,
    building_id INTEGER NOT NULL REFERENCES buildings(id) ON DELETE CASCADE,
    room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    missing_proctor_id INTEGER NOT NULL REFERENCES proctors(id),
    missing_assignment_id INTEGER NOT NULL REFERENCES proctor_assignments(id),
    requested_by_user_id INTEGER NOT NULL REFERENCES users(id),
    requested_by_senior_id INTEGER REFERENCES senior_proctors(id),
    reason TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'PENDING',
    replacement_proctor_id INTEGER REFERENCES proctors(id),
    new_assignment_id INTEGER REFERENCES proctor_assignments(id),
    resolved_by_user_id INTEGER REFERENCES users(id),
    resolution_notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    resolved_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS import_batches (
    id SERIAL PRIMARY KEY,
    filename TEXT NOT NULL,
    examination_id INTEGER REFERENCES examinations(id),
    uploaded_by_user_id INTEGER NOT NULL REFERENCES users(id),
    status TEXT NOT NULL DEFAULT 'PREVIEW',
    total_rows INTEGER NOT NULL DEFAULT 0,
    valid_rows INTEGER NOT NULL DEFAULT 0,
    duplicate_rows INTEGER NOT NULL DEFAULT 0,
    warning_rows INTEGER NOT NULL DEFAULT 0,
    error_rows INTEGER NOT NULL DEFAULT 0,
    summary_json JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    confirmed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS audit_logs (
    id SERIAL PRIMARY KEY,
    actor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    actor_role TEXT NOT NULL,
    action_type TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT,
    details_json JSONB,
    ip_address TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
