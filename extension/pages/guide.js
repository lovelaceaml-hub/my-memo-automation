// Fills the Guide's "Done for you" table from the live schedule in Settings.

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function time12(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

function when(c) {
  const at = time12(c.at);
  if (c.every === 'day') return `Every day, ${at}`;
  if (typeof c.every === 'string') return `The ${ordinal(+c.every.slice(6))} of each month, ${at}`;
  const names = c.every.map((d) => DAYS[d]);
  return `${names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names.at(-1) : names[0]}, ${at}`;
}

function repeats(c) {
  if (!c.repeatMin) return 'Once';
  if (c.repeatMin % 60 === 0) return c.repeatMin === 60 ? 'Every hour' : `Every ${c.repeatMin / 60} hours`;
  return `Every ${c.repeatMin} minutes`;
}

function td(text, html) {
  const cell = document.createElement('td');
  if (html) cell.append(...html);
  else cell.textContent = text;
  return cell;
}

(async () => {
  const body = document.getElementById('sched');
  const r = await chrome.runtime.sendMessage({ type: 'settings:get' }).catch(() => null);
  body.textContent = '';
  if (!r || !r.chores) {
    const row = document.createElement('tr');
    row.append(td('The helper on your Mac is not answering, so the schedule cannot be shown right now.'));
    body.append(row);
    return;
  }
  for (const c of r.chores.filter((x) => !x.archived)) {
    const row = document.createElement('tr');
    if (!c.enabled) row.className = 'off';
    const name = document.createElement('b');
    name.textContent = c.label;
    const about = document.createElement('div');
    about.className = 'small';
    about.textContent = c.enabled ? (c.about || (c.text || '').replace('{service}', "that day's service")) : 'Switched off in Settings';
    row.append(td(null, [name, about]), td(when(c)), td(repeats(c)));
    body.append(row);
  }
  if (r.quiet) {
    document.getElementById('nightNote').textContent =
      `Repeats pause overnight: the last one is at ${time12(r.quiet.last)}, and they pick up again at ${time12(r.quiet.first)}. Answers to your own messages always come right away.`;
  }
})();
