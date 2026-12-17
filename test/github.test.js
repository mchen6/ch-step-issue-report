'use strict';
// Each entry's GitHub part: what the scenario read about the last commits to the stack trace's files, checked here and said
// in a new issue's body; the run-wide states said once, in the summary.
const test = require('node:test');
const assert = require('node:assert');
const {assemble, draftOf} = require('../lib/issue-report');

const WINDOW = {from: '2026-11-23T00:00:00Z', to: '2026-11-30T00:00:00Z'};
const FIRST = '2026-11-20T10:00:00Z';
const SHA = (c) => c.repeat(40);
const frame = (file) => ({file, function: null, line: null});
// (the CI part that goes with a GitHub part: off and noRepo as the GitHub part's, else no release commit known)
const ciFor = (g) => (g != null && (g.state === 'off' || g.state === 'notAllowed' || g.state === 'noRepo') ? {state: g.state} : {state: 'noCommit'});
const issue = (github, extra = {}) => ({shortId: 'APP-1F', title: 'TypeError: x is undefined', culprit: null, level: 'error', count: 12, users: 3,
  firstSeen: FIRST, lastSeen: '2026-11-29T09:00:00Z', frames: [frame('src/a.js'), frame('src/b.js'), frame('src/a.js'), frame('src/c.js'), frame('src/d.js')],
  assignedTo: null, linear: {match: null, possibleMatch: null}, github, ci: ciFor(github), ...extra});
const run = (issues) => assemble({org: 'acme-example', window: WINDOW, issues,
  coverage: {issuesListed: issues.length, calls: 1, deadlineHit: false, notChecked: []}}).output;
const one = (github, extra) => run([issue(github, extra)]);
const body = (out) => out.issues[0].draft.body.split('\n');
const fromSetting = (more = {}) => ({repo: 'acme-example/api', source: 'setting', givenNotUsed: false, ...more});
const commit = (file, date, by = null, sha = SHA('a')) => ({file, sha, date, by});
const UNREADABLE = "an answer this module can't read";
const refused = (out) => out.issues.length === 0 && out.coverage.notChecked.length === 1 && out.coverage.notChecked[0].what === UNREADABLE;

test('ok: one line a file, with its login only from the setting; the days are whole UTC calendar days (0, 1, N)', () => {
  const out = one({state: 'ok', ...fromSetting(), files: [
    commit('src/a.js', '2026-11-20T00:30:00Z', 'jdoe'),
    commit('src/b.js', '2026-11-19T23:00:00Z', 'dependabot[bot]', SHA('b')),
    commit('src/c.js', '2026-11-10T08:00:00.5Z', null, SHA('c'))]});
  const lines = body(out);
  assert.ok(lines.includes(`The last commit on the default branch to change \`src/a.js\`, a file in the stack trace shown, dated no later than when this issue was first seen: aaaaaaa by jdoe, on 2026-11-20 (the same day).`), lines.join('\n'));
  assert.ok(lines.includes(`The last commit on the default branch to change \`src/b.js\`, a file in the stack trace shown, dated no later than when this issue was first seen: bbbbbbb by dependabot[bot], on 2026-11-19 (1 day before).`), 'a commit 11 hours before, on the day before, is 1 day');
  assert.ok(lines.includes(`The last commit on the default branch to change \`src/c.js\`, a file in the stack trace shown, dated no later than when this issue was first seen: ccccccc, on 2026-11-10 (10 days before).`), 'no login: the form without "by"');
  assert.ok(lines.includes('Repository: `acme-example/api`, from your settings.'));
  const at = (s) => lines.findIndex((l) => l.startsWith(s));
  const of = (file) => at(`The last commit on the default branch to change \`${file}\``);
  assert.ok(of('src/a.js') < of('src/b.js') && of('src/b.js') < of('src/c.js') && of('src/c.js') < at('Repository:'), 'in file order, then the repository once');
  assert.ok(at('Sentry issue:') === 0 && at('Repository:') > 0, 'the Sentry link first');
  assert.deepStrictEqual(out.issues[0].github.files.map((f) => f.date), ['2026-11-20T00:30:00.000Z', '2026-11-19T23:00:00.000Z', '2026-11-10T08:00:00.500Z'], 'times re-made with milliseconds');
});

test('ok from the agent\'s input: no login, "as given for this run"; a login with source given is refused, here and by draftOf', () => {
  const given = {repo: 'Acme-Example/API', source: 'given', givenNotUsed: false};
  const out = one({state: 'ok', ...given, files: [commit('src/a.js', '2026-11-15T00:00:00Z')]});
  assert.ok(body(out).includes('The last commit on the default branch to change `src/a.js`, a file in the stack trace shown, dated no later than when this issue was first seen: aaaaaaa, on 2026-11-15 (5 days before).'));
  assert.ok(body(out).includes('Repository: `Acme-Example/API`, as given for this run.'), 'the repository as its source gives it');
  assert.ok(refused(one({state: 'ok', ...given, files: [commit('src/a.js', '2026-11-15T00:00:00Z', 'jdoe')]})), 'a login with source given');
  const {draft, ...entry} = out.issues[0];
  assert.deepStrictEqual(draftOf(entry, {org: 'acme-example', window: out.window}), draft);
  const withLogin = {...entry, github: {...entry.github, files: [{...entry.github.files[0], by: 'jdoe'}]}};
  assert.strictEqual(draftOf(withLogin, {org: 'acme-example', window: out.window}), null, 'draftOf refuses a login with source given');
});

