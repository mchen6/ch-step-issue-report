'use strict';
// Validates the module as users get it: the packed tarball, extracted into a
// temporary directory and checked by countinghouse-validate (the runtime's own
// check, from the pinned devDependency). The repository itself cannot be
// validated in place: its node_modules holds the runtime's dependencies, and
// the validator rightly refuses native code inside a module directory.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');

const {npmCli} = require('./npm-cli');

const root = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ch-validate-'));
// The exit code is set, never process.exit()ed, so the finally below always
// removes the temporary directory (process.exit inside try skips finally).
try {
  const packed = spawnSync(process.execPath, [npmCli(), 'pack', '--json', '--pack-destination', tmp], {cwd: root, encoding: 'utf8'});
  if (packed.status !== 0) { process.stderr.write(packed.stderr); process.exitCode = 2; return; }
  const tarball = path.join(tmp, JSON.parse(packed.stdout)[0].filename);
  const extracted = spawnSync('tar', ['-xzf', tarball, '-C', tmp], {encoding: 'utf8'});
  if (extracted.status !== 0) { process.stderr.write(extracted.stderr); process.exitCode = 2; return; }
  const validator = require.resolve('countinghouse/bin/countinghouse-validate.js', {paths: [root]});
  // (which runtime checked it, in CI's log)
  const runtime = require(require.resolve('countinghouse/package.json', {paths: [root]}));
  process.stdout.write(`validated with countinghouse ${runtime.version}\n`);
  const result = spawnSync(process.execPath, [validator, path.join(tmp, 'package')], {stdio: 'inherit'});
  process.exitCode = result.status == null ? 2 : result.status;
} finally {
  fs.rmSync(tmp, {recursive: true, force: true});
}
