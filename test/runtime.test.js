'use strict';
// The runtime CI validates the packed module with (scripts/validate.js) is the devDependency's countinghouse: the
// 8.0 line or later.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');

test('the runtime the module is validated with is countinghouse 8.0 or later', () => {
  const pkg = require(require.resolve('countinghouse/package.json', {paths: [path.join(__dirname, '..')]}));
  const major = Number(String(pkg.version).split('.')[0]);
  assert.ok(Number.isSafeInteger(major) && major >= 8, `the validating runtime is countinghouse ${pkg.version}`);
});
