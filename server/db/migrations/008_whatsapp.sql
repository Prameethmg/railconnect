CREATE TABLE whatsapp_links (
  token_hash TEXT PRIMARY KEY,
  recipient TEXT NOT NULL,
  language TEXT NOT NULL CHECK(language IN ('en','hi','kn')),
  expires_at TEXT NOT NULL,
  booking_id TEXT UNIQUE REFERENCES bookings(booking_id)
);
CREATE INDEX whatsapp_link_expiry ON whatsapp_links(expires_at);
