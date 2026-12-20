// Calendario hábil para el ANS. Todo se calcula en hora de Colombia
// (UTC-5, sin horario de verano).

const OFFSET_MS = -5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export type DaySchedule = { start: string; end: string } | null; // "HH:MM"

export type BusinessHours = {
  /** Índice 0 = domingo … 6 = sábado. null = no se trabaja ese día. */
  days: DaySchedule[];
  /** Descontar los festivos de Colombia (Ley Emiliani). */
  colombiaHolidays: boolean;
  /** Días no hábiles adicionales, "AAAA-MM-DD". */
  extraHolidays: string[];
};

export const DEFAULT_BUSINESS_HOURS: BusinessHours = {
  days: [
    null,
    { start: "08:00", end: "17:00" },
    { start: "08:00", end: "17:00" },
    { start: "08:00", end: "17:00" },
    { start: "08:00", end: "17:00" },
    { start: "08:00", end: "17:00" },
    null,
  ],
  colombiaHolidays: true,
  extraHolidays: [],
};

export const WEEKDAY_LABEL = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];

function ymd(y: number, m: number, d: number) {
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function utcDate(y: number, m: number, d: number) {
  return new Date(Date.UTC(y, m - 1, d));
}

function key(d: Date) {
  return ymd(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

/** Domingo de Pascua (algoritmo de Meeus/Butcher). */
function easter(y: number): Date {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return utcDate(y, month, day);
}

function nextMonday(d: Date): Date {
  const dow = d.getUTCDay();
  return dow === 1 ? d : new Date(d.getTime() + ((8 - dow) % 7) * DAY_MS);
}

const holidayCache = new Map<number, Set<string>>();

/** Festivos de Colombia de un año (Ley 51 de 1983, "Ley Emiliani"). */
export function colombiaHolidays(y: number): Set<string> {
  const cached = holidayCache.get(y);
  if (cached) return cached;
  const e = easter(y);
  const plus = (n: number) => new Date(e.getTime() + n * DAY_MS);
  const days = [
    // Fijos
    utcDate(y, 1, 1), utcDate(y, 5, 1), utcDate(y, 7, 20), utcDate(y, 8, 7), utcDate(y, 12, 8), utcDate(y, 12, 25),
    // Se trasladan al lunes siguiente
    ...[[1, 6], [3, 19], [6, 29], [8, 15], [10, 12], [11, 1], [11, 11]].map(([m, d]) => nextMonday(utcDate(y, m, d))),
    // Dependen de la Pascua
    plus(-3), // Jueves Santo
    plus(-2), // Viernes Santo
    nextMonday(plus(39)), // Ascensión
    nextMonday(plus(60)), // Corpus Christi
    nextMonday(plus(68)), // Sagrado Corazón
  ];
  const set = new Set(days.map(key));
  holidayCache.set(y, set);
  return set;
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

/** Ventana hábil [inicio, fin] en ms UTC del día local que empieza en dayStartUtc, o null. */
function windowFor(dayStartUtc: number, cfg: BusinessHours, extra: Set<string>): [number, number] | null {
  // Fecha local: al sumar el desfase, los campos UTC muestran la fecha de Colombia.
  const localDate = new Date(dayStartUtc + OFFSET_MS);
  const k = key(new Date(Date.UTC(localDate.getUTCFullYear(), localDate.getUTCMonth(), localDate.getUTCDate())));
  const sched = cfg.days[localDate.getUTCDay()];
  if (!sched) return null;
  if (extra.has(k) || (cfg.colombiaHolidays && colombiaHolidays(localDate.getUTCFullYear()).has(k))) return null;
  const s = toMinutes(sched.start), e = toMinutes(sched.end);
  if (e <= s) return null;
  return [dayStartUtc + s * 60000, dayStartUtc + e * 60000];
}

/** Medianoche local (en ms UTC) del día local que contiene t. */
function localMidnight(t: number): number {
  return Math.floor((t + OFFSET_MS) / DAY_MS) * DAY_MS - OFFSET_MS;
}

/** Minutos hábiles entre dos instantes. */
export function businessMinutesBetween(a: Date, b: Date, cfg: BusinessHours): number {
  if (b <= a) return 0;
  const extra = new Set(cfg.extraHolidays);
  let total = 0;
  for (let day = localMidnight(a.getTime()); day < b.getTime(); day += DAY_MS) {
    const w = windowFor(day, cfg, extra);
    if (!w) continue;
    const s = Math.max(w[0], a.getTime()), e = Math.min(w[1], b.getTime());
    if (e > s) total += (e - s) / 60000;
  }
  return Math.floor(total);
}

/** Instante en que se completan `minutes` minutos hábiles contados desde `from`. */
export function addBusinessMinutes(from: Date, minutes: number, cfg: BusinessHours): Date {
  const extra = new Set(cfg.extraHolidays);
  let remaining = minutes;
  if (remaining <= 0) return from;
  // Tope de seguridad: 5 años de búsqueda.
  for (let day = localMidnight(from.getTime()), n = 0; n < 1830; day += DAY_MS, n++) {
    const w = windowFor(day, cfg, extra);
    if (!w) continue;
    const s = Math.max(w[0], from.getTime());
    if (w[1] <= s) continue;
    const available = (w[1] - s) / 60000;
    if (available >= remaining) return new Date(s + remaining * 60000);
    remaining -= available;
  }
  throw new Error("El horario de atención no tiene días hábiles");
}

/** "3 h 20 min" a partir de minutos. */
export function formatMinutes(min: number): string {
  const m = Math.max(0, Math.round(min));
  const h = Math.floor(m / 60), r = m % 60;
  if (h === 0) return `${r} min`;
  return r ? `${h} h ${r} min` : `${h} h`;
}
