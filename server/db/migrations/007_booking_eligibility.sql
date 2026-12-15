ALTER TABLE station_qr_tokens ADD COLUMN station_only INTEGER NOT NULL DEFAULT 0;
UPDATE station_qr_tokens SET status = 'revoked' WHERE status = 'active';
ALTER TABLE booking_sessions ADD COLUMN eligibility TEXT NOT NULL DEFAULT 'route'
  CHECK (eligibility IN ('route', 'station', 'location'));
UPDATE booking_sessions SET status = 'revoked'
WHERE status = 'active' AND channel_identity_id IS NULL;
