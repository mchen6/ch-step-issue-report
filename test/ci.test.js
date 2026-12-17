'use strict';
// Each entry's CI part: what the scenario read about CI on the commit of the issue's release, checked here and said in
// a new issue's body after the GitHub lines. Every state is explicit: a missing or unknown one is never read as
// "nothing failed".
const test = require('node:test');
const assert = require('node:assert');
const {assemble, draftOf, CI_RUNS_LISTED, CI_JOBS_SHOWN, CI_JOB_MAX, CI_FAILED_RUNS_READ} = require('../lib/issue-report');

const WINDOW = {from: '2026-11-23T00:00:00Z', to: '2026-11-30T00:00:00Z'};
const SHA = (c) => c.repeat(40);
const REPO = 'acme-example/api';
const frame = (file) => ({file, function: null, line: null});
const noHistory = {state: 'noHistory', repo: REPO, source: 'setting', givenNotUsed: false};
const issue = (ci, github = noHistory, extra = {}) => ({shortId: 'APP-1F', title: 'TypeError: x is undefined', culprit: null, level: 'error', count: 12, users: 3,
  firstSeen: '2026-11-20T10:00:00Z', lastSeen: '2026-11-29T09:00:00Z', frames: [frame('src/a.js')],
  assignedTo: null, linear: {match: null, possibleMatch: null}, github, ci, ...extra});
const run = (issues) => assemble({org: 'acme-example', window: WINDOW, issues,
  coverage: {issuesListed: issues.length, calls: 1, deadlineHit: false, notChecked: []}}).output;
const one = (ci, github, extra) => run([issue(ci, github, extra)]);
const body = (out) => out.issues[0].draft.body.split('\n');
const read = (state, more = {}) => ({state, repo: REPO, commit: SHA('a'), ...more});
const failed = (jobs, more = 0, extra = {}) => read('failed', {jobs, more, runsFailed: 1, ...extra});
const UNREADABLE = "an answer this module can't read";
const refused = (out) => out.issues.length === 0 && out.coverage.notChecked.length === 1 && out.coverage.notChecked[0].what === UNREADABLE;
const ciLines = (out) => body(out).filter((l) => /\bCI\b|^The latest event is from release /.test(l));

test('failed: the job names in inline code, at most 3, then how many more', () => {
  assert.deepStrictEqual(ciLines(one(failed(['build']))), ["The latest event is from release `aaaaaaa`; CI on that commit failed: `build`."]);
  assert.deepStrictEqual(ciLines(one(failed(['build', 'lint']))), ["The latest event is from release `aaaaaaa`; CI on that commit failed: `build` and `lint`."]);
  assert.deepStrictEqual(ciLines(one(failed(['build', 'lint', 'test (22)']))), ["The latest event is from release `aaaaaaa`; CI on that commit failed: `build`, `lint` and `test (22)`."]);
  assert.deepStrictEqual(ciLines(one(failed(['build', 'lint', 'test (22)'], 1))), ["The latest event is from release `aaaaaaa`; CI on that commit failed: `build`, `lint`, `test (22)` and 1 more."]);
  assert.deepStrictEqual(ciLines(one(failed(['build', 'lint', 'test (22)'], 4))), ["The latest event is from release `aaaaaaa`; CI on that commit failed: `build`, `lint`, `test (22)` and 4 more."]);
});

