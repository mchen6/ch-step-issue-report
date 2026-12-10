'use strict';
// The Sentry-to-Linear answer, assembled (pack 2's design, revision 2): one
// entry per Sentry issue, built from a fixed allowlist of fields, each string
// cut to its bound, and the drafts built here from ids and cleaned text.
//
// Sentry gives no numeric issue id (pack 2's step 0, C1): an issue's handle is
// its short id, and its link is rebuilt from the org and the short id. One
// issue this step can't read goes to coverage.notChecked with a fixed reason,
// and the others are assembled; only input for the whole run is refused.
//
// Sentry's text is hostile: a browser project's DSN is public, so anyone can
// send events, and an issue's title is its exception message. So every field
// is data, never instructions; nothing but the fields below leaves this step;
// and in the drafts (text a person may paste into Linear) Sentry's title is
// fenced as a quote with mentions, links, images and markup taken out, and
// every link is built from ids, never taken from Sentry.
//
// A pure function of its input: no disk, no network, no state.

const MAX_ISSUES = 10;
const MAX_FRAMES = 5;
const TITLE_MAX = 120;
// Sentry's own title, cleaned, at most this long: free text an event sender writes (business, 11-30)
const SENTRY_TITLE_MAX = 80;
const NAME_MAX = 200;
const PATH_MAX = 512;
const TIME_MAX = 40;

const LEVELS = ['fatal', 'error', 'warning', 'info', 'debug'];
// GitHub's and Linear's logins and team keys: no '@', no whitespace, at most 39
const LOGIN = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,38}$/;
// an org slug (design section 2) and Sentry's short id (section 5), one shape each
const ORG = /^[a-z0-9][a-z0-9_-]{0,49}$/;
const SHORT_ID = /^[A-Z0-9][A-Z0-9_-]{0,49}-[0-9A-Z]{1,12}$/;
const LINEAR_ID = /^[A-Z][A-Z0-9]{0,9}-[0-9]{1,9}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z$/;
const MAX_NOT_CHECKED = 50;
// the reasons an issue is not checked, fixed (the first two are ch-access-sentry's words)
const UNREADABLE = 'an answer this module can\'t read';
const NO_LEVEL = 'its level couldn\'t be read';

const isObject = (x) => x != null && typeof x === 'object' && !Array.isArray(x);
const isCount = (n) => Number.isSafeInteger(n) && n >= 0;

// Cut at max with "\u2026", never between the two halves of a surrogate pair.
function cut(v, max) {
  if (typeof v !== 'string' || v.length <= max) return v;
  let end = max - 1;
  const c = v.charCodeAt(end - 1);
  if (c >= 0xd800 && c <= 0xdbff) end--;
  return `${v.slice(0, end)}\u2026`;
}

