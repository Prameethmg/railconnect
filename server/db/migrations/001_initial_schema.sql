CREATE TABLE stations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  short_name TEXT NOT NULL
);

INSERT INTO stations (id, name, short_name) VALUES
  ('MAS', 'Chennai Central', 'Chennai Central'),
  ('MS', 'Chennai Egmore', 'Chennai Egmore'),
  ('TBM', 'Tambaram', 'Tambaram'),
  ('CGL', 'Chengalpattu', 'Chengalpattu'),
  ('SBC', 'KSR Bengaluru', 'Bengaluru'),
  ('MYS', 'Mysuru Junction', 'Mysuru');

CREATE TABLE train_services (
  id TEXT PRIMARY KEY,
  number TEXT NOT NULL,
  name TEXT NOT NULL,
  source_id TEXT NOT NULL REFERENCES stations(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  destination_id TEXT NOT NULL REFERENCES stations(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  departure TEXT NOT NULL,
  arrival TEXT NOT NULL,
  duration TEXT NOT NULL,
  frequency TEXT NOT NULL,
  fare INTEGER NOT NULL CHECK (fare >= 0),
  availability TEXT NOT NULL
);

INSERT INTO train_services (
  id, number, name, source_id, destination_id, departure, arrival, duration, frequency, fare, availability
) VALUES
  ('chennai-tambaram-40501', '40501', 'Chennai Beach – Tambaram EMU', 'MAS', 'TBM', '08:15', '09:12', '57 min', 'Every 15 min', 15, 'Unreserved'),
  ('chennai-tambaram-40503', '40503', 'Chennai Beach – Chengalpattu EMU', 'MAS', 'TBM', '08:32', '09:28', '56 min', 'Every 20 min', 15, 'Unreserved'),
  ('chennai-tambaram-40505', '40505', 'Chennai Beach – Tambaram EMU', 'MAS', 'TBM', '08:50', '09:47', '57 min', 'Every 15 min', 15, 'Unreserved'),
  ('egmore-chengalpattu-40521', '40521', 'Chennai Egmore – Chengalpattu EMU', 'MS', 'CGL', '08:24', '09:48', '1 hr 24 min', 'Every 30 min', 20, 'Unreserved'),
  ('bengaluru-mysuru-66501', '66501', 'Bengaluru – Mysuru MEMU', 'SBC', 'MYS', '07:45', '10:28', '2 hr 43 min', 'Selected services', 30, 'Unreserved');

CREATE TABLE bookings (
  booking_id TEXT PRIMARY KEY,
  train_id TEXT NOT NULL REFERENCES train_services(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  source_id TEXT NOT NULL REFERENCES stations(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  destination_id TEXT NOT NULL REFERENCES stations(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  journey_date TEXT NOT NULL,
  passengers INTEGER NOT NULL CHECK (passengers BETWEEN 1 AND 6),
  unit_fare INTEGER NOT NULL CHECK (unit_fare >= 0),
  total_fare INTEGER NOT NULL CHECK (total_fare >= 0),
  status TEXT NOT NULL CHECK (status IN ('payment_pending', 'paid', 'cancelled')),
  created_at TEXT NOT NULL
);

CREATE INDEX bookings_created_at_idx ON bookings (created_at);
