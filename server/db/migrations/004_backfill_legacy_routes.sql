INSERT OR IGNORE INTO routes (id, source_id, destination_id)
SELECT
  origin.station_id || '-' || destination.station_id,
  origin.station_id,
  destination.station_id
FROM train_stops AS origin
JOIN train_stops AS destination
  ON destination.train_id = origin.train_id
  AND origin.stop_order < destination.stop_order;

INSERT OR IGNORE INTO train_route_fares (
  train_id, route_id, duration_minutes, class_name, adult_base_fare_paise,
  child_base_fare_paise, surcharge_paise, min_adults, max_passengers,
  rule_description, is_demo
)
SELECT
  origin.train_id,
  origin.station_id || '-' || destination.station_id,
  CAST((
    strftime('%s', '2000-01-01 ' || destination.arrival) -
    strftime('%s', '2000-01-01 ' || origin.departure)
  ) / 60 AS INTEGER),
  fare.class_name,
  fare.adult_base_fare_paise,
  fare.child_base_fare_paise,
  fare.surcharge_paise,
  fare.min_adults,
  fare.max_passengers,
  fare.rule_description,
  fare.is_demo
FROM train_stops AS origin
JOIN train_stops AS destination
  ON destination.train_id = origin.train_id
  AND origin.stop_order < destination.stop_order
JOIN fare_rules AS fare ON fare.train_id = origin.train_id
WHERE origin.departure IS NOT NULL
  AND destination.arrival IS NOT NULL;
