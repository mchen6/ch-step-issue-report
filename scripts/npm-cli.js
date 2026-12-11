'use strict';
const fs = require('node:fs');
const path = require('node:path');

// npm as `node npm-cli.js`: no shell on any system (Windows refuses to spawn
// npm.cmd without one).
function npmCli() {
  const fromNpm = process.env.npm_execpath;
  if (fromNpm && /npm-cli\.js$/.test(fromNpm) && fs.existsSync(fromNpm)) return fromNpm;
  const bin = path.dirname(process.execPath);
  const candidates = [
    path.join(bin, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    path.join(bin, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js')
  ];
  const found = candidates.find((c) => fs.existsSync(c));
  if (!found) throw new Error(`cannot find npm beside ${process.execPath}`);
  return found;
}

module.exports = {npmCli};