// Sentry's text made plain for a line or a draft: control characters and the
// characters a terminal or a renderer shows as nothing removed, whitespace
// folded to one space; markdown images and links reduced to their text, bare
// URLs and HTML tags taken out, @mentions disarmed (the '@' dropped), and the
// marks that would end a fence or a code span (backticks, a leading '>')
// removed. Then cut.
const INVISIBLE = /[\u0000-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g;
function plain(text, max) {
  if (typeof text !== 'string') return null;
  let t = text.replace(INVISIBLE, ' ');
  t = t.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1');          // images -> their alt text
  t = t.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');            // links -> their text
  t = t.replace(/\b(?:https?|ftp|file|data|javascript):\S*/gi, '[link removed]');
  t = t.replace(/<\/?[A-Za-z][^>]*>/g, '');                 // HTML tags
  t = t.replace(/(^|[^\w])@(?=[\w-])/g, '$1');              // @mentions: the '@' dropped
  t = t.replace(/[`]/g, "'").replace(/^\s*>+/, '');
  t = t.replace(/\s+/g, ' ').trim();
  return cut(t, max);
}

// The issue's link, from the org and the short id only: no trailing slash
// (the Reviewer's ruling, 12-10; match.js reads this form).
const linkOf = (org, shortId) => `https://${org}.sentry.io/issues/${shortId}`;

// One issue's entry, every field from the allowlist, or {notChecked: {shortId, what}}.
function entryOf(i, {org, showNames, window}) {
  const shortId = isObject(i) && typeof i.shortId === 'string' && SHORT_ID.test(i.shortId) ? i.shortId : null;
  const skip = (what) => ({notChecked: {shortId, what}});
  if (shortId == null) return skip(UNREADABLE);
  if (!LEVELS.includes(i.level)) return skip(NO_LEVEL);
  if (!isCount(i.count) || !isCount(i.users)) return skip(UNREADABLE);
  for (const k of ['firstSeen', 'lastSeen']) if (typeof i[k] !== 'string' || !ISO.test(i[k]) || i[k].length > TIME_MAX) return skip(UNREADABLE);
  // Linear's side, always sent: {match, possibleMatch}, each null when the search found none. One
  // missing, or one it can't read, is never taken as none (that would draft a duplicate).
  if (!isObject(i.linear) || i.linear.match === undefined || i.linear.possibleMatch === undefined) return skip(UNREADABLE);
  if (i.linear.match != null && !(isObject(i.linear.match) && typeof i.linear.match.id === 'string' && LINEAR_ID.test(i.linear.match.id)
    && typeof i.linear.match.open === 'boolean')) return skip(UNREADABLE);
  if (i.linear.possibleMatch != null && !(typeof i.linear.possibleMatch === 'string' && LINEAR_ID.test(i.linear.possibleMatch))) return skip(UNREADABLE);
  // the frames: a list of objects, every one read before any is cut (a frame it can't read is never hidden by the cut)
  if (!Array.isArray(i.frames) || !i.frames.every(isObject)) return skip(UNREADABLE);
  const frames = i.frames.slice(0, MAX_FRAMES).map((f) => ({
    file: plain(f.file, PATH_MAX), function: plain(f.function, NAME_MAX), line: Number.isSafeInteger(f.line) && f.line > 0 ? f.line : null
  })).filter((f) => f.file != null && f.file !== '');
  // a person named as Sentry gave them: a login, or (only with showNames) a name or address, plain and cut
  const person = (p) => {
    if (typeof p !== 'string' || p === '') return null;
    if (LOGIN.test(p)) return p;
    const shown = showNames === true ? plain(p, 80) : null;
    return shown != null && shown !== '' ? shown : null;
  };
  const linear = {
    match: isObject(i.linear.match)
      ? {id: i.linear.match.id, title: plain(i.linear.match.title, TITLE_MAX), state: plain(i.linear.match.state, 40), open: i.linear.match.open, linkedBySentry: i.linear.match.linkedBySentry === true} : null,
    possibleMatch: i.linear.possibleMatch
  };
  const entry = {
    shortId,
    title: plain(i.title, SENTRY_TITLE_MAX),
    culprit: plain(i.culprit, NAME_MAX),
    level: i.level,
    count: i.count,
    users: i.users,
    firstSeen: i.firstSeen,
    lastSeen: i.lastSeen,
    link: linkOf(org, shortId),
    frames,
    owner: {assignedTo: person(i.assignedTo)},
    linear
  };
  entry.draft = draftOf(entry, window);
  return {entry};
}

const day = (iso) => iso.slice(0, 10);

// The owner line, said as Sentry's claim (v1 reads no GitHub: 2fa2723b).
const ownerLines = (e) => (e.owner.assignedTo != null ? [`Assigned in Sentry to ${e.owner.assignedTo}.`] : []);

// The draft, for the person to copy: a comment on an open matched issue, else
// a new issue (a closed match said in it). Dates, never "the window": the
// draft is read in Linear, where the window means nothing. Plain text built here: Sentry's title fenced as a quote, the
// frames in a code block, the counts said as Sentry's, the link from ids. A comment's first line is the marker
// section 4's one-comment-a-day rule reads (business's words, revision 4).
function draftOf(e, window) {
  const counts = `${e.count} event${e.count === 1 ? '' : 's'} from ${day(window.from)} to ${day(window.to)}, ${e.users} user${e.users === 1 ? '' : 's'} affected (Sentry's counts)`;
  const frames = e.frames.length === 0 ? [] : ['In-app frames:', '```', ...e.frames.map((f) => `${f.file}${f.line != null ? `:${f.line}` : ''}${f.function != null ? ` in ${f.function}` : ''}`), '```'];
  if (e.linear.match != null && e.linear.match.open) {
    const body = [`Added by countinghouse from Sentry; events through ${day(e.lastSeen)}`, `New events of ${e.shortId}: ${counts}; last seen ${day(e.lastSeen)}.`, `Sentry issue: ${e.link}`].join('\n');
    return {kind: 'comment', on: e.linear.match.id, body};
  }
  // ("Sentry APP-1F: <its title, cleaned>": marked as Sentry's; the short id alone with no title)
  const title = cut(e.title != null && e.title !== '' ? `Sentry ${e.shortId}: ${e.title}` : `Sentry ${e.shortId}`, TITLE_MAX);
  const body = ["Sentry's title:", `> ${e.title != null ? e.title : ''}`, '', `${counts}. First seen ${day(e.firstSeen)}, last seen ${day(e.lastSeen)}.`,
    ...frames, ...ownerLines(e), ...(e.linear.match != null ? [`Linear issue ${e.linear.match.id} matched it but is closed.`] : []), `Sentry issue: ${e.link}`].join('\n');
  return {kind: 'issue', title, body};
}

// The one-sentence summary.
// Every issue seen is counted, the ones not checked included.
function summaryOf(entries, coverage) {
  const unchecked = coverage.notChecked.length;
  const seen = entries.length + unchecked;
  if (seen === 0) return 'No Sentry issue in the window.';
  const n = entries.length;
  // (five counts that don't overlap: an open match, none, a closed match, a possible match, not checked; each said only when it is not 0)
  const matched = entries.filter((e) => e.linear.match != null && e.linear.match.open).length;
  const closed = entries.filter((e) => e.linear.match != null && !e.linear.match.open).length;
  const possible = entries.filter((e) => e.linear.match == null && e.linear.possibleMatch != null).length;
  const clauses = [[matched, 'with a Linear issue (a comment drafted)'], [n - matched - closed - possible, 'with none (an issue drafted)'],
    [closed, 'matched a closed Linear issue (an issue drafted)'], [possible, 'with a possible match to check (an issue drafted)'],
    [unchecked, 'not checked (see coverage)']].filter(([k]) => k > 0);
  return `${seen} Sentry issue${seen === 1 ? '' : 's'} in the window, most frequent first: ${clauses.map(([k, what]) => `${k} ${what}`).join('; ')}.`;
}

// {org, window, issues, coverage, showNames} -> {summary, window, issues, coverage}, or {problem} for the whole run
function assemble(input) {
  if (!isObject(input)) return {problem: 'the input is not an object'};
  if (typeof input.org !== 'string' || !ORG.test(input.org)) return {problem: 'org is not a Sentry organization slug'};
  const w = input.window;
  if (!isObject(w) || typeof w.from !== 'string' || !ISO.test(w.from) || typeof w.to !== 'string' || !ISO.test(w.to) || w.from > w.to) return {problem: 'window is not {from, to}, two UTC times in order'};
  const window = {from: w.from, to: w.to};
  if (!Array.isArray(input.issues) || input.issues.length > MAX_ISSUES) return {problem: `issues is not a list of at most ${MAX_ISSUES}`};
  if (input.coverage != null && !isObject(input.coverage)) return {problem: 'coverage is not an object'};
  if (isObject(input.coverage) && input.coverage.notChecked != null && !(Array.isArray(input.coverage.notChecked) && input.coverage.notChecked.length <= MAX_NOT_CHECKED)) {
    return {problem: `coverage.notChecked is not a list of at most ${MAX_NOT_CHECKED}`};
  }
  const entries = [];
  const skipped = [];
  for (const i of input.issues) {
    const r = entryOf(i, {org: input.org, showNames: input.showNames === true, window});
    if (r.notChecked != null) skipped.push(r.notChecked); else entries.push(r.entry);
  }
  entries.sort((a, b) => b.count - a.count);
  const c = isObject(input.coverage) ? input.coverage : {};
  // the earlier steps' reasons, each kept (one it can't read as one it can't read), then this step's own
  const earlier = (Array.isArray(c.notChecked) ? c.notChecked : []).map((n) => {
    const what = isObject(n) ? plain(n.what, NAME_MAX) : null;
    return {shortId: isObject(n) && typeof n.shortId === 'string' && SHORT_ID.test(n.shortId) ? n.shortId : null, what: what != null && what !== '' ? what : UNREADABLE};
  });
  const coverage = {
    issuesListed: isCount(c.issuesListed) ? c.issuesListed : input.issues.length,
    calls: isCount(c.calls) ? c.calls : null,
    deadlineHit: c.deadlineHit === true,
    notChecked: [...earlier, ...skipped]
  };
  return {output: {summary: summaryOf(entries, coverage), window, issues: entries, coverage}};
}

module.exports = {assemble, plain, cut, MAX_ISSUES, MAX_NOT_CHECKED};