test('givenNotUsed: its line, only with source setting', () => {
  const out = one({state: 'noHistory', ...fromSetting({givenNotUsed: true})});
  assert.ok(body(out).includes('A different repository was given for this run; the one in your settings was used.'));
  assert.ok(!one({state: 'noHistory', ...fromSetting()}).issues[0].draft.body.includes('A different repository'));
  assert.ok(refused(one({state: 'noHistory', repo: 'acme-example/api', source: 'given', givenNotUsed: true})));
});

test('noHistory says how many files it read: the 1 file, the 2 files, the 3 files, the first 3 files (a file in two frames once)', () => {
  // business's words (12-17): GitHub found no commit to them, which is true too of a path that isn't in the repository
  const lineOf = (files) => `GitHub found no commit on the default branch of \`acme-example/api\` to ${files} in the stack trace shown in the year before the issue was first seen.`;
  const cases = [[[frame('src/a.js'), frame('src/a.js')], lineOf('the 1 file')],
    [[frame('src/a.js'), frame('src/b.js'), frame('src/a.js')], lineOf('the 2 files')],
    [[frame('src/a.js'), frame('src/b.js'), frame('src/c.js')], lineOf('the 3 files')],
    [[frame('src/a.js'), frame('src/b.js'), frame('src/c.js'), frame('src/d.js')], lineOf('the first 3 files')]];
  for (const [frames, line] of cases) assert.ok(body(one({state: 'noHistory', ...fromSetting()}, {frames})).includes(line), line);
});

test('unread says which files it asked: the file, not every file, not every one of the first 3 (a file in two frames once)', () => {
  const lineOf = (why) => `No commit could be checked (${why} could be looked up on GitHub).`;
  const cases = [[[frame('src/a.js'), frame('src/a.js')], "No commit could be checked (the file in the stack trace shown couldn't be looked up on GitHub)."],
    [[frame('src/a.js'), frame('src/b.js'), frame('src/a.js')], lineOf('not every file in the stack trace shown')],
    [[frame('src/a.js'), frame('src/b.js'), frame('src/c.js')], lineOf('not every file in the stack trace shown')],
    [[frame('src/a.js'), frame('src/b.js'), frame('src/c.js'), frame('src/d.js')], lineOf('not every one of the first 3 files in the stack trace shown')]];
  for (const [frames, line] of cases) {
    const lines = body(one({state: 'unread', ...fromSetting()}, {frames}));
    assert.deepStrictEqual(lines.filter((l) => l.startsWith('No commit could be checked')), [line], line);
  }
});

test('the per-entry lines: no repository set, not every file looked up on GitHub, no file to check (no frame, or none left once made plain)', () => {
  assert.ok(body(one({state: 'noRepo', why: 'unset'})).includes('No commit could be checked (no GitHub repository is set for this Sentry project).'));
  const noFile = "No commit could be checked (the stack trace shown gives no file to check).";
  assert.ok(body(one({state: 'noFiles'}, {frames: []})).includes(noFile));
  assert.ok(body(one({state: 'noFiles'}, {frames: [frame(' ' + String.fromCodePoint(0x200b) + ' ')]})).includes(noFile), 'every frame cleans to empty');
  assert.ok(!body(one({state: 'unread', ...fromSetting()})).some((l) => l.startsWith('Repository:')), 'no repository line without commits');
});

test('off and an unreadable setting: nothing on the entry, one line in the summary however many entries', () => {
  const off = run([issue({state: 'off'}), issue({state: 'off'}, {shortId: 'APP-2A'})]);
  assert.strictEqual(off.summary, '2 Sentry issues in the window, most frequent first: 2 with none (an issue drafted). No commit was checked in this run (no GitHub token).');
  const bad = run([issue({state: 'noRepo', why: 'unreadable'}), issue({state: 'noRepo', why: 'unreadable'}, {shortId: 'APP-2A'})]);
  assert.strictEqual(bad.summary, '2 Sentry issues in the window, most frequent first: 2 with none (an issue drafted). No commit was checked in this run: the githubRepos setting '
    + 'couldn\'t be read. Each entry is <Sentry project>=<owner>/<repository>, with :<folder> after it if needed, and entries are separated by ";".');
  for (const out of [off, bad]) {
    for (const e of out.issues) assert.ok(!/commit|GitHub|repository/i.test(e.draft.body), e.draft.body);
  }
  assert.ok(!run([issue({state: 'noRepo', why: 'unset'})]).summary.includes('No commit was checked'));
});

test('a comment on an open match carries no GitHub line', () => {
  const out = one({state: 'ok', ...fromSetting(), files: [commit('src/a.js', '2026-11-15T00:00:00Z', 'jdoe')]},
    {linear: {match: {id: 'ENG-41', title: 'x', state: 'Todo', open: true, linkedBySentry: false}, possibleMatch: null}});
  assert.strictEqual(out.issues[0].draft.kind, 'comment');
  assert.ok(!/commit|Repository/.test(out.issues[0].draft.body));
});

