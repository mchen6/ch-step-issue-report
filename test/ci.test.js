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
const ciLines = (out) => body(out).filter((l) => /\bCI\b/.test(l));

test('failed: the job names in inline code, at most 3, then how many more', () => {
  assert.deepStrictEqual(ciLines(one(failed(['build']))), ["CI on this release's commit (`aaaaaaa`) failed: `build`."]);
  assert.deepStrictEqual(ciLines(one(failed(['build', 'lint']))), ["CI on this release's commit (`aaaaaaa`) failed: `build` and `lint`."]);
  assert.deepStrictEqual(ciLines(one(failed(['build', 'lint', 'test (22)']))), ["CI on this release's commit (`aaaaaaa`) failed: `build`, `lint` and `test (22)`."]);
  assert.deepStrictEqual(ciLines(one(failed(['build', 'lint', 'test (22)'], 1))), ["CI on this release's commit (`aaaaaaa`) failed: `build`, `lint`, `test (22)` and 1 more."]);
  assert.deepStrictEqual(ciLines(one(failed(['build', 'lint', 'test (22)'], 4))), ["CI on this release's commit (`aaaaaaa`) failed: `build`, `lint`, `test (22)` and 4 more."]);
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
  assert.deepStrictEqual(ciLines(one(failed([]))), ["CI on this release's commit (`aaaaaaa`) failed, and no failed job could be named."]);
  assert.deepStrictEqual(ciLines(one(failed([], 0, {runsFailed: 5}))), ["CI on this release's commit (`aaaaaaa`) failed, and no failed job could be named."]);
});

test(`more than ${CI_FAILED_RUNS_READ} runs failed: the line says how many, and that the jobs named are the newest ${CI_FAILED_RUNS_READ}'s`, () => {
  assert.strictEqual(CI_FAILED_RUNS_READ, 5);
  assert.deepStrictEqual(ciLines(one(failed(['build', 'lint', 'test (22)'], 2, {runsFailed: 5}))),
    ["CI on this release's commit (`aaaaaaa`) failed: `build`, `lint`, `test (22)` and 2 more."]);
  assert.deepStrictEqual(ciLines(one(failed(['build', 'lint', 'test (22)'], 2, {runsFailed: 7}))),
    ["CI on this release's commit (`aaaaaaa`) failed in 7 runs. Jobs that failed in the newest 5: `build`, `lint`, `test (22)` and 2 more."]);
  assert.deepStrictEqual(ciLines(one(failed(['build'], 0, {runsFailed: 6}))),
    ["CI on this release's commit (`aaaaaaa`) failed in 6 runs. Jobs that failed in the newest 5: `build`."]);
  assert.deepStrictEqual(ciLines(one(failed([], 0, {runsFailed: 7}))),
    ["CI on this release's commit (`aaaaaaa`) failed in 7 runs, and no failed job in the newest 5 could be named."]);
});

test('refused: runsFailed missing, not a whole count of at least 1, or on another state', () => {
  const {runsFailed, ...without} = failed(['build']);
  assert.ok(refused(one(without)), 'missing');
  for (const n of [0, -1, 1.5, '2', null]) assert.ok(refused(one(failed(['build'], 0, {runsFailed: n}))), String(n));
  assert.ok(refused(one(read('passed', {runsFailed: 1}))), 'on passed');
});

test('passed, notFound and unread: their lines; notFound says the commit is not among the recent runs, never that no CI ran', () => {
  assert.deepStrictEqual(ciLines(one(read('passed'))), ["No CI job failed on this release's commit (`aaaaaaa`)."]);
  assert.deepStrictEqual(ciLines(one(read('notFound'))), [`No CI run for this release's commit (\`aaaaaaa\`) was found among the last ${CI_RUNS_LISTED} runs of \`acme-example/api\`.`]);
  assert.strictEqual(CI_RUNS_LISTED, 100);
  assert.deepStrictEqual(ciLines(one(read('unread'))), ["CI on this release's commit (`aaaaaaa`) couldn't be checked."]);
  assert.deepStrictEqual(ciLines(one(read('unread', {commit: null}))), ["CI on this release's commit couldn't be checked."]);
});

