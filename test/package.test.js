'use strict';
// What the package ships, as npm packs it: exactly the module's files, and entry.schema.json, the entry's contract that
// other modules copy and pin.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const {npmCli} = require('../scripts/npm-cli');

const ROOT_FILES = ['LICENSE', 'README.md', 'api.json', 'entry.schema.json', 'package.json', 'schema.json'];

test('the packed package is exactly the module\'s files: entry.schema.json beside api.json, schema.json, handlers and lib', () => {
  const r = spawnSync(process.execPath, [npmCli(), 'pack', '--dry-run', '--json', '--ignore-scripts'],
    {cwd: path.join(__dirname, '..'), encoding: 'utf8', timeout: 120000});
  assert.strictEqual(r.status, 0, `npm pack failed: ${r.error ? r.error.message : r.stderr}`);
  let files;
  try {
    files = JSON.parse(r.stdout)[0].files.map((f) => f.path);
  } catch (e) {
    assert.fail(`npm pack's output isn't its file list (${e.message}): ${r.stdout.slice(0, 500)}`);
  }
  const outside = files.filter((f) => !ROOT_FILES.includes(f) && !/^(handlers|lib)\/[^/]+(\/[^/]+)*\.js$/.test(f));
  assert.deepStrictEqual(outside, [], 'the package holds a file it was never meant to ship');
  for (const f of ROOT_FILES) assert.ok(files.includes(f), `${f} is not in the package`);
  assert.ok(files.some((f) => f.startsWith('handlers/')) && files.some((f) => f.startsWith('lib/')), 'handlers or lib is not in the package');
});
