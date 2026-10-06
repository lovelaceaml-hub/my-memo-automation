'use strict';

// The 6-digit My Memo PIN, kept in Anthony's macOS login Keychain (never in a file or in Git):
//   security add-generic-password -s mymemo-helper -a pin -U -w
// The extension asks for it only when My Memo shows its PIN screen. The PIN is never logged.

const { execFile } = require('child_process');

const SERVICE = 'mymemo-helper';
const ACCOUNT = 'pin';
const MIN_GAP = 5 * 60 * 1000; // the extension tries once per 10 minutes; anything faster is refused

// Resolves the PIN, or null when there is no Keychain item. Rejects on anything else.
function readKeychainPin(run = execFile) {
  return new Promise((resolve, reject) => {
    run('/usr/bin/security', ['find-generic-password', '-s', SERVICE, '-a', ACCOUNT, '-w'],
      { timeout: 10000 }, (err, stdout) => {
        if (err && err.code === 44) return resolve(null); // errSecItemNotFound
        if (err) return reject(new Error('keychain read failed')); // never pass stderr on
        resolve(String(stdout).trim());
      });
  });
}

// POST /login-pin, after the shared token has been checked. Only the extension's background
// worker may ask, and not more than once per MIN_GAP. It is a POST because Chrome leaves the
// Origin header off an extension's GET to a host it has permission for; a POST always carries it.
function pinRoute({ readPin = readKeychainPin, now = Date.now, log = () => {} } = {}) {
  let last = -Infinity;
  return async function route(origin) {
    if (!String(origin || '').startsWith('chrome-extension://')) {
      log('[login] PIN request refused: it did not come from the extension');
      return { status: 403, body: { error: 'forbidden' } };
    }
    if (now() - last < MIN_GAP) {
      log('[login] PIN request refused: asked again too soon');
      return { status: 429, body: { error: 'too soon' } };
    }
    last = now();
    let pin;
    try {
      pin = await readPin();
    } catch (_) {
      log('[login] could not read the PIN from Keychain');
      return { status: 503, body: { error: 'unavailable' } };
    }
    if (pin == null) {
      log('[login] no PIN in the Keychain');
      return { status: 404, body: { error: 'no pin' } };
    }
    if (!/^\d{6}$/.test(pin)) {
      log('[login] the Keychain PIN is not 6 digits');
      return { status: 503, body: { error: 'invalid' } };
    }
    log('[login] PIN handed to the extension');
    return { status: 200, body: { pin } };
  };
}

module.exports = { pinRoute, readKeychainPin, SERVICE, ACCOUNT, MIN_GAP };