test('a file is one of the first 3 distinct frame files, in frame order, each once; the frame\'s own text, made plain the same way', () => {
  const ok = (files, frames) => one({state: 'ok', ...fromSetting(), files}, frames ? {frames} : {});
  const d = '2026-11-15T00:00:00Z';
  assert.strictEqual(ok([commit('src/c.js', d)]).issues.length, 1, 'the third distinct file (frames a, b, a, c)');
  assert.deepStrictEqual(ok([commit('webpack:///./src/App.js', d)], [frame('webpack:///./src/App.js')]).issues[0].github.files[0].file, './src/App.js');
  for (const [k, files] of [[[commit('src/d.js', d)]], [[commit('src/b.js', d), commit('src/a.js', d)]], [[commit('src/a.js', d), commit('src/a.js', d)]],
    [[commit('src/x.js', d)]], [[]], [[commit('src/a.js', d), commit('src/b.js', d), commit('src/c.js', d), commit('src/a.js', d)]]].entries()) {
    assert.ok(refused(ok(files[0])), `case ${k}`);
  }
});

test('each GitHub value is checked: anything it can\'t read sends the Sentry issue to notChecked, never "no commits"', () => {
  const d = '2026-11-15T00:00:00Z';
  const okWith = (f, more = {}) => ({state: 'ok', ...fromSetting(more), files: [{...commit('src/a.js', d, 'jdoe'), ...f}]});
  const bad = [undefined, null, 'off', {}, {state: 'maybe'}, {state: 'off', why: 'unset'}, {state: 'noRepo'}, {state: 'noRepo', why: 'other'},
    {state: 'unread', repo: 'acme-example/api', source: 'setting'}, {state: 'unread', ...fromSetting({source: 'both'})},
    {state: 'unread', ...fromSetting({givenNotUsed: 'no'})}, {state: 'unread', ...fromSetting({repo: 'acme-example'})},
    {state: 'unread', ...fromSetting({repo: 'acme-example/..'})}, {state: 'unread', ...fromSetting({repo: '-acme/api'})},
    {state: 'unread', ...fromSetting({repo: 'acme/api extra'})}, {state: 'noHistory', ...fromSetting(), files: []},
    {state: 'ok', ...fromSetting()}, okWith({sha: 'A'.repeat(40)}), okWith({sha: 'a'.repeat(39)}), okWith({date: '2026-11-20T10:00:01Z'}),
    okWith({date: '2025-11-20T09:59:59Z'}), okWith({date: '2026-02-30T00:00:00Z'}), okWith({date: 7}), okWith({by: '@jdoe'}),
    okWith({by: 'j doe'}), okWith({by: 'jdoe@acme.invalid'}), okWith({by: 'x'.repeat(40)}), okWith({by: ''}), okWith({extra: 1}),
    {...okWith({}), extra: 1}];
  for (const [k, github] of bad.entries()) assert.ok(refused(one(github)), `case ${k}: ${JSON.stringify(github)}`);
  const missing = issue(null);
  delete missing.github;
  assert.ok(refused(run([missing])), 'no github block');
  assert.ok(refused(one({state: 'noFiles'})), 'noFiles with frame files');
  for (const s of [{state: 'unread', ...fromSetting()}, {state: 'noHistory', ...fromSetting()}]) assert.ok(refused(one(s, {frames: []})), `${s.state} with no file`);
  assert.strictEqual(one(okWith({date: '2025-11-20T10:00:00Z'})).issues.length, 1, 'one calendar year before, to the second');
  assert.strictEqual(one(okWith({date: FIRST})).issues.length, 1, 'at first seen');
});

test('draftOf gives assemble\'s draft for every state, and refuses an entry a state could not have made', () => {
  const d = '2026-11-15T00:00:00Z';
  const states = [[{state: 'off'}], [{state: 'noRepo', why: 'unset'}], [{state: 'noRepo', why: 'unreadable'}], [{state: 'unread', ...fromSetting()}],
    [{state: 'noHistory', ...fromSetting({givenNotUsed: true})}], [{state: 'noFiles'}, {frames: []}],
    [{state: 'ok', ...fromSetting(), files: [commit('src/a.js', d, 'jdoe'), commit('src/c.js', d)]}]];
  for (const [github, extra] of states) {
    const out = one(github, extra);
    const {draft, ...entry} = out.issues[0];
    assert.deepStrictEqual(draftOf(entry, {org: 'acme-example', window: out.window}), draft, github.state);
  }
  const out = one({state: 'ok', ...fromSetting(), files: [commit('src/a.js', d, 'jdoe')]});
  const {draft, ...entry} = out.issues[0];
  const swap = (g) => draftOf({...entry, github: {...entry.github, ...g}}, {org: 'acme-example', window: out.window});
  assert.strictEqual(swap({files: [{...entry.github.files[0], file: 'src/d.js'}]}), null, 'a file past the first 3');
  assert.strictEqual(swap({files: [{...entry.github.files[0], date: '2026-11-15T00:00:00Z'}]}), null, 'a time not in assemble\'s shape');
  assert.strictEqual(swap({source: 'given', givenNotUsed: true, files: [{...entry.github.files[0], by: null}]}), null, 'givenNotUsed with source given');
  assert.strictEqual(draftOf({...entry, github: {state: 'noFiles'}}, {org: 'acme-example', window: out.window}), null, 'noFiles with frames');
});

