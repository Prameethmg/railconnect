// Checks and prices one complete booking. The portal page uses it for its live fare, the server for the real thing.
import {
  DROPS, STATIONS, VEHICLES, fareOf, findTrains, planRide,
  type Ride, type Station, type Train,
} from "./data.ts";

export type Trip = { src: Station; dst: Station; adults: number; children: number };
export type Booking = Trip & { train: Train; railFare: number; ride?: Ride };

export const has = <T extends object>(obj: T, key: unknown): key is keyof T => typeof key === "string" && Object.hasOwn(obj, key);
export const oneOf = <T extends string>(list: readonly T[], v: unknown): v is T => list.includes(v as T);
export const int = (v: unknown, min: number, max: number) => {
  const n = Number(v);
  return v !== "" && Number.isInteger(n) && n >= min && n <= max ? n : undefined;
};

export const totalOf = (b: Booking) => b.railFare + (b.ride?.fare ?? 0);

export function withTrain(trip: Trip, train: Train): Booking {
  const { adult, child } = fareOf(train);
  return { ...trip, train, railFare: adult * trip.adults + child * trip.children };
}

/** Undefined if anything is missing or not valid. An empty vehicle means no transport. */
export function toBooking(d: Record<string, unknown>): Booking | undefined {
  const adults = int(d.adults, 1, 6), children = int(d.children, 0, 6);
  if (!has(STATIONS, d.src) || !has(STATIONS, d.dst) || adults === undefined || children === undefined) return;
  const train = findTrains(d.src, d.dst).find((x) => x.number === d.train);
  if (!train) return;
  const b = withTrain({ src: d.src, dst: d.dst, adults, children }, train);
  if (d.vehicle === "") return b;
  if (!has(VEHICLES, d.vehicle) || !has(DROPS, d.drop) || !oneOf(["shared", "individual"], d.type)) return;
  const pax = int(d.pax, 1, VEHICLES[d.vehicle].seats);
  return pax === undefined ? undefined : { ...b, ride: planRide(d.vehicle, d.drop, pax, d.type === "shared") };
}
