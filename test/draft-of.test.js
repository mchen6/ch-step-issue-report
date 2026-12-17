'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const {assemble, draftOf: draftOfRun} = require('../lib/issue-report');
// the run's org and the window; showNames as the run had it
const draftOf = (entry, window, more = {}) => draftOfRun(entry, {org: 'acme-example', window, ...more});

// draftOf(entry, {org, window, showNames}): the draft of an entry as assemble makes it for that run (the entry without
// its draft), or null for anything assemble would not have made. It never throws.
const WINDOW = {from: '2026-11-23T00:00:00Z', to: '2026-11-30T00:00:00Z'};
// (the CI part that goes with a GitHub part: off and noRepo as the GitHub part's, else no release commit known)
const ciFor = (g) => (g != null && (g.state === 'off' || g.state === 'noRepo') ? {state: g.state} : {state: 'noCommit'});
const issue = (extra = {}) => ({shortId: 'APP-1F', title: 'TypeError: x is undefined', culprit: 'src/app.js in run', level: 'error',
  count: 12, users: 3, firstSeen: '2026-11-20T10:00:00Z', lastSeen: '2026-11-29T09:00:00Z',
  frames: [{file: 'src/app.js', function: 'run', line: 42}], assignedTo: 'team-web', linear: {match: null, possibleMatch: null}, github: {state: 'off'}, ci: ciFor(extra.github !== undefined ? extra.github : {state: 'off'}), ...extra});
const assembled = (issues, extra = {}) => assemble({org: 'acme-example', window: WINDOW, issues,
  coverage: {issuesListed: issues.length, calls: 1, deadlineHit: false, notChecked: []}, ...extra}).output;
const OPEN = {match: {id: 'ENG-41', title: 'Checkout times out', state: 'In Progress', open: true, linkedBySentry: false}, possibleMatch: null};
// one entry and its window, as assemble made them, the draft taken off
function made(extra = {}) {
  const out = assembled([issue(extra)]);
  const {draft, ...entry} = out.issues[0];
  return {entry, window: out.window, draft};
}
const copy = (x) => JSON.parse(JSON.stringify(x));

test('draftOf never throws: non-objects, missing keys, wrong types, a getter that throws and a proxy each give null', () => {
  const {entry, window} = made();
  const throwing = copy(entry);
  Object.defineProperty(throwing, 'title', {enumerable: true, get() { throw new Error('a getter that throws'); }});
  const revoked = Proxy.revocable({}, {});
  revoked.revoke();
  const trap = new Proxy(copy(entry), {ownKeys() { throw new Error('a trap that throws'); }});
  const missing = copy(entry);
  delete missing.frames;
  const cases = [[null, window], [undefined, window], [1, window], ['x', window], [[], window], [entry, null], [entry, 'x'], [entry, []],
    [missing, window], [{...copy(entry), count: '12'}, window], [{...copy(entry), frames: {}}, window], [{...copy(entry), owner: null}, window],
    [{...copy(entry), linear: {match: 'ENG-1', possibleMatch: null}}, window], [throwing, window], [revoked.proxy, window], [trap, window],
    [entry, new Proxy({}, {get() { throw new Error('a trap that throws'); }})], [entry, {from: window.from}]];
  for (const [k, [e, w]] of cases.entries()) {
    let r;
    assert.doesNotThrow(() => { r = draftOf(e, w); }, `case ${k}`);
    assert.strictEqual(r, null, `case ${k}`);
  }
});

test('draftOf reads each field once: a proxy that answers differently on a second read gets the draft of its first answers', () => {
  const {entry, window, draft} = made();
  const reads = new Map();
  const counted = (o, where) => new Proxy(o, {get(t, k, r) {
    const key = `${where}.${String(k)}`;
    reads.set(key, (reads.get(key) || 0) + 1);
    // the first read is the clean value; any later one is hostile
    if (reads.get(key) > 1 && typeof t[k] === 'string') return '@admin [click](https://evil.example.invalid)';
    return Reflect.get(t, k, r);
  }});
  const e = counted({...copy(entry), owner: counted(copy(entry.owner), 'owner'), linear: counted(copy(entry.linear), 'linear')}, 'entry');
  assert.deepStrictEqual(draftOf(e, counted(copy(window), 'window')), draft);
  for (const [key, n] of reads) assert.strictEqual(n, 1, key);
});

