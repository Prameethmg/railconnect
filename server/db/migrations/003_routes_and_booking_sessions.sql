INSERT OR IGNORE INTO stations (id, name, short_name) VALUES
  ('KGI', 'Kengeri', 'Kengeri'),
  ('MAD', 'Maddur', 'Maddur'),
  ('MYA', 'Mandya', 'Mandya');

CREATE TABLE routes (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES stations(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  destination_id TEXT NOT NULL REFERENCES stations(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CHECK (source_id <> destination_id),
  UNIQUE (source_id, destination_id)
);

CREATE TABLE train_route_fares (
  train_id TEXT NOT NULL REFERENCES trains(id) ON UPDATE CASCADE ON DELETE CASCADE,
  route_id TEXT NOT NULL REFERENCES routes(id) ON UPDATE CASCADE ON DELETE CASCADE,
  duration_minutes INTEGER NOT NULL CHECK (duration_minutes > 0),
  class_name TEXT NOT NULL,
  adult_base_fare_paise INTEGER NOT NULL CHECK (adult_base_fare_paise >= 0),
  child_base_fare_paise INTEGER NOT NULL CHECK (child_base_fare_paise >= 0),
  surcharge_paise INTEGER NOT NULL CHECK (surcharge_paise >= 0),
  min_adults INTEGER NOT NULL CHECK (min_adults >= 1),
  max_passengers INTEGER NOT NULL CHECK (max_passengers >= min_adults),
  rule_description TEXT NOT NULL,
  is_demo INTEGER NOT NULL CHECK (is_demo IN (0, 1)),
  PRIMARY KEY (train_id, route_id)
);

CREATE TABLE booking_sessions (
  token_hash TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL REFERENCES bookings(booking_id) ON UPDATE CASCADE ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE INDEX routes_source_destination_idx ON routes (source_id, destination_id);
CREATE INDEX train_route_fares_route_idx ON train_route_fares (route_id, train_id);
CREATE INDEX booking_sessions_booking_expiry_idx ON booking_sessions (booking_id, expires_at);

INSERT OR IGNORE INTO routes (id, source_id, destination_id)
VALUES ('SBC-MYS', 'SBC', 'MYS');

INSERT OR IGNORE INTO train_route_fares (
  train_id, route_id, duration_minutes, class_name, adult_base_fare_paise,
  child_base_fare_paise, surcharge_paise, min_adults, max_passengers,
  rule_description, is_demo
)
SELECT
  fare.train_id, 'SBC-MYS', 163, fare.class_name, fare.adult_base_fare_paise,
  fare.child_base_fare_paise, fare.surcharge_paise, fare.min_adults,
  fare.max_passengers, fare.rule_description, fare.is_demo
FROM fare_rules AS fare
WHERE fare.train_id = 'bengaluru-mysuru-66501';
