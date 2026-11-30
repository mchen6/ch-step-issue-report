'use strict';
// The Sentry-to-Linear answer, assembled (pack 2's design, revision 2): one
// entry per Sentry issue, built from a fixed allowlist of fields, each string
// cut to its bound, and the drafts built here from ids and cleaned text.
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
const MAX_CAUSES = 5;
const TITLE_MAX = 120;
// Sentry's own title, cleaned, at most this long: free text an event sender writes (business, 11-30)
const SENTRY_TITLE_MAX = 80;
const NAME_MAX = 200;
const PATH_MAX = 512;
const TIME_MAX = 40;
const ID_MAX = 32;

const LEVELS = ['fatal', 'error', 'warning', 'info', 'debug'];
// GitHub's and Linear's logins and team keys: no '@', no whitespace, at most 39
const LOGIN = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,38}$/;
const SHA = /^[0-9a-f]{40}$/;
const ORG = /^[a-z0-9][a-z0-9-]{0,49}$/;
const ISSUE_ID = /^[0-9]{1,20}$/;
const SHORT_ID = /^[A-Z0-9][A-Z0-9-]{0,31}$/;
const REPO = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9._-]{1,100}$/;
const LINEAR_ID = /^[A-Z][A-Z0-9]{0,9}-[0-9]{1,9}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z$/;
const WHY_NO_COMMITS = ['no-token', 'no-repository', 'not-checked'];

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

// The issue's link, from ids only.
const linkOf = (org, id) => `https://${org}.sentry.io/issues/${id}/`;

// One issue's entry, every field from the allowlist, or a reason it is refused.
function entryOf(i, {org, showNames, window}) {
  if (!isObject(i)) return {problem: 'an issue that is not an object'};
  if (typeof i.id !== 'string' || !ISSUE_ID.test(i.id)) return {problem: 'an issue id that is not Sentry\'s numeric id'};
  if (i.shortId != null && (typeof i.shortId !== 'string' || !SHORT_ID.test(i.shortId))) return {problem: `issue ${i.id}: a short id that is not Sentry's`};
  if (!isCount(i.count) || !isCount(i.users)) return {problem: `issue ${i.id}: counts that are not whole numbers`};
  if (!LEVELS.includes(i.level)) return {problem: `issue ${i.id}: an unknown level`};
  for (const k of ['firstSeen', 'lastSeen']) if (typeof i[k] !== 'string' || !ISO.test(i[k]) || i[k].length > TIME_MAX) return {problem: `issue ${i.id}: ${k} is not a UTC time`};
  const frames = Array.isArray(i.frames) ? i.frames.slice(0, MAX_FRAMES).filter(isObject).map((f) => ({
    file: plain(f.file, PATH_MAX), function: plain(f.function, NAME_MAX), line: Number.isSafeInteger(f.line) && f.line > 0 ? f.line : null
  })).filter((f) => f.file != null) : [];
  const cl = isObject(i.codeLocation) && typeof i.codeLocation.repository === 'string' && REPO.test(i.codeLocation.repository)
    ? {repository: i.codeLocation.repository, path: plain(i.codeLocation.path, PATH_MAX), line: Number.isSafeInteger(i.codeLocation.line) && i.codeLocation.line > 0 ? i.codeLocation.line : null}
    : null;
  // a person named as Sentry gave them: a login, or (only with showNames) a name or address, plain and cut
  const person = (p) => {
    if (typeof p !== 'string' || p === '') return null;
    if (LOGIN.test(p)) return p;
    return showNames === true ? plain(p, 80) : null;
  };
  const sc = isObject(i.suspectCommit) && typeof i.suspectCommit.sha === 'string' && SHA.test(i.suspectCommit.sha)
    ? {sha: i.suspectCommit.sha, author: person(i.suspectCommit.author)} : null;
  const causes = Array.isArray(i.possibleCauses) ? i.possibleCauses.slice(0, MAX_CAUSES).filter((c) => isObject(c) && typeof c.sha === 'string' && SHA.test(c.sha)
    && typeof c.date === 'string' && ISO.test(c.date) && isCount(c.daysBefore)).map((c) => ({sha: c.sha, date: c.date, file: plain(c.file, PATH_MAX), daysBefore: c.daysBefore})) : null;
  const noCommits = WHY_NO_COMMITS.includes(i.noCommits) ? i.noCommits : null;
  if (isObject(i.linear) && isObject(i.linear.match) && typeof i.linear.match.open !== 'boolean') return {problem: `issue ${i.id}: a Linear match without whether it is open`};
  const linear = isObject(i.linear) ? {
    match: isObject(i.linear.match) && typeof i.linear.match.id === 'string' && LINEAR_ID.test(i.linear.match.id)
      ? {id: i.linear.match.id, title: plain(i.linear.match.title, TITLE_MAX), state: plain(i.linear.match.state, 40), open: i.linear.match.open, linkedBySentry: i.linear.match.linkedBySentry === true} : null,
    possibleMatch: typeof i.linear.possibleMatch === 'string' && LINEAR_ID.test(i.linear.possibleMatch) ? i.linear.possibleMatch : null
  } : {match: null, possibleMatch: null};
  const entry = {
    id: i.id,
    shortId: i.shortId != null ? i.shortId : null,
    title: plain(i.title, SENTRY_TITLE_MAX),
    culprit: plain(i.culprit, NAME_MAX),
    level: i.level,
    count: i.count,
    users: i.users,
    firstSeen: i.firstSeen,
    lastSeen: i.lastSeen,
    link: linkOf(org, i.id),
    frames,
    codeLocation: cl,
    owner: {suspectCommit: sc, assignedTo: person(i.assignedTo)},
    possibleCauses: causes,
    noCommits: causes == null ? noCommits : null,
    linear
  };
  entry.draft = draftOf(entry, window);
  return {entry};
}