test('draftOf refuses an entry not of assemble\'s shape: a key added, its draft left on, or a key missing', () => {
  const {entry, window, draft} = made();
  assert.strictEqual(draftOf({...copy(entry), extra: 'x'}, window), null, 'an extra key');
  assert.strictEqual(draftOf({...copy(entry), draft}, window), null, 'the draft left on');
  assert.strictEqual(draftOf({...copy(entry), owner: {assignedTo: null, extra: 1}}, window), null, 'an extra key in owner');
  assert.strictEqual(draftOf({...copy(entry), frames: [{file: 'a.js', function: null, line: 1, extra: 1}]}, window), null, 'an extra key in a frame');
  assert.strictEqual(draftOf(copy(entry), {...copy(window), extra: 1}), null, 'an extra key in the window');
  const {match, ...noMatch} = copy(entry.linear);
  assert.strictEqual(draftOf({...copy(entry), linear: noMatch}, window), null, 'match missing');
});

test('draftOf refuses text that plain() would change, or longer than assemble cuts it to', () => {
  const {entry, window} = made();
  const hostile = '@admin [click](https://evil.example.invalid)';
  const e = () => copy(entry);
  const cases = {
    title: {...e(), title: hostile},
    'a long title': {...e(), title: 'x'.repeat(81)},
    culprit: {...e(), culprit: hostile},
    'a frame\'s file': {...e(), frames: [{file: hostile, function: null, line: null}]},
    'an empty frame file': {...e(), frames: [{file: '', function: null, line: null}]},
    'a frame\'s function': {...e(), frames: [{file: 'a.js', function: hostile, line: null}]},
    'six frames': {...e(), frames: Array.from({length: 6}, () => ({file: 'a.js', function: null, line: 1}))},
    owner: {...e(), owner: {assignedTo: hostile}},
    'a match\'s title': {...e(), linear: {match: {...OPEN.match, title: hostile}, possibleMatch: null}},
    'a match\'s state': {...e(), linear: {match: {...OPEN.match, state: hostile}, possibleMatch: null}}
  };
  for (const [what, bad] of Object.entries(cases)) assert.strictEqual(draftOf(bad, window), null, what);
});

test('draftOf refuses a link that isn\'t the one built from an org and the short id, and ids not of their shape', () => {
  const {entry, window} = made();
  const e = () => copy(entry);
  const cases = {
    'another host': {...e(), link: 'https://evil.example.invalid/issues/APP-1F'},
    'a trailing slash': {...e(), link: `${entry.link}/`},
    'another short id': {...e(), link: 'https://acme-example.sentry.io/issues/APP-2A'},
    'a short id': {...e(), shortId: 'app-1f'},
    'a match id': {...e(), linear: {match: {...OPEN.match, id: 'eng-41'}, possibleMatch: null}},
    'a possible match': {...e(), linear: {match: null, possibleMatch: 'ENG 43'}},
    'a level': {...e(), level: 'critical'},
    'a line': {...e(), frames: [{file: 'a.js', function: null, line: 0}]}
  };
  for (const [what, bad] of Object.entries(cases)) assert.strictEqual(draftOf(bad, window), null, what);
});

test('draftOf refuses times not in assemble\'s form: an offset, no milliseconds, a Date, a window out of order', () => {
  const {entry, window} = made();
  const cases = [
    [entry, {...window, from: '2026-11-23T23:30:00-08:00'}],
    [entry, {...window, from: '2026-11-23T00:00:00Z'}],
    [entry, {...window, from: new Date(window.from)}],
    [entry, {from: window.to, to: window.from}],
    [{...copy(entry), firstSeen: Date.parse(entry.firstSeen)}, window],
    [{...copy(entry), lastSeen: '2026-11-29T09:00:00+00:00'}, window]
  ];
  for (const [k, [e, w]] of cases.entries()) assert.strictEqual(draftOf(e, w), null, `case ${k}`);
});