test('every entry, in every state, matches entry.schema.json; the schema refuses a login with source given', () => {
  const Ajv2020 = require('ajv/dist/2020');
  const validate = new Ajv2020({strict: true, allErrors: true}).compile(require('../entry.schema.json'));
  const d = '2026-11-15T00:00:00Z';
  const states = [[{state: 'off'}], [{state: 'noRepo', why: 'unreadable'}], [{state: 'unread', ...fromSetting()}], [{state: 'noFiles'}, {frames: []}],
    [{state: 'noHistory', repo: 'acme-example/api', source: 'given', givenNotUsed: false}],
    [{state: 'ok', ...fromSetting(), files: [commit('src/a.js', d, 'jdoe_acme'), commit('src/b.js', d), commit('src/c.js', d, 'renovate[bot]')]}]];
  let entry;
  for (const [github, extra] of states) {
    const {draft, ...e} = one(github, extra).issues[0];
    assert.ok(validate(e) && draft != null, `${github.state}: ${JSON.stringify(validate.errors)}`);
    entry = e;
  }
  const given = {...entry, github: {...entry.github, source: 'given'}};
  assert.ok(!validate(given), 'a login with source given');
  assert.ok(validate({...given, github: {...given.github, files: given.github.files.map((f) => ({...f, by: null}))}}), 'the same with no login');
  assert.ok(!validate({...given, github: {...given.github, givenNotUsed: true, files: given.github.files.map((f) => ({...f, by: null}))}}), 'givenNotUsed with source given');
});

test('the year before first seen is one calendar year, from yearBefore: Feb 29 rolls to Mar 1; 366 days across a leap day', () => {
  const {yearBefore} = require('../lib/issue-report');
  assert.strictEqual(yearBefore('2028-02-29T10:00:00.000Z'), '2027-03-01T10:00:00.000Z');
  assert.strictEqual(yearBefore('2028-03-01T00:00:00.000Z'), '2027-03-01T00:00:00.000Z');
  const at = (firstSeen, date) => one({state: 'ok', ...fromSetting(), files: [commit('src/a.js', date)]}, {firstSeen}).issues.length;
  assert.strictEqual(at('2028-02-29T10:00:00Z', '2027-03-01T10:00:00Z'), 1, 'Feb 29: from Mar 1 of the year before');
  assert.strictEqual(at('2028-02-29T10:00:00Z', '2027-03-01T09:59:59Z'), 0);
  assert.strictEqual(at('2028-03-01T00:00:00Z', '2027-03-01T00:00:00Z'), 1, 'Mar 1');
  assert.strictEqual(at('2028-03-10T00:00:00Z', '2027-03-10T12:00:00Z'), 1, '366 days before, across Feb 29');
});

test('commitFiles: the raw file texts to ask, from the raw frames; what it gives, assemble and draftOf take', () => {
  const {commitFiles} = require('../lib/issue-report');
  const frames = [frame('src/a.js'), frame(' ' + String.fromCodePoint(0x200b) + ' '), frame('app:///main.js'), frame('main.js'), frame('src/b.js'), frame('src/c.js')];
  assert.deepStrictEqual(commitFiles(frames), ['src/a.js', 'app:///main.js', 'src/b.js'], 'empty once made plain left out; a file made plain twice asked once, as first given');
  assert.deepStrictEqual(commitFiles([frame('a.js'), frame('b.js'), frame('c.js'), frame('d.js'), frame('e.js'), frame('f.js')]).length, 3);
  assert.deepStrictEqual(commitFiles([frame('a.js'), frame('a.js'), frame('a.js'), frame('a.js'), frame('a.js'), frame('b.js')]), ['a.js'], 'only the first 5 frames');
  assert.deepStrictEqual(commitFiles([]), []);
  for (const bad of [null, 'x', [{file: 7}], [{file: 'a.js', line: -1}]]) assert.strictEqual(commitFiles(bad), null);
  const out = one({state: 'ok', ...fromSetting(), files: commitFiles(frames).map((f) => commit(f, '2026-11-15T00:00:00Z', 'jdoe'))}, {frames});
  assert.strictEqual(out.issues.length, 1, 'assemble takes every file commitFiles gives');
  const {draft, ...entry} = out.issues[0];
  assert.deepStrictEqual(draftOf(entry, {org: 'acme-example', window: out.window}), draft, 'and draftOf (checkedEntry) takes the entry');
  assert.deepStrictEqual(entry.github.files.map((f) => f.file), ['src/a.js', 'main.js', 'src/b.js']);
});

