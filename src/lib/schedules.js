// When a schedule of the server console is due (New York time). Used by src/routes/consoletabs.js.
const ms = (d) => (d ? new Date(d).getTime() : null);
const NY = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
function newYork(t) {
  const p = Object.fromEntries(NY.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return { day: DAYS.indexOf(p.weekday), time: `${p.hour}:${p.minute}` };
}
// The moment a schedule was due in the last 10 minutes (New York time, whole minutes), or null. The website looks every
// 5 minutes, so a look that comes late or is skipped once doesn't lose it.
export function dueAt(s, now) {
  const minute = Math.floor(now / 60e3) * 60e3;
  for (let t = minute; t > minute - 10 * 60e3; t -= 60e3) {
    const ny = newYork(t);
    if (s.times.includes(ny.time) && s.days.includes(ny.day)) return t >= ms(s.changed_at) && t > (ms(s.last_at) || 0) ? t : null;
  }
  return null;
}