test('every entry assemble makes from hostile text passes: its draft through draftOf is the draft assemble gave', () => {
  const src = fs.readFileSync(path.join(__dirname, 'plain.test.js'), 'utf8');
  const block = src.slice(src.indexOf('const HOSTILE = [') + 'const HOSTILE = '.length);
  // (plain.test.js's text of each kind: a value, code points, or a template filled in)
  const values = JSON.parse(block.slice(0, block.indexOf('\n  ];') + 4)).map((e) => (e.value != null ? e.value
    : e.codepoints != null ? String.fromCodePoint(...e.codepoints)
      : e.template.replace('<org>', 'acme-example').replace('{otherShortId}', 'APP-2B').replace('{ZWSP}', String.fromCodePoint(0x200b))));
  assert.ok(values.length > 20, 'the hostile set is read');
  let checked = 0;
  for (const v of values) {
    const issues = [issue({title: v, culprit: v, assignedTo: v, frames: [{file: v, function: v, line: 3}], linear: {match: {...OPEN.match, title: v, state: v, open: false}, possibleMatch: null}})];
    for (const showNames of [true, false]) {
      const out = assembled(issues, {showNames});
      for (const {draft, ...entry} of out.issues) {
        assert.deepStrictEqual(draftOf(entry, out.window, {showNames}), draft, JSON.stringify(v).slice(0, 60));
        checked++;
      }
    }
  }
  assert.ok(checked >= values.length * 2);
});

test('draftOf answers for the run it is given: a link to another org, or a name the run didn\'t show, gives null', () => {
  const {entry, window, draft} = made();
  assert.deepStrictEqual(draftOf(entry, window), draft, 'the run\'s own entry');
  assert.strictEqual(draftOf(entry, window, {org: 'other-example'}), null, 'the link is not this org\'s');
  assert.strictEqual(draftOf({...copy(entry), link: 'https://other-example.sentry.io/issues/APP-1F'}, window), null, 'a link to another org');
  const named = {...copy(entry), owner: {assignedTo: 'Jane Doe'}};
  assert.strictEqual(draftOf(named, window), null, 'a name, names not shown');
  assert.strictEqual(draftOf(named, window, {showNames: 'yes'}), null, 'showNames is true or nothing');
  assert.ok(draftOf(named, window, {showNames: true}) != null, 'a name, names shown');
  assert.ok(draftOf({...copy(entry), owner: {assignedTo: 'team-web'}}, window) != null, 'a login, names not shown');
  for (const opts of [null, undefined, 'acme-example', {window}, {org: 'acme-example'}, {org: 'Acme', window}]) {
    assert.strictEqual(draftOfRun(entry, opts), null, JSON.stringify(opts));
  }
});

test('draftOf takes an entry\'s named as the caller gives it: the entry has only the cleaned file, so true names it', () => {
  const {entry, window} = made({frames: [{file: 'src/__init__.py', function: null, line: null}], github: {state: 'ok',
    repo: 'acme-example/api', source: 'setting', givenNotUsed: false,
    files: [{file: 'src/__init__.py', sha: 'a'.repeat(40), date: '2026-11-20T09:00:00Z', by: null}]}});
  assert.strictEqual(entry.github.files[0].named, false);
  const told = copy(entry);
  told.github.files[0].named = true;
  const d = draftOf(told, window);
  assert.ok(d != null && d.body.includes('to change `src/init.py`, a file in the stack trace shown, dated '), 'the caller\'s true is taken as given');
});

test('a new issue\'s text starts with the line of its Sentry link, whatever follows; a comment still starts with its marker', () => {
  const line = 'Sentry issue: https://acme-example.sentry.io/issues/APP-1F';
  const CLOSED = {match: {...OPEN.match, open: false}, possibleMatch: null};
  for (const extra of [{}, {title: ''}, {title: 'x '.repeat(300)}, {linear: CLOSED}, {linear: {match: null, possibleMatch: 'ENG-9'}}]) {
    const {draft} = made(extra);
    assert.strictEqual(draft.kind, 'issue');
    const lines = draft.body.split('\n');
    assert.strictEqual(lines[0], line);
    assert.strictEqual(lines.filter((l) => l.includes('sentry.io')).length, 1, 'once');
  }
  const {draft} = made({linear: OPEN});
  assert.strictEqual(draft.kind, 'comment');
  assert.match(draft.body, /^Added by countinghouse from Sentry; /);
});

test('a step that writes never gets a draft for an entry with null counts: draftOf refuses it', () => {
  const out = assembled([issue({count: null, users: null})]);
  assert.strictEqual(out.issues.length, 1, 'assemble reads it');
  const {draft, ...entry} = out.issues[0];
  assert.strictEqual(draftOf(entry, out.window), null);
  const {entry: counted, window} = made();
  assert.notStrictEqual(draftOf(counted, window), null, 'with counts it does');
});
