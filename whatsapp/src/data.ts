// All railway and transport data here is fictional demo data.
export const LANGS = ["en", "kn", "hi"] as const;
export type Lang = (typeof LANGS)[number];
type Text = Record<Lang, string>;

export const STATIONS = {
  SBC: { en: "Bengaluru City (SBC)", kn: "ಬೆಂಗಳೂರು ನಗರ (SBC)", hi: "बेंगलुरु सिटी (SBC)" },
  MYS: { en: "Mysuru (MYS)", kn: "ಮೈಸೂರು (MYS)", hi: "मैसूरु (MYS)" },
  MAS: { en: "Chennai Central (MAS)", kn: "ಚೆನ್ನೈ ಸೆಂಟ್ರಲ್ (MAS)", hi: "चेन्नई सेंट्रल (MAS)" },
  MYA: { en: "Mandya (MYA)", kn: "ಮಂಡ್ಯ (MYA)", hi: "मंड्या (MYA)" },
  KPD: { en: "Katpadi (KPD)", kn: "ಕಾಟ್ಪಾಡಿ (KPD)", hi: "काटपाडी (KPD)" },
  TK: { en: "Tumakuru (TK)", kn: "ತುಮಕೂರು (TK)", hi: "तुमकूरु (TK)" },
  ASK: { en: "Arsikere (ASK)", kn: "ಅರಸೀಕೆರೆ (ASK)", hi: "अरसीकेरे (ASK)" },
  UBL: { en: "Hubballi (UBL)", kn: "ಹುಬ್ಬಳ್ಳಿ (UBL)", hi: "हुब्बल्ली (UBL)" },
} satisfies Record<string, Text>;
export type Station = keyof typeof STATIONS;

export const CATEGORIES = {
  ordinary: { perKm: 0.35, kmph: 40, departs: 360, surcharge: 0 },
  express: { perKm: 0.45, kmph: 55, departs: 570, surcharge: 0 },
  superfast: { perKm: 0.5, kmph: 70, departs: 975, surcharge: 15 },
};
export type Category = keyof typeof CATEGORIES;

// Stops are [station, km from start]. Each line runs both ways, once per category.
const LINES: { name: Text; stops: [Station, number][] }[] = [
  { name: { en: "Kaveri", kn: "ಕಾವೇರಿ", hi: "कावेरी" }, stops: [["MYS", 0], ["MYA", 45], ["SBC", 138], ["KPD", 368], ["MAS", 497]] },
  { name: { en: "Tunga", kn: "ತುಂಗಾ", hi: "तुंगा" }, stops: [["MYS", 0], ["MYA", 45], ["SBC", 138], ["TK", 207], ["ASK", 304], ["UBL", 607]] },
  { name: { en: "Malnad", kn: "ಮಲೆನಾಡು", hi: "मलनाड" }, stops: [["MAS", 0], ["KPD", 129], ["SBC", 359], ["TK", 428], ["ASK", 525], ["UBL", 828]] },
];

export type Train = { number: string; name: Text; category: Category; km: number; departs: string; arrives: string };

const clock = (min: number) => {
  const m = Math.round(min) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

export function findTrains(src: Station, dst: Station): Train[] {
  return LINES.flatMap((line, l) => {
    const km = (s: Station) => line.stops.find(([code]) => code === s)?.[1];
    const a = km(src), b = km(dst);
    if (a === undefined || b === undefined || a === b) return [];
    const reverse = a > b;
    const fromStart = reverse ? line.stops.at(-1)![1] - a : a;
    return (Object.keys(CATEGORIES) as Category[]).map((category, c) => {
      const { kmph, departs } = CATEGORIES[category];
      const start = departs + l * 25 + (fromStart / kmph) * 60;
      return {
        number: `9${l + 1}${reverse ? 2 : 1}0${c + 1}`,
        name: line.name,
        category,
        km: Math.abs(a - b),
        departs: clock(start),
        arrives: clock(start + (Math.abs(a - b) / kmph) * 60),
      };
    });
  });
}

/** Per-person fares in rupees; children travel at half fare, rounded up. */
export function fareOf(train: Train) {
  const { perKm, surcharge } = CATEGORIES[train.category];
  const adult = Math.max(10, Math.round(train.km * perKm) + surcharge);
  return { adult, child: Math.ceil(adult / 2) };
}

export const DROPS = {
  bus: { zone: "north", en: "Bus stand", kn: "ಬಸ್ ನಿಲ್ದಾಣ", hi: "बस स्टैंड" },
  airport: { zone: "north", en: "Airport", kn: "ವಿಮಾನ ನಿಲ್ದಾಣ", hi: "हवाई अड्डा" },
  market: { zone: "south", en: "City market", kn: "ನಗರ ಮಾರುಕಟ್ಟೆ", hi: "सिटी मार्केट" },
  university: { zone: "south", en: "University", kn: "ವಿಶ್ವವಿದ್ಯಾಲಯ", hi: "विश्वविद्यालय" },
  hospital: { zone: "east", en: "District hospital", kn: "ಜಿಲ್ಲಾ ಆಸ್ಪತ್ರೆ", hi: "ज़िला अस्पताल" },
  techpark: { zone: "east", en: "Tech park", kn: "ಟೆಕ್ ಪಾರ್ಕ್", hi: "टेक पार्क" },
};
export type Drop = keyof typeof DROPS;

export const VEHICLES = { auto: { seats: 3, fare: 80 }, cab: { seats: 4, fare: 150 } };
export type Vehicle = keyof typeof VEHICLES;

// Simulated passengers leaving the station, by direction of travel.
const WAITING = [
  { zone: "north", seats: 1 }, { zone: "south", seats: 2 }, { zone: "north", seats: 1 },
  { zone: "east", seats: 1 }, { zone: "south", seats: 1 }, { zone: "east", seats: 2 },
];

export type Ride = { vehicle: Vehicle; drop: Drop; pax: number; shared: boolean; matched: number; fare: number };

export function planRide(vehicle: Vehicle, drop: Drop, pax: number, shared: boolean): Ride {
  const { seats, fare } = VEHICLES[vehicle];
  let matched = 0;
  if (shared)
    for (const w of WAITING) if (w.zone === DROPS[drop].zone && pax + matched + w.seats <= seats) matched += w.seats;
  return { vehicle, drop, pax, shared, matched, fare: Math.ceil((fare * pax) / (pax + matched)) };
}
