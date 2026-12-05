/**
 * Input/output types of the availability engine.
 *
 * The engine is pure: callers load everything it needs (see
 * src/server/availability.ts) and pass it in. All instants are UTC `Date`s;
 * local wall-clock values are strings in the shop's time zone.
 */

/** Local calendar date, "YYYY-MM-DD". */
export type LocalDate = string;
/** Local wall-clock time, "HH:mm". */
export type LocalTime = string;

export interface EngineSettings {
  /** Slot grid in minutes, counted from local midnight. */
  slotStep: 15 | 30;
  /** A booking must start at least this many minutes after "now". */
  minNoticeMin: number;
  /** Bookable local days: today … today + (maxDaysAhead - 1). */
  maxDaysAhead: number;
  /** Free minutes required before and after every existing booking. */
  bufferMin: number;
}

export interface EngineService {
  id: string;
  durationMin: number;
  sortOrder: number;
}

export interface EngineStaff {
  id: string;
  sortOrder: number;
  /** Services this staff member performs. */
  serviceIds: string[];
}

export interface EngineWorkingRange {
  staffId: string;
  /** 0 = Sunday … 6 = Saturday. */
  weekday: number;
  /** Minutes from local midnight, inclusive. */
  startMin: number;
  /** Minutes from local midnight, exclusive (max 1440). */
  endMin: number;
}

export interface EngineInterval {
  staffId: string;
  start: Date;
  end: Date;
}

export interface AvailabilityData {
  settings: EngineSettings;
  /** Bookable (active) services only. */
  services: EngineService[];
  /** Bookable (active) staff only. */
  staff: EngineStaff[];
  workingHours: EngineWorkingRange[];
  timeOff: EngineInterval[];
  /** Bookings that occupy time: every status except cancelled. */
  bookings: EngineInterval[];
}

/** Any combination of filters; each one narrows the others. */
export interface AvailabilityQuery {
  serviceId?: string;
  staffId?: string;
  date?: LocalDate;
  /** Only used together with `date`. */
  time?: LocalTime;
}

export interface AvailabilityResult {
  /** Every active service; `available` = still possible with the other filters. */
  services: { id: string; available: boolean }[];
  /** Every active staff member; `available` = still possible with the other filters. */
  staff: { id: string; available: boolean }[];
  /** Every day in the booking window; `available` = has at least one possible slot. */
  dates: { date: LocalDate; available: boolean }[];
  /** Possible start times on `query.date` (empty when no date is given). */
  slots: LocalTime[];
}