test('off and an unreadable setting are the whole run\'s: mixed with any other state, the run is refused', () => {
  const OFF = 'github is off for some issues and not others';
  const UNREADABLE_MIX = "github says the repository setting couldn't be read for some issues and not others";
  const d = '2026-11-15T00:00:00Z';
  const ok = {state: 'ok', ...fromSetting(), files: [commit('src/a.js', d)]};
  for (const [a, b, problem] of [[{state: 'off'}, ok, OFF], [ok, {state: 'off'}, OFF], [{state: 'noRepo', why: 'unreadable'}, ok, UNREADABLE_MIX],
    [{state: 'off'}, {state: 'noRepo', why: 'unreadable'}, OFF], [{state: 'off'}, {state: 'noRepo', why: 'unset'}, OFF],
    [{state: 'noRepo', why: 'unreadable'}, {state: 'noFiles'}, UNREADABLE_MIX]]) {
    const r = assemble({org: 'acme-example', window: WINDOW, issues: [issue(a), issue(b, {shortId: 'APP-2A', ...(b.state === 'noFiles' ? {frames: []} : {})})],
      coverage: {issuesListed: 2, calls: 1, deadlineHit: false, notChecked: []}});
    assert.strictEqual(r.problem, problem, `${a.state} with ${b.state}`);
  }
  for (const s of [{state: 'off'}, {state: 'noRepo', why: 'unreadable'}]) {
    assert.strictEqual(run([issue(s), issue(s, {shortId: 'APP-2A', frames: []})]).issues.length, 2, `${s.state} on every issue, one with no file`);
  }
  assert.strictEqual(run([issue({state: 'noRepo', why: 'unset'}), issue(ok, {shortId: 'APP-2A'})]).issues.length, 2, 'per-issue states mix freely');
});

const NOT_ALLOWED_LINE = 'No commit was checked: no GitHub key is allowed for this run\'s calls (countinghouse\'s log says why).';
const NOT_ALLOWED_RUN = 'No commit was checked in this run: no GitHub key is allowed for these calls (none is set up for them, or the one set up is '
  + 'for something else); countinghouse\'s log, from when the module loaded, says which.';

test('notAllowed: its line on each entry, and its line once in the summary however many entries; nothing says a file was looked up', () => {
  const out = run([issue({state: 'notAllowed'}), issue({state: 'notAllowed'}, {shortId: 'APP-2A', frames: []})]);
  assert.strictEqual(out.summary, `2 Sentry issues in the window, most frequent first: 2 with none (an issue drafted). ${NOT_ALLOWED_RUN}`);
  for (const e of out.issues) {
    const lines = e.draft.body.split('\n');
    assert.strictEqual(lines.filter((l) => l === NOT_ALLOWED_LINE).length, 1, e.draft.body);
    assert.ok(!lines.some((l) => l.startsWith('No commit could be checked') || /looked up|Repository:/.test(l)), e.draft.body);
  }
  // no key at all keeps its own line, in the summary only
  const off = run([issue({state: 'off'})]);
  assert.ok(off.summary.endsWith('No commit was checked in this run (no GitHub token).') && !off.summary.includes('allowed'));
  assert.ok(!off.issues[0].draft.body.includes('No commit'));
  // with no repository set, neither run line
  const unset = run([issue({state: 'noRepo', why: 'unset'})]);
  assert.ok(!unset.summary.includes('No commit was checked'), unset.summary);
});

test('notAllowed: draftOf gives assemble\'s draft, the entry matches entry.schema.json, and it is the whole run\'s: mixed with any other state, the run is refused', () => {
  const Ajv2020 = require('ajv/dist/2020');
  const validate = new Ajv2020({strict: true, allErrors: true}).compile(require('../entry.schema.json'));
  const out = one({state: 'notAllowed'});
  const {draft, ...entry} = out.issues[0];
  assert.deepStrictEqual(draftOf(entry, {org: 'acme-example', window: out.window}), draft);
  assert.ok(validate(entry), JSON.stringify(validate.errors));
  assert.ok(!validate({...entry, github: {state: 'notAllowed', repo: 'acme-example/api'}}), 'notAllowed carries no repository');
  const step = require('../schema.json').issueReportService.assemble;
  const input = {org: 'acme-example', window: WINDOW, issues: [issue({state: 'notAllowed'})], coverage: {issuesListed: 1, calls: 1, deadlineHit: false, notChecked: []}};
  const loose = new Ajv2020({strict: false});
  assert.ok(loose.validate(step.input, input) && loose.validate(step.output, assemble(input).output), JSON.stringify(loose.errors));
  assert.ok(/\bnotAllowed\b/.test(step.input.properties.issues.items.properties.github.description), 'the input says the state exists');
  const MIX = 'github says no key is allowed for some issues and not others';
  const d = '2026-11-15T00:00:00Z';
  const ok = {state: 'ok', ...fromSetting(), files: [commit('src/a.js', d)]};
  for (const [a, b] of [[{state: 'notAllowed'}, ok], [ok, {state: 'notAllowed'}], [{state: 'notAllowed'}, {state: 'off'}], [{state: 'notAllowed'}, {state: 'noRepo', why: 'unset'}]]) {
    const r = assemble({org: 'acme-example', window: WINDOW, issues: [issue(a), issue(b, {shortId: 'APP-2A'})],
      coverage: {issuesListed: 2, calls: 1, deadlineHit: false, notChecked: []}});
    assert.ok(r.problem === MIX || r.problem === 'github is off for some issues and not others', `${a.state} with ${b.state}: ${r.problem}`);
    assert.ok(r.output === undefined, `${a.state} with ${b.state}`);
  }
});

