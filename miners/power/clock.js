// The wall clock in a zone, and its gap from UTC.
export function local(time, timeZone) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date(time)).map(({ type, value }) => [type, value]));
  const date = `${parts.month}/${parts.day}/${parts.year}`;
  return { day: `${parts.year}${parts.month}${parts.day}`, date, clock: Number(parts.hour), stamp: `${date} ${parts.hour}:${parts.minute}`, offset: Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute) - time };
}