test('unclear (a run cancelled, waiting or of a result not known, none failed): its own line, never passed nor couldn\'t be checked', () => {
  assert.deepStrictEqual(ciLines(one(read('unclear'))), ["CI on this release's commit (`aaaaaaa`) gave no clear result: a run was cancelled or did not finish."]);
  assert.deepStrictEqual(ciLines(one(read('unclear', {commit: 'abc1234def'}))),
    ["CI on this release's commit (`abc1234`) gave no clear result: a run was cancelled or did not finish."]);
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

test('the CI lines come after the GitHub lines and before the Linear and Sentry lines', () => {
  const lines = body(one(failed(['build']), noHistory, {linear: {match: null, possibleMatch: 'ENG-7'}}));
  const at = (s) => lines.findIndex((l) => l.startsWith(s));
  assert.ok(at('The file in the stack trace') >= 0 && at('The file in the stack trace') < at('CI on'), lines.join('\n'));
  assert.ok(at('CI on') < at('Linear issue ENG-7') && at('Linear issue ENG-7') < at('Sentry issue:'));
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
  assert.deepStrictEqual(ciLines(one(read('passed'), {state: 'noFiles'}, {frames: []})), ["No CI job failed on this release's commit (`aaaaaaa`)."]);
  assert.ok(refused(one(read('passed', {repo: 'not a repo'}), {state: 'noFiles'}, {frames: []})), 'a repository outside the grammar');
});

test('refused: a CI part missing, an unknown state, a key too many or too few, a commit not 7 to 40 lower-case hex', () => {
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
  assert.ok(refused(one(read('passed', {commit: 'a'.repeat(41)}))), '41 hex');
  assert.ok(refused(one(read('passed', {commit: 'abc123g'}))), 'not hex');
  assert.ok(refused(one(read('passed', {commit: 'ABC1234'}))), 'upper case');
  assert.ok(refused(one(read('passed', {commit: ' abc1234'}))), 'a space');
});

test('a commit 7 to 40 hex, as the release gives it: the first 7 are shown, whatever its length', () => {
  const at = (commit) => ciLines(one(read('passed', {commit})));
  assert.deepStrictEqual(at('abc1234'), ["No CI job failed on this release's commit (`abc1234`)."]);
  assert.deepStrictEqual(at('abc1234def'), ["No CI job failed on this release's commit (`abc1234`)."]);
  assert.deepStrictEqual(at('a'.repeat(39)), ["No CI job failed on this release's commit (`aaaaaaa`)."]);
  assert.deepStrictEqual(ciLines(one(failed(['build'], 0, {commit: 'abc1234'}))), ["CI on this release's commit (`abc1234`) failed: `build`."]);
  assert.deepStrictEqual(ciLines(one(read('notFound', {commit: 'abc1234'}))),
    [`No CI run for this release's commit (\`abc1234\`) was found among the last ${CI_RUNS_LISTED} runs of \`acme-example/api\`.`]);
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
  const states = [[{state: 'off'}, {state: 'off'}], [{state: 'noRepo'}, {state: 'noRepo', why: 'unset'}], [{state: 'noCommit'}], [read('unread')], [read('unread', {commit: null})],
    [read('notFound')], [read('running')], [read('unclear')], [read('passed')], [read('passed', {commit: 'abc1234'})], [failed([])], [failed(['build'])], [failed(['a', 'b', 'c'], 9)], [failed(['a'], 0, {runsFailed: 8})]];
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
  const bad = [{state: 'off', repo: REPO}, {state: 'green'}, {...entry.ci, jobs: ['a', 'b', 'c', 'd']}, {...entry.ci, commit: SHA('A')}, {...entry.ci, commit: 'abc123'}, {...entry.ci, commit: 'a'.repeat(41)}, {...entry.ci, more: -1},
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
