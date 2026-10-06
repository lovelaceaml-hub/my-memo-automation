'use strict';

// Connection to the cloud Signal hub's queue: Supabase project lv-preaching, schema signal_hub
// (plan P2-A section 2.3), as login role signal_hub_mac through the Supavisor pooler, over TLS.
// Only used when config signalTransport is "queue"; the "pg" package is loaded only then, so the
// companion still runs without node_modules in file mode.
//
// config.signalQueue: { host, port, database, user, caFile, keychainService }
//   user is "signal_hub_mac.<project ref>" on the pooler. The password is read from the macOS
//   Keychain (service keychainService, default "signal-hub-mac"); it is never in a file.

const fs = require('fs');
const os = require('os');

const home = (p) => String(p || '').replace(/^~(?=\/|$)/, os.homedir());

function poolOptions(qcfg, password, readFile = (p) => fs.readFileSync(p, 'utf8')) {
  if (!qcfg || !qcfg.host || !qcfg.user) throw new Error('signalQueue needs host and user in companion config');
  if (!password) throw new Error(`no queue password in the Keychain (${qcfg.keychainService || 'signal-hub-mac'})`);
  const ssl = { rejectUnauthorized: true };
  if (qcfg.caFile) ssl.ca = readFile(home(qcfg.caFile));
  return {
    host: qcfg.host,
    port: +qcfg.port || 5432,
    database: qcfg.database || 'postgres',
    user: qcfg.user,
    password,
    ssl,
    max: 1,
    idleTimeoutMillis: 60 * 1000,
    connectionTimeoutMillis: 15 * 1000,
    statement_timeout: 15 * 1000,
    application_name: 'my-memo-companion',
  };
}

// Returns query(sql, params) -> rows. The pool reconnects by itself after network drops or sleep.
function makeQuery(qcfg, password, { Pool = null, log = () => {} } = {}) {
  const PoolClass = Pool || require('pg').Pool;
  const pool = new PoolClass(poolOptions(qcfg, password));
  pool.on('error', (e) => log('[queue] connection dropped: ' + e.message));
  const query = async (sql, params = []) => (await pool.query(sql, params)).rows;
  query.end = () => pool.end();
  return query;
}

module.exports = { poolOptions, makeQuery };