const short = (sha) => sha.slice(0, 7);
const day = (iso) => iso.slice(0, 10);

// The owner lines, each said as whose claim it is.
function ownerLines(e) {
  const lines = [];
  if (e.owner.suspectCommit != null) {
    lines.push(e.owner.suspectCommit.author != null ? `Sentry's suspect commit names ${e.owner.suspectCommit.author} (${short(e.owner.suspectCommit.sha)}).`
      : `Sentry names a suspect commit (${short(e.owner.suspectCommit.sha)}).`);
  }
  if (e.owner.assignedTo != null) lines.push(`Assigned in Sentry to ${e.owner.assignedTo}.`);
  if (e.possibleCauses != null) {
    for (const c of e.possibleCauses) lines.push(`A possible cause: commit ${short(c.sha)} changed ${c.file != null ? c.file : 'the failing file'} on ${day(c.date)}, ${c.daysBefore} day${c.daysBefore === 1 ? '' : 's'} before this issue was first seen.`);
  } else if (e.noCommits === 'no-token') {
    lines.push('No commit could be checked (no GitHub token).');
  } else if (e.noCommits === 'no-repository') {
    lines.push('No commit could be checked (no repository known for this frame).');
  }
  return lines;
}

// The draft, for the person to copy: a comment on an open matched issue, else
// a new issue (a closed match said in it). Dates, never "the window": the
// draft is read in Linear, where the window means nothing. Plain text built here: Sentry's title fenced as a quote, the
// frames in a code block, the counts said as Sentry's, the link from ids.
function draftOf(e, window) {
  const counts = `${e.count} event${e.count === 1 ? '' : 's'} from ${day(window.from)} to ${day(window.to)}, ${e.users} user${e.users === 1 ? '' : 's'} affected (Sentry's counts)`;
  const frames = e.frames.length === 0 ? [] : ['In-app frames:', '```', ...e.frames.map((f) => `${f.file}${f.line != null ? `:${f.line}` : ''}${f.function != null ? ` in ${f.function}` : ''}`), '```'];
  if (e.linear.match != null && e.linear.match.open) {
    const body = [`New events of ${e.shortId != null ? e.shortId : `Sentry issue ${e.id}`}: ${counts}; last seen ${day(e.lastSeen)}.`, `Sentry issue: ${e.link}`].join('\n');
    return {kind: 'comment', on: e.linear.match.id, body};
  }
  // ("Sentry APP-1F: <its title, cleaned>": marked as Sentry's; the id alone when it gave neither)
  const ref = e.shortId != null ? e.shortId : `issue ${e.id}`;
  const title = cut(e.title != null && e.title !== '' ? `Sentry ${ref}: ${e.title}` : `Sentry ${ref}`, TITLE_MAX);
  const body = ["Sentry's title:", `> ${e.title != null ? e.title : ''}`, '', `${counts}. First seen ${day(e.firstSeen)}, last seen ${day(e.lastSeen)}.`,
    ...frames, ...ownerLines(e), ...(e.linear.match != null ? [`Linear issue ${e.linear.match.id} matched it but is closed.`] : []), `Sentry issue: ${e.link}`].join('\n');
  return {kind: 'issue', title, body};
}