test('draftOf reads the GitHub state once: a getter that changes it is refused', () => {
  const out = one({state: 'noFiles'}, {frames: []});
  const {draft, ...entry} = out.issues[0];
  let reads = 0;
  const shifty = {get state() { reads += 1; return reads === 1 ? 'noFiles' : 'off'; }};
  Object.defineProperty(shifty, 'state', {enumerable: true});
  assert.strictEqual(draftOf({...entry, github: shifty}, {org: 'acme-example', window: out.window}), null);
});

test('sourcePath is exported: the path a frame gives with its source scheme taken off, the one a caller asks GitHub with', () => {
  const {sourcePath, commitFiles} = require('../lib/issue-report');
  assert.deepStrictEqual(['webpack:///./src/App.js', 'app:///main.js', 'file:///srv/a.js', 'src/a.js', '__init__.py'].map(sourcePath),
    ['./src/App.js', 'main.js', '/srv/a.js', 'src/a.js', '__init__.py'], 'only the scheme comes off: the path is never made plain');
  assert.deepStrictEqual(commitFiles([frame('app:///main.js')]).map(sourcePath), ['main.js']);
});

// A commit line names a file only as the frame gives it: a file whose name the cleaning changed (plain() takes the
// marks off '__init__.py') is "a file in the stack trace shown whose name can't be given here", so a line never names
// a file that does not exist.
const unnamedLine = (sha7, date, when, by) => `The last commit on the default branch to change a file in the stack trace shown whose name can't be given here, dated no later than when this issue was first seen: ${sha7}${by ? ` by ${by}` : ''}, on ${date} (${when}).`;

test('a file whose name the cleaning changed is not named in its commit line: src/__init__.py; the frames block stays as it is', () => {
  const out = one({state: 'ok', ...fromSetting(), files: [commit('src/__init__.py', '2026-11-18T00:00:00Z', 'jdoe')]},
    {frames: [frame('src/__init__.py')]});
  const lines = body(out);
  assert.ok(lines.includes(unnamedLine('aaaaaaa', '2026-11-18', '2 days before', 'jdoe')), lines.join('\n'));
  assert.ok(!lines.some((l) => l.startsWith('The last commit ') && l.includes('init')), 'no name of the file in the commit line');
  assert.ok(lines.includes('src/init.py'), 'the frames block shows the frame as it did');
  assert.strictEqual(out.issues[0].github.files[0].named, false);
});

test('a file the cleaning left as the frame gives it is named: a plain path, a bundler path with only its scheme off', () => {
  const out = one({state: 'ok', ...fromSetting(), files: [commit('webpack:///./src/App.js', '2026-11-18T00:00:00Z', null), commit('src/b.js', '2026-11-17T00:00:00Z', null, SHA('b'))]},
    {frames: [frame('webpack:///./src/App.js'), frame('src/b.js')]});
  const lines = body(out);
  assert.ok(lines.includes('The last commit on the default branch to change `./src/App.js`, a file in the stack trace shown, dated no later than when this issue was first seen: aaaaaaa, on 2026-11-18 (2 days before).'), lines.join('\n'));
  assert.ok(lines.includes('The last commit on the default branch to change `src/b.js`, a file in the stack trace shown, dated no later than when this issue was first seen: bbbbbbb, on 2026-11-17 (3 days before).'));
  assert.deepStrictEqual(out.issues[0].github.files.map((f) => f.named), [true, true]);
});

test('two files, one named and one not: a line each, in frame order, the count right; draftOf gives the same draft', () => {
  const out = one({state: 'ok', ...fromSetting(), files: [commit('src/__init__.py', '2026-11-18T00:00:00Z'), commit('src/b.js', '2026-11-17T00:00:00Z', null, SHA('b'))]},
    {frames: [frame('src/__init__.py'), frame('src/b.js')]});
  const commits = body(out).filter((l) => l.startsWith('The last commit '));
  assert.deepStrictEqual(commits, [unnamedLine('aaaaaaa', '2026-11-18', '2 days before'),
    'The last commit on the default branch to change `src/b.js`, a file in the stack trace shown, dated no later than when this issue was first seen: bbbbbbb, on 2026-11-17 (3 days before).']);
  const {draft, ...entry} = out.issues[0];
  assert.deepStrictEqual(draftOf(entry, {org: 'acme-example', window: out.window}), draft);
});

test('a file not named beside a named one with a later commit: its line is of that one file, never the last commit to any of them', () => {
  const out = one({state: 'ok', ...fromSetting(), files: [commit('src/__init__.py', '2026-11-10T00:00:00Z', 'jdoe'), commit('src/b.js', '2026-11-19T00:00:00Z', 'jdoe', SHA('b'))]},
    {frames: [frame('src/__init__.py'), frame('src/b.js')]});
  assert.deepStrictEqual(body(out).filter((l) => l.startsWith('The last commit ')), [
    "The last commit on the default branch to change a file in the stack trace shown whose name can't be given here, dated no later than when this issue was first seen: aaaaaaa by jdoe, on 2026-11-10 (10 days before).",
    'The last commit on the default branch to change `src/b.js`, a file in the stack trace shown, dated no later than when this issue was first seen: bbbbbbb by jdoe, on 2026-11-19 (1 day before).']);
});

