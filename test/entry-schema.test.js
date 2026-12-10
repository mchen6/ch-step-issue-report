'use strict';
// entry.schema.json: one file copied byte for byte into ch-access-linear's write tools, each copy pinned by its sha256
// (test/entry-schema.sha256).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const FILE = path.join(__dirname, '..', 'entry.schema.json');

test('entry.schema.json is the pinned one: a change moves every copy together', () => {
  const sha = crypto.createHash('sha256').update(fs.readFileSync(FILE)).digest('hex');
  assert.strictEqual(sha, fs.readFileSync(path.join(__dirname, 'entry-schema.sha256'), 'utf8').trim());
});