// The one-sentence summary.
function summaryOf(entries, coverage) {
  const n = entries.length;
  const gaps = isObject(coverage) && Array.isArray(coverage.notChecked) && coverage.notChecked.length > 0 ? `; ${coverage.notChecked.length} not checked (see coverage)` : '';
  if (n === 0) return `No Sentry issue in the window${gaps}.`;
  // (four counts that don't overlap: an open match, none, a closed match, a possible match; each said only when it is not 0)
  const matched = entries.filter((e) => e.linear.match != null && e.linear.match.open).length;
  const closed = entries.filter((e) => e.linear.match != null && !e.linear.match.open).length;
  const possible = entries.filter((e) => e.linear.match == null && e.linear.possibleMatch != null).length;
  const clauses = [[matched, 'with a Linear issue (a comment drafted)'], [n - matched - closed - possible, 'with none (an issue drafted)'],
    [closed, 'matched a closed Linear issue (an issue drafted)'], [possible, 'with a possible match to check (an issue drafted)']].filter(([k]) => k > 0);
  return `${n} Sentry issue${n === 1 ? '' : 's'} in the window, most frequent first: ${clauses.map(([k, what]) => `${k} ${what}`).join('; ')}${gaps}.`;
}

// {org, window, issues, coverage, showNames} -> {summary, window, issues, coverage}, or {problem}
function assemble(input) {
  if (!isObject(input)) return {problem: 'the input is not an object'};
  if (typeof input.org !== 'string' || !ORG.test(input.org)) return {problem: 'org is not a Sentry organisation slug'};
  const w = input.window;
  if (!isObject(w) || typeof w.from !== 'string' || !ISO.test(w.from) || typeof w.to !== 'string' || !ISO.test(w.to) || w.from > w.to) return {problem: 'window is not {from, to}, two UTC times in order'};
  const window = {from: w.from, to: w.to};
  if (!Array.isArray(input.issues) || input.issues.length > MAX_ISSUES) return {problem: `issues is not a list of at most ${MAX_ISSUES}`};
  const entries = [];
  for (const i of input.issues) {
    const r = entryOf(i, {org: input.org, showNames: input.showNames === true, window});
    if (r.problem != null) return {problem: r.problem};
    entries.push(r.entry);
  }
  entries.sort((a, b) => b.count - a.count);
  const coverage = isObject(input.coverage) ? {
    issuesListed: isCount(input.coverage.issuesListed) ? input.coverage.issuesListed : entries.length,
    calls: isCount(input.coverage.calls) ? input.coverage.calls : null,
    deadlineHit: input.coverage.deadlineHit === true,
    notChecked: Array.isArray(input.coverage.notChecked) ? input.coverage.notChecked.slice(0, 50).filter(isObject).map((n) => ({
      id: typeof n.id === 'string' && ISSUE_ID.test(n.id) ? n.id : null, what: plain(n.what, NAME_MAX)
    })).filter((n) => n.what != null) : []
  } : {issuesListed: entries.length, calls: null, deadlineHit: false, notChecked: []};
  return {output: {summary: summaryOf(entries, coverage), window, issues: entries, coverage}};
}

module.exports = {assemble, plain, cut, MAX_ISSUES};
