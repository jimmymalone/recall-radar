// Weekly "recheck your watchlist" reminder as an iCalendar (.ics) file (RFC 5545).
// Pure ES module with no imports: used by public/app.js in the browser (server UI and static
// demo alike) and by test/ics.test.js in Node.

const pad = (n) => String(n).padStart(2, '0');

/** UTC timestamp in iCalendar form, e.g. 20270101T090000Z. */
export function icsUtc(d) {
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
}

/** Floating local date-time (no time zone): the reminder fires at that wall-clock time wherever the user is. */
export function icsLocal(d) {
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
}

/** Escape a TEXT value: backslash, semicolon, comma and newlines. */
export function icsEscape(s) {
  return String(s ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

/** Fold a content line to at most 75 octets (UTF-8), continuation lines start with a space. */
export function icsFold(line) {
  const enc = new TextEncoder();
  const out = [];
  let cur = '';
  let bytes = 0;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    const limit = out.length ? 74 : 75; // continuation lines spend one octet on the leading space
    if (bytes + b > limit) {
      out.push(cur);
      cur = '';
      bytes = 0;
    }
    cur += ch;
    bytes += b;
  }
  out.push(cur);
  return out.map((l, i) => (i ? ' ' + l : l)).join('\r\n');
}

/** The app's own address without query string or hash, so the reminder links back to it. */
export function appUrlFrom(href) {
  const u = new URL(href);
  u.search = '';
  u.hash = '';
  return u.href;
}

/**
 * Build the .ics text for a weekly re-check reminder.
 * @param {object} o
 * @param {string} o.appUrl  link back to Recall Radar
 * @param {Array<{product?: {name?: string}}>} [o.items]  watchlist entries, listed in the description
 * @param {Date} [o.now]  creation time; the first reminder is the next day at `hour`:00 local time
 * @param {number} [o.hour]  local hour of the reminder (default 9)
 * @param {string} [o.uid]  stable UID (default derived from the creation time)
 */
export function buildRecheckIcs({ appUrl, items = [], now = new Date(), hour = 9, uid } = {}) {
  if (!appUrl) throw new Error('appUrl is required');
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, hour, 0, 0);
  const end = new Date(start.getTime() + 15 * 60 * 1000);
  const names = items.map((w) => w?.product?.name).filter(Boolean);
  const listed = names.slice(0, 20).map((n) => `- ${n}`);
  if (names.length > listed.length) listed.push(`- and ${names.length - listed.length} more`);
  const description = [
    'Recalls are added every week. Open Recall Radar and press "Re-check all" on your household watchlist.',
    ...(listed.length ? ['', `Saved products (${names.length}):`, ...listed] : []),
    '',
    appUrl,
  ].join('\n');

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Recall Radar//Weekly recheck//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${uid || `recall-radar-recheck-${now.getTime()}@recall-radar`}`,
    `DTSTAMP:${icsUtc(now)}`,
    `DTSTART:${icsLocal(start)}`,
    `DTEND:${icsLocal(end)}`,
    'RRULE:FREQ=WEEKLY;INTERVAL=1',
    `SUMMARY:${icsEscape('Recall Radar: re-check your household watchlist')}`,
    `DESCRIPTION:${icsEscape(description)}`,
    `URL:${appUrl}`,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${icsEscape('Re-check your watchlist in Recall Radar')}`,
    'TRIGGER:PT0M',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return lines.map(icsFold).join('\r\n') + '\r\n';
}

export const ICS_FILENAME = 'recall-radar-weekly-recheck.ics';
