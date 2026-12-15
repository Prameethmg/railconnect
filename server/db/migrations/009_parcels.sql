CREATE TABLE parcel_messaging_sessions (
  token_hash TEXT PRIMARY KEY,
  session_id TEXT NOT NULL UNIQUE,
  recipient TEXT NOT NULL,
  language TEXT NOT NULL CHECK (language IN ('en','hi','kn')),
  expires_at TEXT NOT NULL
);

CREATE TABLE parcel_bookings (
  id TEXT PRIMARY KEY,
  access_hash TEXT NOT NULL,
  messaging_recipient TEXT,
  messaging_session_id TEXT UNIQUE,
  language TEXT NOT NULL CHECK (language IN ('en','hi','kn')),
  source_id TEXT NOT NULL REFERENCES stations(id),
  destination_id TEXT NOT NULL REFERENCES stations(id),
  mode TEXT NOT NULL CHECK (mode IN ('door-door','door-station','station-door','station-station')),
  details_json TEXT NOT NULL,
  quote_json TEXT NOT NULL,
  payment_status TEXT NOT NULL CHECK (payment_status IN ('pending','failed','cancelled','succeeded')),
  receipt_id TEXT UNIQUE,
  created_at TEXT NOT NULL
);

CREATE INDEX parcel_owner ON parcel_bookings(messaging_recipient, id);

CREATE TABLE parcel_tracking_events (
  parcel_id TEXT NOT NULL REFERENCES parcel_bookings(id),
  sequence INTEGER NOT NULL,
  stage TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  PRIMARY KEY(parcel_id, sequence)
);
