CREATE TABLE trains (
  id TEXT PRIMARY KEY,
  number TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('Passenger/MEMU', 'Mail/Express', 'Superfast')),
  departure TEXT NOT NULL,
  arrival TEXT NOT NULL,
  duration TEXT NOT NULL,
  frequency TEXT NOT NULL,
  unreserved_eligible INTEGER NOT NULL CHECK (unreserved_eligible IN (0, 1)),
  is_demo INTEGER NOT NULL CHECK (is_demo IN (0, 1)),
  data_source TEXT NOT NULL
);

INSERT INTO trains (
  id, number, name, category, departure, arrival, duration, frequency,
  unreserved_eligible, is_demo, data_source
)
SELECT
  id, number, name, 'Passenger/MEMU', departure, arrival, duration, frequency,
  1, 1, 'RailConnect fictional demonstration data'
FROM train_services;

CREATE TABLE train_stops (
  train_id TEXT NOT NULL REFERENCES trains(id) ON UPDATE CASCADE ON DELETE CASCADE,
  stop_order INTEGER NOT NULL CHECK (stop_order > 0),
  station_id TEXT NOT NULL REFERENCES stations(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  arrival TEXT,
  departure TEXT,
  PRIMARY KEY (train_id, stop_order),
  UNIQUE (train_id, station_id)
);

INSERT INTO train_stops (train_id, stop_order, station_id, arrival, departure)
SELECT id, 1, source_id, NULL, departure FROM train_services;

INSERT INTO train_stops (train_id, stop_order, station_id, arrival, departure)
SELECT id, 2, destination_id, arrival, NULL FROM train_services;

CREATE TABLE fare_rules (
  train_id TEXT PRIMARY KEY REFERENCES trains(id) ON UPDATE CASCADE ON DELETE CASCADE,
  class_name TEXT NOT NULL,
  adult_base_fare_paise INTEGER NOT NULL CHECK (adult_base_fare_paise >= 0),
  child_base_fare_paise INTEGER NOT NULL CHECK (child_base_fare_paise >= 0),
  surcharge_paise INTEGER NOT NULL CHECK (surcharge_paise >= 0),
  min_adults INTEGER NOT NULL CHECK (min_adults >= 1),
  max_passengers INTEGER NOT NULL CHECK (max_passengers >= min_adults),
  rule_description TEXT NOT NULL,
  is_demo INTEGER NOT NULL CHECK (is_demo IN (0, 1))
);

INSERT INTO fare_rules (
  train_id, class_name, adult_base_fare_paise, child_base_fare_paise,
  surcharge_paise, min_adults, max_passengers, rule_description, is_demo
)
SELECT
  id, 'Second Class — Unreserved', fare * 100, fare * 50, 0, 1, 6,
  'Legacy fictional demo fare; replace with authorised fare rules.', 1
FROM train_services;

CREATE TABLE bookings_v2 (
  booking_id TEXT PRIMARY KEY,
  train_id TEXT NOT NULL REFERENCES trains(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  source_id TEXT NOT NULL REFERENCES stations(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  destination_id TEXT NOT NULL REFERENCES stations(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  journey_date TEXT NOT NULL,
  adult_count INTEGER NOT NULL CHECK (adult_count >= 1),
  child_count INTEGER NOT NULL CHECK (child_count >= 0),
  base_fare_paise INTEGER NOT NULL CHECK (base_fare_paise >= 0),
  surcharge_paise INTEGER NOT NULL CHECK (surcharge_paise >= 0),
  total_fare_paise INTEGER NOT NULL CHECK (total_fare_paise >= 0),
  class_name TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('payment_pending', 'paid', 'cancelled')),
  created_at TEXT NOT NULL
);

INSERT INTO bookings_v2 (
  booking_id, train_id, source_id, destination_id, journey_date,
  adult_count, child_count, base_fare_paise, surcharge_paise,
  total_fare_paise, class_name, status, created_at
)
SELECT
  booking_id, train_id, source_id, destination_id, journey_date,
  passengers, 0, total_fare * 100, 0, total_fare * 100,
  'Second Class — Unreserved', status, created_at
FROM bookings;

DROP TABLE bookings;
DROP TABLE train_services;
ALTER TABLE bookings_v2 RENAME TO bookings;

CREATE INDEX bookings_created_at_idx ON bookings (created_at);
CREATE INDEX train_stops_station_idx ON train_stops (station_id, train_id);
