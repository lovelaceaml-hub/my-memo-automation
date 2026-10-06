'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { pinRoute, readKeychainPin, MIN_GAP } = require('../lib/pin.js');

const EXT = 'chrome-extension://abcdefghijklmnop';

function setup(readPin) {
  const clock = { now: 1000000 };
  const logs = [];
  const route = pinRoute({ readPin, now: () => clock.now, log: (m) => logs.push(m) });
  return { route, clock, logs };
}

test('the extension gets the PIN, and the log never shows it', async () => {
  const { route, logs } = setup(async () => '123456');
  assert.deepStrictEqual(await route(EXT), { status: 200, body: { pin: '123456' } });
  assert.doesNotMatch(logs.join('\n'), /123456/);
});

test('only a chrome-extension Origin may ask (not curl, not a web page)', async () => {
  let reads = 0;
  const { route } = setup(async () => { reads++; return '123456'; });
  assert.strictEqual((await route('')).status, 403);
  assert.strictEqual((await route(undefined)).status, 403);
  assert.strictEqual((await route('https://mm.watv.org')).status, 403);
  assert.strictEqual(reads, 0);
});

test('every refusal is logged, so a silent failure shows up in helper.log', async () => {
  const { route, logs } = setup(async () => null);
  await route('');
  assert.match(logs.join('\n'), /did not come from the extension/);
  await route(EXT);
  assert.match(logs.join('\n'), /no PIN in the Keychain/);
  await route(EXT);
  assert.match(logs.join('\n'), /too soon/);
});

test('a second ask within 5 minutes is refused without reading the Keychain', async () => {
  let reads = 0;
  const { route, clock } = setup(async () => { reads++; return '123456'; });
  assert.strictEqual((await route(EXT)).status, 200);
  clock.now += MIN_GAP - 1;
  assert.strictEqual((await route(EXT)).status, 429);
  assert.strictEqual(reads, 1);
  clock.now += 1;
  assert.strictEqual((await route(EXT)).status, 200);
});

test('no Keychain item, a bad PIN and a Keychain error each answer without a PIN', async () => {
  assert.deepStrictEqual(await setup(async () => null).route(EXT), { status: 404, body: { error: 'no pin' } });
  const bad = setup(async () => '12345x');
  assert.deepStrictEqual(await bad.route(EXT), { status: 503, body: { error: 'invalid' } });
  assert.doesNotMatch(bad.logs.join('\n'), /12345x/);
  assert.deepStrictEqual(await setup(async () => { throw new Error('secret 999999'); }).route(EXT),
    { status: 503, body: { error: 'unavailable' } });
});

test('readKeychainPin asks security for the mymemo-helper / pin item', async () => {
  let args;
  const pin = await readKeychainPin((cmd, a, opts, cb) => { args = [cmd, ...a]; cb(null, '654321\n'); });
  assert.strictEqual(pin, '654321');
  assert.deepStrictEqual(args, ['/usr/bin/security', 'find-generic-password', '-s', 'mymemo-helper', '-a', 'pin', '-w']);
  assert.strictEqual(await readKeychainPin((c, a, o, cb) => cb(Object.assign(new Error('x'), { code: 44 }))), null);
  await assert.rejects(readKeychainPin((c, a, o, cb) => cb(Object.assign(new Error('pin 111111'), { code: 1 }))),
    (e) => !/111111/.test(e.message));
});
