// My Memo activity codes and a forgiving name matcher.
// Loaded two ways: by the Chrome extension as a plain script (sets self.MMH_ACTIVITIES)
// and by the Mac companion with require(). Keep it free of browser- or Node-only code.
//
// Codes and English names are copied from My Memo's Daily Activity Memo page
// (report_day_write_v2.wmc, the page's own actArr list, read 2026-09-30).

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MMH_ACTIVITIES = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // aliases: extra words people actually say. Names already match on their own words.
  const CODES = [
    { cd: 101, name: 'Door-to-Door Preaching', aliases: ['door to door', 'house to house', 'door knocking', 'd2d', 'door'] },
    { cd: 102, name: 'Street Preaching', aliases: ['street', 'streets', 'crossroads', 'crossroad', 'outdoor', 'park'] },
    { cd: 103, name: 'Open-Air Booth Preaching', aliases: ['booth', 'open air', 'table'] },
    { cd: 104, name: 'Event-Based Preaching', aliases: ['event', 'seminar', 'bible seminar', 'exhibition'] },
    { cd: 105, name: 'Acquaintance Preaching', aliases: ['acquaintance', 'acquaintances', 'friend', 'friends'] },
    { cd: 110, name: 'Family Mission', aliases: ['family', 'relatives'] },
    { cd: 111, name: 'Work Mission', aliases: ['work mission', 'wm', 'work', 'coworkers', 'workplace'] },
    { cd: 112, name: 'Military Mission', aliases: ['military', 'soldiers'] },
    { cd: 113, name: 'Campus Mission', aliases: ['campus', 'college', 'university'] },
    { cd: 114, name: 'School Mission', aliases: ['school', 'high school'] },
    { cd: 115, name: 'Shopping Mall Preaching', aliases: ['mall', 'shopping mall'] },
    { cd: 116, name: 'Public Institution Preaching', aliases: ['institution', 'public institution'] },
    { cd: 117, name: 'Neighborhood Preaching', aliases: ['neighborhood', 'neighbors', 'neighbor'] },
    { cd: 118, name: 'Other Types of Preaching', aliases: ['other preaching'] },
    { cd: 120, name: 'Volunteer Activity', aliases: ['volunteer', 'volunteering', 'cleanup', 'blood drive'] },
    { cd: 121, name: 'PR Activity', aliases: ['pr'] },
    { cd: 122, name: 'Evangelical Responses to Debates', aliases: ['debate', 'debates'] },
    { cd: 123, name: 'Evangelism Support', aliases: ['preaching support', 'evangelism support'] },
    { cd: 124, name: 'Evangelical Administration', aliases: ['evangelical admin'] },
    { cd: 125, name: 'Evangelism Resources', aliases: ['preaching materials'] },
    { cd: 126, name: 'Other Types of Evangelism Support', aliases: ['other evangelism support'] },
    { cd: 127, name: 'Online Mission', aliases: ['online', 'online mission', 'om'] },
    { cd: 201, name: 'Education for New Members', aliases: ['new members', 'new member', 'new member education', 'nm education'] },
    { cd: 202, name: 'Education for Non-evangelists', aliases: ['non evangelists', 'non evangelist'] },
    { cd: 203, name: 'Education for Evangelists', aliases: ['evangelists', 'evangelist', 'evangelist education'] },
    { cd: 204, name: 'Education for Title/Position Holders', aliases: ['title holders', 'position holders'] },
    { cd: 205, name: 'Education for Nurturing the Pastoral Staff', aliases: ['pastoral staff candidates'] },
    { cd: 206, name: 'Education for the Pastoral Staff', aliases: ['pastoral staff'] },
    { cd: 207, name: 'Other Education', aliases: ['other education'] },
    { cd: 210, name: 'Educational Resources', aliases: ['education materials', 'educational materials'] },
    { cd: 211, name: 'Educational Support', aliases: ['education support'] },
    { cd: 212, name: 'Member Management', aliases: ['member care', 'saint care', 'member management', 'care'] },
    { cd: 213, name: 'Other Educational Support', aliases: ['other educational support'] },
    { cd: 301, name: 'Weekly Worship', aliases: ['worship', 'sabbath', 'third day', 'weekly worship'] },
    { cd: 302, name: 'Feast Worship', aliases: ['feast'] },
    { cd: 303, name: 'Commemoration Worship', aliases: ['commemoration'] },
    { cd: 304, name: 'Worship Resources', aliases: ['worship materials'] },
    { cd: 305, name: 'Other Worship Events', aliases: ['other worship'] },
    { cd: 306, name: 'Education Event', aliases: ['education event'] },
    { cd: 401, name: 'Personnel Administration', aliases: ['personnel'] },
    { cd: 402, name: 'Financial Administration', aliases: ['finance', 'financial'] },
    { cd: 403, name: 'Judicial Administration', aliases: ['legal'] },
    { cd: 404, name: 'Secretarial Administration', aliases: ['secretary', 'secretarial'] },
    { cd: 405, name: 'Data Processing Administration', aliases: ['computer', 'it'] },
    { cd: 406, name: 'Office Administration', aliases: ['office'] },
    { cd: 407, name: 'Asset Management', aliases: ['assets'] },
    { cd: 408, name: 'Wellbeing', aliases: ['welfare'] },
    { cd: 409, name: 'Other Administration', aliases: ['other admin', 'other administration'] },
    { cd: 501, name: 'Church Construction', aliases: ['construction'] },
    { cd: 502, name: 'Facility Management', aliases: ['facility', 'facilities'] },
  ];

  const byCode = new Map(CODES.map((a) => [a.cd, a]));

  // Preaching tools on My Memo's Unconnected form (write_new.wmc), codes read 2026-09-30.
  const TOOLS = [
    { cd: 10, name: 'Bible', aliases: ['bible', 'bibles'] },
    { cd: 150, name: 'Preaching Brochure', aliases: ['brochure', 'brochures', 'pamphlet', 'pamphlets', 'flyer', 'flyers'] },
    { cd: 898, name: 'Card News Giving Hope', aliases: ['card news'] },
    { cd: 50, name: 'Preaching File', aliases: ['preaching file', 'file'] },
    { cd: 891, name: 'Hope Postcard', aliases: ['postcard', 'postcards', 'hope postcard'] },
    { cd: 895, name: 'Mission card', aliases: ['mission card', 'mission cards'] },
    { cd: 200, name: 'Preaching Video', aliases: ['preaching video', 'video'] },
    { cd: 896, name: 'YOUTUBE', aliases: ['youtube'] },
    { cd: 892, name: 'Somang Letter', aliases: ['somang letter', 'letter'] },
    { cd: 350, name: 'Church Intro Video', aliases: ['intro video', 'church video', 'church intro video'] },
    { cd: 400, name: 'Media Coverage', aliases: ['media', 'media coverage', 'news'] },
    { cd: 450, name: 'Awards Received', aliases: ['awards'] },
    { cd: 897, name: 'Seminar(Webinar)', aliases: ['seminar', 'webinar'] },
    { cd: 893, name: 'Exhibition', aliases: ['exhibition'] },
    { cd: 170, name: 'WATV Website', aliases: ['website', 'watv website', 'watv'] },
    { cd: 900, name: 'Other', aliases: ['other'] },
  ];
  function tool(text) {
    const n = norm(text);
    return TOOLS.find((t) => norm(t.name) === n || t.aliases.includes(n)) || null;
  }

  // Unconnected preaching types: the form only offers these five.
  const PREACH_TYPES = [101, 102, 103, 104, 105];

  // Words that carry no meaning on their own when matching.
  const FILLER = new Set(['the', 'a', 'an', 'of', 'for', 'to', 'and', 'did', 'i', 'my', 'some', 'went']);

  function norm(s) {
    return String(s || '')
      .toLowerCase()
      .replace(/['’]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  function words(s) {
    return norm(s).split(' ').filter((w) => w && !FILLER.has(w));
  }

  const isPreach = (cd) => (cd >= 100 && cd < 120) || cd === 127;
  const isEdu = (cd) => cd >= 200 && cd < 300;

  // Returns { hit: {cd,name} } or { candidates: [...] } or {}.
  // `prefer` is an optional list of codes (the person's own Major Activities) that wins ties.
  function match(text, prefer) {
    const n = norm(text);
    if (!n) return {};
    if (/^\d{3}$/.test(n) && byCode.has(+n)) return { hit: pick(byCode.get(+n)) };

    const exact = CODES.filter((a) => norm(a.name) === n || a.aliases.some((x) => norm(x) === n));
    if (exact.length) return decide(exact, prefer);

    // Every word the person typed must start a word in the name or an alias.
    const typed = words(n);
    if (!typed.length) return {};
    const scored = [];
    for (const a of CODES) {
      const pool = new Set([...words(a.name), ...a.aliases.flatMap(words)]);
      const all = typed.every((t) => [...pool].some((p) => p.startsWith(t) || (t.length > 4 && t.startsWith(p))));
      if (all) scored.push(a);
    }
    if (scored.length) return decide(scored, prefer);

    // Small typos ("steet", "acquiantance"): closest name or alias within 1-2 letters.
    const allowed = n.length >= 8 ? 2 : n.length >= 4 ? 1 : 0;
    if (!allowed) return {};
    let best = Infinity;
    let near = [];
    for (const a of CODES) {
      const d = Math.min(...[a.name, ...a.aliases].map((x) => typoDistance(n, norm(x))));
      if (d < best) { best = d; near = [a]; } else if (d === best) near.push(a);
    }
    return best <= allowed ? decide(near, prefer) : {};
  }

  // Letters added, dropped, changed, or two swapped each count as one (Damerau-Levenshtein).
  function typoDistance(a, b) {
    if (Math.abs(a.length - b.length) > 2) return 99;
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) {
      for (let j = 1; j <= b.length; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
    return d[a.length][b.length];
  }

  function decide(list, prefer) {
    if (list.length === 1) return { hit: pick(list[0]) };
    if (prefer && prefer.length) {
      const mine = list.filter((a) => prefer.includes(a.cd));
      if (mine.length === 1) return { hit: pick(mine[0]) };
    }
    return { candidates: list.map(pick) };
  }

  function pick(a) {
    return { cd: a.cd, name: a.name };
  }

  function nameOf(cd) {
    const a = byCode.get(+cd);
    return a ? a.name : 'Activity ' + cd;
  }

  return { CODES, match, nameOf, norm, isPreach, isEdu, TOOLS, tool, PREACH_TYPES };
});