test('every line about a file\'s commits says the default branch: named or not, with a login or not, and no history', () => {
  const first = (github, frames) => body(one(github, {frames})).filter((l) => /^(?:The last commit|GitHub found no commit) /.test(l));
  const ok = (file, by) => first({state: 'ok', ...fromSetting(), files: [commit(file, '2026-11-18T00:00:00Z', by)]}, [frame(file)]);
  const none = (...files) => first({state: 'noHistory', ...fromSetting()}, files.map(frame));
  for (const lines of [ok('src/a.js', 'jdoe'), ok('src/a.js', null), ok('src/__init__.py', 'jdoe'), ok('src/__init__.py', null),
    none('a.js'), none('a.js', 'b.js'), none('a.js', 'b.js', 'c.js', 'd.js')]) {
    assert.strictEqual(lines.length, 1, lines.join('\n'));
    assert.ok(lines[0].includes(' on the default branch '), lines[0]);
  }
});

test('a name is changed by anything the cleaning does to it: a backtick, a control character, a cut; named is a boolean', () => {
  const named = (file) => one({state: 'ok', ...fromSetting(), files: [commit(file, '2026-11-18T00:00:00Z')]}, {frames: [frame(file)]}).issues[0].github.files[0].named;
  assert.strictEqual(named('src/a`b.js'), false, 'a backtick becomes a quote');
  assert.strictEqual(named(`src/a${String.fromCodePoint(0)}b.js`), false, 'a control character becomes a space');
  assert.strictEqual(named(`src/${'a'.repeat(600)}.js`), false, 'a path cut at its bound');
  assert.strictEqual(named('src/my_module/a_b.js'), true, 'a mark between two letters is kept');
  const out = one({state: 'ok', ...fromSetting(), files: [commit('src/a.js', '2026-11-18T00:00:00Z')]});
  const {draft, ...entry} = out.issues[0];
  const withNamed = (v) => ({...entry, github: {...entry.github, files: [{...entry.github.files[0], named: v}]}});
  for (const v of [undefined, null, 'true', 1]) assert.strictEqual(draftOf(withNamed(v), {org: 'acme-example', window: out.window}), null, String(v));
  assert.ok(draftOf(withNamed(false), {org: 'acme-example', window: out.window}).body.includes(unnamedLine('aaaaaaa', '2026-11-18', '2 days before')));
});

test('named is decided on the frame\'s own text: a caller sending the cleaned name back is refused, not named', () => {
  const out = one({state: 'ok', ...fromSetting(), files: [commit('src/init.py', '2026-11-18T00:00:00Z')]}, {frames: [frame('src/__init__.py')]});
  assert.ok(refused(out), 'a file that is not the frame\'s raw text, even one that cleans the same');
  const dup = one({state: 'ok', ...fromSetting(), files: [commit('src/a.js', '2026-11-18T00:00:00Z')]}, {frames: [frame('app:///src/a.js'), frame('src/a.js')]});
  assert.ok(refused(dup), 'the raw text commitFiles gives is the first frame\'s');
});

test('a control character or whitespace the cleaning folds or trims makes the name unnamed', () => {
  const named = (file) => one({state: 'ok', ...fromSetting(), files: [commit(file, '2026-11-18T00:00:00Z')]}, {frames: [frame(file)]}).issues[0].github.files[0].named;
  for (const f of ['src/a\t b.js', `src/a ${String.fromCodePoint(0)}b.js`, '\tsrc/a.js', 'src/a.js\n', 'src/a  b.js', ' src/a.js']) assert.strictEqual(named(f), false, JSON.stringify(f));
});

test('a commit made at firstSeen itself is kept, and the schemas say an ok commit is at or before firstSeen', () => {
  const out = one({state: 'ok', ...fromSetting(), files: [commit('src/a.js', FIRST, 'jdoe')]});
  assert.ok(body(out).includes('The last commit on the default branch to change `src/a.js`, a file in the stack trace shown, dated no later than when this issue was first seen: aaaaaaa by jdoe, on 2026-11-20 (the same day).'));
  assert.deepStrictEqual(out.issues[0].github.files.map((f) => f.date), ['2026-11-20T10:00:00.000Z']);
  const read = (f) => require('fs').readFileSync(require('path').join(__dirname, '..', f), 'utf8').replace(/\s+/g, ' ');
  for (const f of ['entry.schema.json', 'schema.json']) {
    const text = read(f);
    assert.ok(!/newest commit before firstSeen/.test(text), `${f}: not "before" alone`);
    assert.ok(/newest commit on the default branch at or before firstSeen/.test(text), `${f}: "at or before"`);
    // business's words (12-17): GitHub found no commit, which is true too of a path that isn't in the repository
    assert.ok(!/in the year before firstSeen/.test(text) && text.includes('noHistory (GitHub found no commit on the default branch to the stack\'s first 1 to 3 files in the year up to firstSeen)'), `${f}: noHistory "up to", on the default branch`);
  }
  for (const f of ['README.md', 'api.json']) {
    const text = read(f);
    assert.ok(!/newest commit in the year before the issue was first seen/.test(text), `${f}: not "the year before"`);
    assert.ok(/the newest commit on the default branch in the year up to when the issue was first seen/.test(text), `${f}: "up to when"`);
  }
});

