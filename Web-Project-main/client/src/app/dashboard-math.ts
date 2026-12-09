// Calendar and number helpers of the admin dashboard. Months and days are Cairo ones, as on the server
// (server/src/services/analytics.js), and travel as "YYYY-MM" / "YYYY-MM-DD" text.

const cairoDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Cairo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Today in Cairo, "2026-12-09". */
export const cairoToday = (now = new Date()) => cairoDay.format(now);

/** "2026-12" -> the first day of the month `n` months later (n may be negative), "2027-01-01". */
function shiftMonth(month: string, n: number): Date {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1));
}

const monthOf = (date: Date) => date.toISOString().slice(0, 7);

/** The month before, "2026-01" -> "2025-12". */
export const previousMonth = (month: string) => monthOf(shiftMonth(month, -1));

/** The `count` latest months, this one first: the choices of the month picker. */
export function recentMonths(today: string, count: number): string[] {
  const current = today.slice(0, 7);
  return Array.from({ length: count }, (_, i) => monthOf(shiftMonth(current, -i)));
}

/**
 * The days of a month the charts ask for, both included. This month stops at today,
 * so the line doesn't run flat through days that haven't happened yet.
 */
export function monthDays(month: string, today: string): { from: string; to: string } {
  const lastDay = new Date(shiftMonth(month, 1).getTime() - 86_400_000).toISOString().slice(0, 10);
  return { from: `${month}-01`, to: today.startsWith(month) ? today : lastDay };
}

const monthName = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const shortDay = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const longDay = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});

/** "2026-11" -> "November 2026" */
export const monthLabel = (month: string) => monthName.format(new Date(`${month}-01T00:00:00Z`));
/** "2026-11-14" -> "14 Nov" */
export const dayLabel = (day: string) => shortDay.format(new Date(`${day}T00:00:00Z`));
/** "2026-11-14" -> "Sat 14 Nov" */
export const longDayLabel = (day: string) => longDay.format(new Date(`${day}T00:00:00Z`));

const count = new Intl.NumberFormat('en-EG');
export const countText = (n: number) => count.format(n);

const percent = new Intl.NumberFormat('en', { signDisplay: 'exceptZero', maximumFractionDigits: 1 });
const size = new Intl.NumberFormat('en', { maximumFractionDigits: 1 });

export interface Change {
  /** "+12.5% vs last month", or "—" when last month had nothing to compare with. */
  text: string;
  /** For screen readers, who would hear "dash" or nothing for "—". */
  spoken: string;
  direction: 'up' | 'down' | 'flat' | 'none';
}

/** The server's changePercent: one decimal, null when last month was 0 and this month isn't. */
export function changeOf(percentChange: number | null): Change {
  if (percentChange === null) {
    return { text: '—', spoken: 'No data for last month to compare with', direction: 'none' };
  }
  const text = `${percent.format(percentChange)}% vs last month`;
  if (percentChange === 0) return { text, spoken: 'Same as last month', direction: 'flat' };
  const amount = `${size.format(Math.abs(percentChange))}%`;
  return percentChange > 0
    ? { text, spoken: `Up ${amount} from last month`, direction: 'up' }
    : { text, spoken: `Down ${amount} from last month`, direction: 'down' };
}

/** A round top for a value axis that starts at 0, and its gridlines: 1, 2, 2.5 or 5 times a power of 10. */
export function niceScale(max: number, lines = 4): { top: number; ticks: number[] } {
  if (!(max > 0)) return { top: 1, ticks: [0] };
  const rough = max / lines;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].find((s) => s * power >= rough)! * power;
  const top = step * Math.ceil(max / step);
  const ticks = [];
  for (let value = 0; value <= top + step / 2; value += step) ticks.push(Math.round(value));
  return { top, ticks };
}
