'use strict';

// Calendar dates as 'YYYY-MM-DD' strings in one time zone (the church's, America/Los_Angeles).

function ymdIn(tz, when) {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(when || new Date());
}

function minutesIn(tz, when) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(when || new Date());
  const get = (t) => +parts.find((p) => p.type === t).value;
  return get('hour') * 60 + get('minute');
}

function addDays(ymd, n) {
  const d = new Date(ymd + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function weekday(ymd) {
  return new Date(ymd + 'T12:00:00Z').getUTCDay(); // 0 = Sunday
}

function label(ymd) {
  return new Date(ymd + 'T12:00:00Z').toLocaleDateString('en-US', {
    timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric',
  });
}

module.exports = { ymdIn, minutesIn, addDays, weekday, label };
