'use strict';
const http = require('http');

// A stand-in for the Upstash REST API: the commands store.js sends, with the same results.
function fakeRedis(token) {
  const data = new Map();
  let commands = 0;
  const run = ([cmd, ...a]) => {
    switch (String(cmd).toUpperCase()) {
      case 'GET': return data.has(a[0]) ? data.get(a[0]) : null;
      case 'MGET': return a.map((k) => (data.has(k) ? data.get(k) : null));
      case 'SET': data.set(a[0], String(a[1])); return 'OK';
      case 'DEL': { let n = 0; for (const k of a) if (data.delete(k)) n += 1; return n; }
      case 'EVAL': {
        if (!String(a[0]).includes('caretaker-cas')) throw new Error('unknown script');
        const [, , kDb, kVer, expected, json] = a;
        const v = data.has(kVer) ? data.get(kVer) : '0';
        if (v !== String(expected)) return 0;
        data.set(kDb, json);
        data.set(kVer, String(Number(v) + 1));
        return 1;
      }
      default: throw new Error(`unsupported ${cmd}`);
    }
  };
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      res.setHeader('content-type', 'application/json');
      if (req.headers.authorization !== `Bearer ${token}`) { res.statusCode = 401; return res.end(JSON.stringify({ error: 'Unauthorized' })); }
      try { commands += 1; res.end(JSON.stringify({ result: run(JSON.parse(body)) })); }
      catch (err) { res.statusCode = 400; res.end(JSON.stringify({ error: err.message })); }
    });
  });
  return { server, data, count: () => commands };
}

module.exports = { fakeRedis };