// ch-step-redact cuts a line longer than 500 characters, and the step that writes refuses a draft it changes
const LINE_MAX = 500;
const pathOf = (n, c = 'p') => `src/${`${c.repeat(9)}/`.repeat(60)}`.slice(0, n - 4).replace(/\/$/, c) + '/a.js'.slice(1);
const commitLines = (out) => body(out).filter((l) => l.startsWith('The last commit on the default branch'));
const oneFile = (file, by, date) => one({state: 'ok', ...fromSetting(), files: [commit(file, date, by)]}, {frames: [frame(file)]});

test('a commit line that names its file is at most 500 characters: the longest path is named, one character more is not', () => {
  for (const [by, date, when] of [['jdoe', '2026-11-18T00:00:00Z', '2 days before'], [null, '2026-11-20T01:00:00Z', 'the same day'],
    [`${'j'.repeat(39)}[bot]`, '2025-11-20T10:00:00Z', '365 days before']]) {
    const room = LINE_MAX - commitLines(oneFile('src/a.js', by, date))[0].length + 'src/a.js'.length;
    for (const c of ['p', 'é', '\u6587']) {
      const fits = oneFile(pathOf(room, c), by, date);
      assert.strictEqual(commitLines(fits)[0].length, LINE_MAX);
      assert.ok(commitLines(fits)[0].includes(`\`${pathOf(room, c)}\``), 'named');
      assert.strictEqual(fits.issues[0].github.files[0].named, true);
      const over = oneFile(pathOf(room + 1, c), by, date);
      assert.deepStrictEqual(commitLines(over), [unnamedLine('aaaaaaa', date.slice(0, 10), when, by)]);
      assert.strictEqual(over.issues[0].github.files[0].named, false, 'the entry says its line does not name the file');
    }
  }
});

test('the form without a name always fits: the longest login and the most days', () => {
  const line = commitLines(oneFile(pathOf(512), `${'j'.repeat(39)}[bot]`, '2025-11-20T10:00:00Z'))[0];
  assert.ok(line.includes("whose name can't be given here") && line.length <= LINE_MAX, `${line.length}`);
});

test('draftOf gives the same draft for a path too long to name, and refuses an entry that says its line names it', () => {
  const out = oneFile(pathOf(480), 'jdoe', '2026-11-18T00:00:00Z');
  const {draft, ...entry} = out.issues[0];
  const at = {org: 'acme-example', window: out.window};
  assert.deepStrictEqual(draftOf(entry, at), draft);
  assert.strictEqual(draftOf({...entry, github: {...entry.github, files: [{...entry.github.files[0], named: true}]}}, at), null);
});

const frameLine = (f) => {
  const out = one({state: 'off'}, {frames: [f]});
  const lines = body(out);
  const {draft, ...entry} = out.issues[0];
  assert.deepStrictEqual(draftOf(entry, {org: 'acme-example', window: out.window}), draft, 'draftOf gives the same draft');
  assert.deepStrictEqual([lines[lines.indexOf('In-app frames:') + 1], lines[lines.indexOf('In-app frames:') + 3]], ['```', '```'], 'one line in the code block');
  assert.strictEqual(entry.frames[0].file, f.file, 'the entry keeps the whole path');
  return lines[lines.indexOf('In-app frames:') + 2];
};

test('a frame\'s line is at most 500 characters: one that would be longer leaves the function out', () => {
  const fn = 'f'.repeat(200);
  const room = LINE_MAX - ` in ${fn}`.length - ':12345'.length;
  assert.strictEqual(frameLine({file: pathOf(room), function: fn, line: 12345}), `${pathOf(room)}:12345 in ${fn}`);
  assert.strictEqual(frameLine({file: pathOf(room + 1), function: fn, line: 12345}), `${pathOf(room + 1)}:12345`);
  assert.strictEqual(frameLine({file: pathOf(LINE_MAX - 6), function: fn, line: 12345}), `${pathOf(LINE_MAX - 6)}:12345`, 'the longest path with its line number');
});

test('a path too long with its line number keeps its whole text, without the number: it is never cut to fit', () => {
  for (const file of [pathOf(LINE_MAX - 5), pathOf(LINE_MAX), `${'a'.repeat(490)}.js`, `src/${'a'.repeat(490)}.js`, `${'a'.repeat(496)}/`, `${'\u{1f600}'.repeat(248)}x.js`]) {
    assert.strictEqual(frameLine({file, function: 'retry', line: Number.MAX_SAFE_INTEGER}), file);
    assert.strictEqual(frameLine({file, function: null, line: null}), file);
  }
  assert.strictEqual(frameLine({file: pathOf(LINE_MAX - 5), function: 'retry', line: 12345}), pathOf(LINE_MAX - 5), 'one character too many');
});

test('a path over 500 characters by itself is cut at its end, between characters', () => {
  for (const file of [pathOf(501), pathOf(512), pathOf(512, '\u6587'), `b${'\u{1f600}'.repeat(252)}x.js`]) {
    const l = frameLine({file, function: 'retry', line: 3});
    assert.ok(l.length <= LINE_MAX && l.length >= LINE_MAX - 2 && l.endsWith('\u2026') && l.isWellFormed(), `${l.length}`);
    assert.ok(file.startsWith(l.slice(0, -1)), 'the path\'s own start');
  }
});
