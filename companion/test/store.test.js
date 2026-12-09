'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { jsonStore } = require('../lib/store.js');

test('jsonStore: missing or broken file reads as {}, writes are atomic and keep the indent', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmh-store-'));
  const file = path.join(dir, 'a.json');
  const s = jsonStore(file);
  assert.deepStrictEqual(s.read(), {});
  s.write({ x: { y: 1 } });
  assert.strictEqual(fs.readFileSync(file, 'utf8'), JSON.stringify({ x: { y: 1 } }, null, 1));
  assert.deepStrictEqual(s.read(), { x: { y: 1 } });
  assert.ok(!fs.existsSync(file + '.tmp'));
  fs.writeFileSync(file, '{broken');
  assert.deepStrictEqual(s.read(), {});
});

test('jsonStore: indent 0 writes compact JSON (group status state)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmh-store-'));
  const file = path.join(dir, 'b.json');
  jsonStore(file, 0).write({ a: [1, 2] });
  assert.strictEqual(fs.readFileSync(file, 'utf8'), '{"a":[1,2]}');
});
