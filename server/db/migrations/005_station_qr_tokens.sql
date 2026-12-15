CREATE TABLE station_qr_tokens (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  source_station_code TEXT NOT NULL REFERENCES stations(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  destination_station_code TEXT NOT NULL REFERENCES stations(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active', 'expired', 'revoked')),
  CHECK (source_station_code <> destination_station_code)
);

CREATE INDEX station_qr_tokens_source_status_expiry_idx
  ON station_qr_tokens (source_station_code, status, expires_at);
CREATE INDEX station_qr_tokens_destination_idx
  ON station_qr_tokens (destination_station_code);
