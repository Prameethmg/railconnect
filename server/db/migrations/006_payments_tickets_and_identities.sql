CREATE TABLE users (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE channel_identities (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON UPDATE CASCADE ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK (channel IN ('arattai')),
  provider_user_id TEXT NOT NULL,
  verified_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (channel, provider_user_id)
);

CREATE INDEX channel_identities_user_idx ON channel_identities (user_id);

ALTER TABLE bookings ADD COLUMN user_id TEXT REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT;
ALTER TABLE bookings ADD COLUMN channel_identity_id TEXT
  REFERENCES channel_identities(id) ON UPDATE CASCADE ON DELETE SET NULL;

INSERT INTO users (id, created_at, updated_at)
SELECT 'usr-' || booking_id, created_at, created_at
FROM bookings;

UPDATE bookings
SET user_id = 'usr-' || booking_id
WHERE user_id IS NULL;

CREATE TABLE booking_sessions_v2 (
  session_id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  booking_id TEXT REFERENCES bookings(booking_id) ON UPDATE CASCADE ON DELETE SET NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  channel_identity_id TEXT REFERENCES channel_identities(id) ON UPDATE CASCADE ON DELETE SET NULL,
  source_id TEXT NOT NULL REFERENCES stations(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  destination_id TEXT NOT NULL REFERENCES stations(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active', 'revoked')),
  CHECK (source_id <> destination_id)
);

INSERT INTO booking_sessions_v2 (
  session_id, token_hash, booking_id, user_id, channel_identity_id,
  source_id, destination_id, created_at, expires_at, status
)
SELECT
  'legacy-' || substr(session.token_hash, 1, 24),
  session.token_hash,
  session.booking_id,
  booking.user_id,
  booking.channel_identity_id,
  booking.source_id,
  booking.destination_id,
  session.created_at,
  session.expires_at,
  'active'
FROM booking_sessions AS session
JOIN bookings AS booking ON booking.booking_id = session.booking_id;

DROP TABLE booking_sessions;
ALTER TABLE booking_sessions_v2 RENAME TO booking_sessions;

CREATE INDEX booking_sessions_booking_expiry_idx
  ON booking_sessions (booking_id, expires_at);
CREATE INDEX booking_sessions_user_expiry_idx
  ON booking_sessions (user_id, expires_at);
CREATE INDEX booking_sessions_route_expiry_idx
  ON booking_sessions (source_id, destination_id, expires_at);

CREATE TABLE payments (
  payment_id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL REFERENCES bookings(booking_id) ON UPDATE CASCADE ON DELETE RESTRICT,
  provider TEXT NOT NULL CHECK (provider IN ('mock', 'razorpay')),
  provider_order_id TEXT NOT NULL UNIQUE,
  provider_payment_id TEXT,
  idempotency_key TEXT NOT NULL UNIQUE,
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  currency TEXT NOT NULL CHECK (currency = 'INR'),
  status TEXT NOT NULL CHECK (status IN ('created', 'pending', 'succeeded', 'failed', 'cancelled')),
  failure_code TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  verified_at TEXT,
  UNIQUE (provider, provider_payment_id)
);

CREATE INDEX payments_booking_created_idx ON payments (booking_id, created_at DESC);
CREATE INDEX payments_status_updated_idx ON payments (status, updated_at);
CREATE UNIQUE INDEX payments_one_open_order_per_booking_idx
  ON payments (booking_id)
  WHERE status IN ('created', 'pending');

CREATE TABLE tickets (
  ticket_id TEXT PRIMARY KEY,
  reference_number TEXT NOT NULL UNIQUE,
  booking_id TEXT NOT NULL UNIQUE REFERENCES bookings(booking_id) ON UPDATE CASCADE ON DELETE RESTRICT,
  payment_id TEXT NOT NULL UNIQUE REFERENCES payments(payment_id) ON UPDATE CASCADE ON DELETE RESTRICT,
  qr_identifier TEXT NOT NULL UNIQUE,
  issued_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX tickets_issued_at_idx ON tickets (issued_at DESC);

CREATE TABLE notification_outbox (
  outbox_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL CHECK (event_type = 'ticket.issued'),
  booking_id TEXT NOT NULL REFERENCES bookings(booking_id) ON UPDATE CASCADE ON DELETE RESTRICT,
  ticket_id TEXT NOT NULL UNIQUE REFERENCES tickets(ticket_id) ON UPDATE CASCADE ON DELETE RESTRICT,
  channel_identity_id TEXT REFERENCES channel_identities(id) ON UPDATE CASCADE ON DELETE SET NULL,
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'processing', 'delivered', 'failed')),
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  available_at TEXT NOT NULL,
  lease_token_hash TEXT,
  lease_expires_at TEXT,
  last_error TEXT,
  created_at TEXT NOT NULL,
  delivered_at TEXT
);

CREATE INDEX notification_outbox_pending_idx
  ON notification_outbox (status, available_at, created_at);
CREATE INDEX notification_outbox_lease_idx
  ON notification_outbox (status, lease_expires_at);
CREATE INDEX notification_outbox_identity_idx
  ON notification_outbox (channel_identity_id, status);

CREATE TABLE webhook_events (
  webhook_event_id TEXT PRIMARY KEY,
  provider TEXT NOT NULL CHECK (provider IN ('mock', 'razorpay')),
  provider_event_id TEXT NOT NULL,
  payment_id TEXT REFERENCES payments(payment_id) ON UPDATE CASCADE ON DELETE SET NULL,
  event_type TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  processing_status TEXT NOT NULL CHECK (processing_status IN ('processed', 'ignored', 'failed')),
  received_at TEXT NOT NULL,
  processed_at TEXT,
  UNIQUE (provider, provider_event_id)
);

CREATE INDEX webhook_events_payment_idx ON webhook_events (payment_id, received_at);