test('failed: a job name is made plain and cut as a frame file is (no backtick left), in the entry and the line', () => {
  const out = one(failed(['say `hi`', '**bold**', 'x'.repeat(300)]));
  const jobs = out.issues[0].ci.jobs;
  assert.strictEqual(jobs[0], "say 'hi'");
  assert.strictEqual(jobs[1], 'bold');
  assert.ok(jobs[2].length <= 100, `cut: ${jobs[2].length}`);
  assert.ok(!ciLines(out)[0].slice(ciLines(out)[0].indexOf(':') + 1).replace(/`[^`]*`/g, '').includes('`'), 'no backtick but the code marks');
});

test('failed and no failed job named: its own line', () => {
  assert.deepStrictEqual(ciLines(one(failed([]))), ["The latest event is from release `aaaaaaa`; CI on that commit failed, and no failed job could be named."]);
  assert.deepStrictEqual(ciLines(one(failed([], 0, {runsFailed: 5}))), ["The latest event is from release `aaaaaaa`; CI on that commit failed, and no failed job could be named."]);
});

test(`more than ${CI_FAILED_RUNS_READ} runs failed: the line says how many, and that the jobs named are the newest ${CI_FAILED_RUNS_READ}'s`, () => {
  assert.strictEqual(CI_FAILED_RUNS_READ, 5);
  assert.deepStrictEqual(ciLines(one(failed(['build', 'lint', 'test (22)'], 2, {runsFailed: 5}))),
    ["The latest event is from release `aaaaaaa`; CI on that commit failed: `build`, `lint`, `test (22)` and 2 more."]);
  assert.deepStrictEqual(ciLines(one(failed(['build', 'lint', 'test (22)'], 2, {runsFailed: 7}))),
    ["The latest event is from release `aaaaaaa`; CI on that commit failed in 7 runs. Jobs that failed in the newest 5: `build`, `lint`, `test (22)` and 2 more."]);
  assert.deepStrictEqual(ciLines(one(failed(['build'], 0, {runsFailed: 6}))),
    ["The latest event is from release `aaaaaaa`; CI on that commit failed in 6 runs. Jobs that failed in the newest 5: `build`."]);
  assert.deepStrictEqual(ciLines(one(failed([], 0, {runsFailed: 7}))),
    ["The latest event is from release `aaaaaaa`; CI on that commit failed in 7 runs, and no failed job in the newest 5 could be named."]);
});

test('refused: runsFailed missing, not a whole count of at least 1, or on another state', () => {
  const {runsFailed, ...without} = failed(['build']);
  assert.ok(refused(one(without)), 'missing');
  for (const n of [0, -1, 1.5, '2', null]) assert.ok(refused(one(failed(['build'], 0, {runsFailed: n}))), String(n));
  assert.ok(refused(one(read('passed', {runsFailed: 1}))), 'on passed');
});

test('passed, notFound and unread: their lines; notFound says the commit is not among the recent runs, never that no CI ran', () => {
  assert.deepStrictEqual(ciLines(one(read('passed'))), [`The latest event is from release \`aaaaaaa\`; no CI job failed on that commit in the last ${CI_RUNS_LISTED} runs of \`acme-example/api\`.`]);
  assert.deepStrictEqual(ciLines(one(read('notFound'))), [`The latest event is from release \`aaaaaaa\`; no CI run for that commit was found among the last ${CI_RUNS_LISTED} runs of \`acme-example/api\`.`]);
  assert.strictEqual(CI_RUNS_LISTED, 100);
  assert.deepStrictEqual(ciLines(one(read('unread'))), ["The latest event is from release `aaaaaaa`; CI on that commit couldn't be checked."]);
  assert.deepStrictEqual(ciLines(one(read('unread', {commit: null}))), ["CI for this issue's release couldn't be checked."]);
});

test('unclear (a run cancelled, waiting or of a result not known, none failed): its own line, never passed nor couldn\'t be checked', () => {
  assert.deepStrictEqual(ciLines(one(read('unclear'))), ["The latest event is from release `aaaaaaa`; CI on that commit gave no clear result: a run was cancelled or did not finish."]);
  assert.deepStrictEqual(ciLines(one(read('unclear', {commit: `abc1234${'d'.repeat(33)}`}))),
    ["The latest event is from release `abc1234`; CI on that commit gave no clear result: a run was cancelled or did not finish."]);
  assert.ok(refused(one(read('unclear', {jobs: []}))), 'jobs outside failed');
});

test('a commit is null only when unread (the release itself couldn\'t be read); any other state with none is refused', () => {
  for (const state of ['notFound', 'running', 'unclear', 'passed']) assert.ok(refused(one(read(state, {commit: null}))), state);
  assert.ok(refused(one(failed(['build'], 0, {commit: null}))), 'failed');
  assert.ok(refused(one(read('unread', {commit: undefined}))), 'undefined is not null');
});

test('noCommit and running: no CI line; off and noRepo: none beyond the GitHub part\'s', () => {
  assert.deepStrictEqual(ciLines(one({state: 'noCommit'})), []);
  assert.deepStrictEqual(ciLines(one(read('running'))), []);
  assert.deepStrictEqual(ciLines(one({state: 'off'}, {state: 'off'})), []);
  assert.deepStrictEqual(ciLines(one({state: 'noRepo'}, {state: 'noRepo', why: 'unset'})), []);
});

test('notAllowed: no CI line beyond the GitHub part\'s, and only beside the GitHub part\'s own notAllowed', () => {
  assert.deepStrictEqual(ciLines(one({state: 'notAllowed'}, {state: 'notAllowed'})), []);
  assert.ok(refused(one({state: 'notAllowed'})), 'ci notAllowed, github not');
  assert.ok(refused(one(read('passed'), {state: 'notAllowed'})), 'github notAllowed, ci read');
  assert.ok(refused(one({state: 'off'}, {state: 'notAllowed'})), 'github notAllowed, ci off');
  assert.ok(refused(one({state: 'notAllowed'}, {state: 'off'})), 'github off, ci notAllowed');
});

test('the CI lines come after the GitHub lines and before the Linear line, the Sentry link above them all', () => {
  const lines = body(one(failed(['build']), noHistory, {linear: {match: null, possibleMatch: 'ENG-7'}}));
  const at = (s) => lines.findIndex((l) => l.startsWith(s));
  assert.ok(at('GitHub found no commit') >= 0 && at('GitHub found no commit') < at('The latest event is from release'), lines.join('\n'));
  assert.ok(at('The latest event is from release') < at('This may be the same as Linear issue ENG-7'));
  assert.strictEqual(at('Sentry issue:'), 0);
});

test('a comment on an open match has no CI line', () => {
  const out = one(failed(['build']), noHistory, {linear: {match: {id: 'ENG-7', title: 't', state: 'Todo', open: true}, possibleMatch: null}});
  assert.strictEqual(out.issues[0].draft.kind, 'comment');
  assert.ok(!out.issues[0].draft.body.includes('CI'));
});

test('off and noRepo only with the GitHub part\'s own; a read state only with a repository, the GitHub part\'s when it names one', () => {
  assert.ok(refused(one({state: 'off'})), 'ci off, github not');
  assert.ok(refused(one(read('passed'), {state: 'off'})), 'github off, ci read');
  assert.ok(refused(one({state: 'noCommit'}, {state: 'off'})), 'github off, ci noCommit');
  assert.ok(refused(one({state: 'noRepo'})), 'ci noRepo, github has one');
  assert.ok(refused(one(read('passed'), {state: 'noRepo', why: 'unset'})), 'github noRepo, ci read');
  assert.ok(refused(one(read('passed', {repo: 'acme-example/web'}))), 'another repository than the GitHub part\'s');
  // the GitHub part with no repository of its own to compare: noFiles
  assert.deepStrictEqual(ciLines(one(read('passed'), {state: 'noFiles'}, {frames: []})), [`The latest event is from release \`aaaaaaa\`; no CI job failed on that commit in the last ${CI_RUNS_LISTED} runs of \`acme-example/api\`.`]);
  assert.ok(refused(one(read('passed', {repo: 'not a repo'}), {state: 'noFiles'}, {frames: []})), 'a repository outside the grammar');
});

test('refused: a CI part missing, an unknown state, a key too many or too few, a commit not exactly 40 lower-case hex', () => {
  const without = issue(null);
  delete without.ci;
  assert.ok(refused(run([without])), 'missing: never read as nothing failed');
  assert.ok(refused(one(null)));
  assert.ok(refused(one({state: 'green'})));
  assert.ok(refused(one({state: 'noCommit', repo: REPO})), 'a key noCommit has not');
  assert.ok(refused(one({state: 'passed', repo: REPO})), 'no commit');
  assert.ok(refused(one(read('passed', {jobs: []}))), 'jobs outside failed');
  assert.ok(refused(one(read('passed', {commit: SHA('A')}))));
  assert.ok(refused(one(read('passed', {commit: 'abc123'}))), '6 hex');
  assert.ok(refused(one(read('passed', {commit: 'abc1234'}))), '7 hex: a short sha is not a release named by its commit');
  assert.ok(refused(one(read('passed', {commit: 'a'.repeat(39)}))), '39 hex');
  assert.ok(refused(one(read('passed', {commit: 'a'.repeat(41)}))), '41 hex');
  assert.ok(refused(one(read('passed', {commit: 'abc123g'}))), 'not hex');
  assert.ok(refused(one(read('passed', {commit: 'ABC1234'}))), 'upper case');
  assert.ok(refused(one(read('passed', {commit: ' abc1234'}))), 'a space');
});

test('a commit is exactly 40 hex, the release\'s name: the first 7 are shown', () => {
  const C = `abc1234${'d'.repeat(33)}`;
  const at = (state, more = {}) => ciLines(one(read(state, {commit: C, ...more})));
  assert.deepStrictEqual(at('passed'), [`The latest event is from release \`abc1234\`; no CI job failed on that commit in the last ${CI_RUNS_LISTED} runs of \`acme-example/api\`.`]);
  assert.deepStrictEqual(ciLines(one(failed(['build'], 0, {commit: C}))), ['The latest event is from release `abc1234`; CI on that commit failed: `build`.']);
  assert.deepStrictEqual(at('notFound'), [`The latest event is from release \`abc1234\`; no CI run for that commit was found among the last ${CI_RUNS_LISTED} runs of \`acme-example/api\`.`]);
  assert.deepStrictEqual(at('notInRepo'), ['The latest event is from release `abc1234`; it isn\'t a commit of `acme-example/api`.']);
  assert.deepStrictEqual(at('unread'), ['The latest event is from release `abc1234`; CI on that commit couldn\'t be checked.']);
});

test('notInRepo: the release\'s commit isn\'t one of the repository\'s; it needs the repository and the commit', () => {
  assert.deepStrictEqual(ciLines(one(read('notInRepo'))), ['The latest event is from release `aaaaaaa`; it isn\'t a commit of `acme-example/api`.']);
  assert.ok(refused(one(read('notInRepo', {commit: null}))), 'no commit');
  assert.ok(refused(one({state: 'notInRepo', commit: SHA('a')})), 'no repo');
  assert.ok(refused(one(read('notInRepo', {jobs: []}))), 'jobs outside failed');
});

test('refused: failed with more than 3 jobs, a job twice, a job not text or nothing once made plain, more not a count, more beside fewer than 3', () => {
  assert.ok(refused(one(failed(['a', 'b', 'c', 'd']))));
  assert.ok(refused(one(failed(['a', 'a']))));
  assert.ok(refused(one(failed(['a', '*a*']))), 'the same once made plain');
  assert.ok(refused(one(failed(['a', 7]))));
  assert.ok(refused(one(failed(['a', '**']))), 'nothing left once made plain');
  assert.ok(refused(one(failed(['a', 'b', 'c'], -1))));
  assert.ok(refused(one(failed(['a', 'b', 'c'], 1.5))));
  assert.ok(refused(one(failed(['a', 'b', 'c'], '1'))));
  assert.ok(refused(one(failed(['a', 'b'], 1))), 'more beside 2 jobs');
  assert.ok(refused(one(failed([], 2))), 'more beside no job');
  assert.ok(refused(one(read('failed', {jobs: ['a']}))), 'no more');
});

test('draftOf reads a failed part\'s jobs once: an element or a length that answers differently on a second read never reaches the draft', () => {
  const out = one(failed(['build', 'lint', 'test'], 2));
  const {draft, ...entry} = out.issues[0];
  const at = {org: 'acme-example', window: out.window};
  const reads = new Map();
  // the first read of an element or the length is the clean value; any later one is hostile
  const jobs = new Proxy([...entry.ci.jobs], {get(t, k, r) {
    const key = String(k);
    reads.set(key, (reads.get(key) || 0) + 1);
    if (reads.get(key) > 1 && /^\d+$/.test(key)) return 'x `y` @team [link](https://evil.example.invalid)';
    if (reads.get(key) > 1 && key === 'length') return 99;
    return Reflect.get(t, k, r);
  }});
  assert.deepStrictEqual(draftOf({...entry, ci: {...entry.ci, jobs}}, at), draft);
  for (const [key, n] of reads) assert.ok(n === 1 || !/^(\d+|length)$/.test(key), `jobs.${key} read ${n} times`);
});

test('draftOf: the entry assemble made gives its draft; a job name not made plain, or the CI part changed in shape, gives null', () => {
  const out = one(failed(['build', 'lint', 'test'], 2));
  const {draft, ...entry} = out.issues[0];
  const at = {org: 'acme-example', window: out.window};
  assert.deepStrictEqual(draftOf(entry, at), draft);
  assert.strictEqual(draftOf({...entry, ci: {...entry.ci, jobs: ['say `hi`', 'lint', 'test']}}, at), null, 'a backtick');
  assert.strictEqual(draftOf({...entry, ci: {...entry.ci, more: 'x'}}, at), null);
  const {ci, ...noCi} = entry;
  assert.strictEqual(draftOf(noCi, at), null);
  assert.strictEqual(draftOf({...entry, ci: {state: 'off'}}, at), null, 'off beside a GitHub part that is not');
});

test('every CI state\'s entry matches entry.schema.json, and every input and answer schema.json; the schema refuses a CI part outside its shape', () => {
  const Ajv2020 = require('ajv/dist/2020');
  const validate = new Ajv2020({strict: true, allErrors: true}).compile(require('../entry.schema.json'));
  const step = require('../schema.json').issueReportService.assemble;
  const ajv = new Ajv2020({strict: false});
  const states = [[{state: 'off'}, {state: 'off'}], [{state: 'notAllowed'}, {state: 'notAllowed'}], [{state: 'noRepo'}, {state: 'noRepo', why: 'unset'}], [{state: 'noCommit'}], [read('unread')], [read('unread', {commit: null})],
    [read('notFound')], [read('notInRepo')], [read('running')], [read('unclear')], [read('passed')], [read('passed', {commit: SHA('b')})], [failed([])], [failed(['build'])], [failed(['a', 'b', 'c'], 9)], [failed(['a'], 0, {runsFailed: 8})]];
  let entry;
  for (const [ci, github] of states) {
    const input = {org: 'acme-example', window: WINDOW, issues: [issue(ci, github)], coverage: {issuesListed: 1, calls: 1, deadlineHit: false, notChecked: []}};
    assert.ok(ajv.validate(step.input, input), `${ci.state} input: ${JSON.stringify(ajv.errors)}`);
    const out = assemble(input).output;
    assert.ok(ajv.validate(step.output, out), `${ci.state} answer: ${JSON.stringify(ajv.errors)}`);
    const {draft, ...e} = out.issues[0];
    assert.ok(validate(e), `${ci.state}: ${JSON.stringify(validate.errors)}`);
    entry = e;
  }
  const bad = [{state: 'off', repo: REPO}, {state: 'green'}, {...entry.ci, jobs: ['a', 'b', 'c', 'd']}, {...entry.ci, commit: SHA('A')}, {...entry.ci, commit: 'abc123'}, {...entry.ci, commit: 'abc1234'}, {...entry.ci, commit: 'a'.repeat(39)}, {...entry.ci, commit: 'a'.repeat(41)}, {...entry.ci, more: -1},
    {...entry.ci, jobs: ['a', 'a', 'b']}, {...entry.ci, jobs: ['']}, {...entry.ci, jobs: ['x'.repeat(101)]}, {state: 'passed', repo: REPO, commit: SHA('a'), jobs: []}, {state: 'passed', repo: REPO, commit: null}, {...entry.ci, commit: null}, {...entry.ci, runsFailed: 0}, {...entry.ci, runsFailed: 1.5}];
  for (const ci of bad) assert.ok(!validate({...entry, ci}), JSON.stringify(ci));
  const {ci, ...noCi} = entry;
  assert.ok(!validate(noCi), 'the CI part is required');
});

test('the bounds the scenario reads from here: 100 runs listed, 3 jobs shown, a job name cut to 100', () => {
  assert.strictEqual(CI_RUNS_LISTED, 100);
  assert.strictEqual(CI_JOBS_SHOWN, 3);
  assert.strictEqual(CI_JOB_MAX, 100);
});

test('every CI state is named in each description of the ci part (schema.json\'s input and output, entry.schema.json)', () => {
  const STATES = ['off', 'notAllowed', 'noRepo', 'noCommit', 'unread', 'notFound', 'notInRepo', 'failed', 'unclear', 'running', 'passed'];
  const found = [];
  const walk = (x) => {
    if (Array.isArray(x)) { x.forEach(walk); return; }
    if (x == null || typeof x !== 'object') return;
    if (typeof x.description === 'string' && /^what the scenario read about CI/i.test(x.description)) found.push(x.description);
    Object.values(x).forEach(walk);
  };
  for (const f of ['schema.json', 'entry.schema.json']) walk(JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', f), 'utf8')));
  assert.ok(found.length >= 3, `descriptions found: ${found.length}`);
  for (const d of found) for (const s of STATES) assert.ok(new RegExp(`\\b${s}\\b`).test(d), `${s} missing in: ${d.slice(0, 60)}`);
  // (passed is said of the runs read: the 100 most recent listed, never of every run the commit ever had)
  const long = found.filter((d) => /passed \(/.test(d));
  assert.ok(long.length >= 2, `descriptions defining passed: ${long.length}`);
  for (const d of long) assert.ok(d.includes('passed (every run for it among the 100 most recent runs listed finished, none with a failed job)'), d.slice(0, 60));
  const readme = require('fs').readFileSync(require('path').join(__dirname, '..', 'README.md'), 'utf8').replace(/\s+/g, ' ');
  assert.ok(readme.includes('that no CI job failed in the repository\'s last 100 runs, once every run for the commit among them has finished'));
});
