import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { request, VERSION } from '../src/http.js';
import { evaluateExpiry, checkTls } from '../src/tls.js';
import { checkHttpsRedirect } from '../src/https-redirect.js';
import { checkWwwCanonical } from '../src/www-canonical.js';
import { evaluateHeaders } from '../src/headers.js';
import { parseSitemaps, checkRobots } from '../src/robots.js';
import { looksLikeSitemap, checkSitemap } from '../src/sitemap.js';
import { checkResponse } from '../src/response.js';
import { parseArguments, main } from '../src/cli.js';
import { report, exitCode } from '../src/report.js';
import { run } from '../src/run.js';

async function server(t, handler) {
  const instance = createServer(handler);
  await new Promise((resolve) => instance.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve, reject) => {
    instance.close((error) => error ? reject(error) : resolve());
    instance.closeAllConnections();
  }));
  return `http://127.0.0.1:${instance.address().port}`;
}

const recommended = {
  'strict-transport-security': 'max-age=31536000',
  'x-content-type-options': 'nosniff',
  'content-security-policy': "default-src 'self'",
  'referrer-policy': 'strict-origin-when-cross-origin',
};
const context = (url, extra = {}) => ({ url: new URL(url), timeout: 1000, warnDays: 21, ...extra });

test('manual redirects resolve relative URLs, preserve a chain and stop at five hops', async (t) => {
  const base = await server(t, (req, res) => {
    const count = Number(req.url.slice(1));
    if (req.url === '/loop') res.writeHead(302, { location: '/loop' }).end();
    else if (count > 0) res.writeHead(302, { location: String(count - 1) }).end();
    else res.end('finished');
  });
  const result = await request(`${base}/5`);
  assert.equal(result.status, 200);
  assert.equal(result.text, 'finished');
  assert.deepEqual(result.chain, [5, 4, 3, 2, 1, 0].map((n) => `${base}/${n}`));
  await assert.rejects(request(`${base}/6`), /Redirect limit \(5 hops\)/);
  await assert.rejects(request(`${base}/loop`), /Redirect loop/);
});

test('requests reject unsafe schemes and credentials, including redirect targets', async (t) => {
  let hits = 0;
  const base = await server(t, (req, res) => {
    hits++;
    res.writeHead(302, { location: req.url === '/credentials' ? 'http://user:secret@example.com/' : 'file:///etc/passwd' }).end();
  });
  await assert.rejects(request('ftp://example.com'), /Only http and https/);
  await assert.rejects(request('http://user:secret@example.com'), /credentials/);
  await assert.rejects(request(base), /Only http and https/);
  await assert.rejects(request(`${base}/credentials`), /credentials/);
  assert.equal(hits, 2);
});

test('requests identify the tool and omit credentials, including after Set-Cookie', async (t) => {
  const seen = [];
  const base = await server(t, (req, res) => {
    seen.push(req.headers);
    if (req.url === '/') res.writeHead(302, { location: '/end', 'set-cookie': 'session=example' }).end();
    else res.end('ok');
  });
  await request(base);
  assert.equal(seen.length, 2);
  for (const headers of seen) {
    assert.equal(headers['user-agent'], `site-health-check/${VERSION}`);
    assert.equal(headers.cookie, undefined);
    assert.equal(headers.authorization, undefined);
  }
  await request(base, { fetchImpl: async (_, options) => {
    assert.equal(options.method, 'GET');
    assert.equal(options.redirect, 'manual');
    assert.equal(options.credentials, 'omit');
    assert.ok(options.signal instanceof AbortSignal);
    return new Response('ok');
  } });
});

test('timeout covers both waiting for headers and reading the full body', async (t) => {
  const base = await server(t, (req, res) => {
    if (req.url === '/body') { res.writeHead(200); res.write('partial'); }
  });
  await assert.rejects(request(base, { timeout: 50 }), /timed out after 50 ms/);
  await assert.rejects(request(`${base}/body`, { timeout: 50 }), /timed out after 50 ms/);
});

test('HTTPS redirect check passes for HTTPS destinations, fails for HTTP and errors', async () => {
  const fake = async (url) => url.startsWith('http:')
    ? new Response(null, { status: 301, headers: { location: 'https://example.com/' } }) : new Response('ok');
  const passed = await checkHttpsRedirect(context('https://example.com/', { fetchImpl: fake }));
  assert.equal(passed.status, 'pass');
  assert.equal(passed.message, 'http://example.com/ -> https://example.com/');
  const failed = await checkHttpsRedirect(context('https://example.com/', { fetchImpl: async () => new Response('ok') }));
  assert.equal(failed.status, 'fail');
  const error = await checkHttpsRedirect(context('https://example.com/', { fetchImpl: async () => { throw new Error('offline'); } }));
  assert.equal(error.status, 'fail');
  assert.match(error.message, /offline/);
});

test('WWW check compares final hosts, skips DNS failures and warns for other errors', async () => {
  const same = async (url) => new URL(url).hostname === 'www.example.com'
    ? new Response(null, { status: 301, headers: { location: 'https://example.com/' } }) : new Response('ok');
  assert.equal((await checkWwwCanonical(context('https://example.com/', { fetchImpl: same }))).status, 'pass');
  const different = async () => new Response('ok');
  assert.equal((await checkWwwCanonical(context('https://www.example.com/', { fetchImpl: different }))).status, 'warn');
  for (const [code, expected] of [['ENOTFOUND', 'skip'], ['ECONNREFUSED', 'warn']]) {
    const fetchImpl = async (url) => {
      if (new URL(url).hostname.startsWith('www.')) throw new Error('fetch failed', { cause: Object.assign(new Error(), { code }) });
      return new Response('ok');
    };
    assert.equal((await checkWwwCanonical(context('https://example.com/', { fetchImpl }))).status, expected);
  }
  assert.equal((await checkWwwCanonical(context('http://127.0.0.1/'))).status, 'skip');
});

test('headers require every recommendation, accepting either framing header', () => {
  assert.equal(evaluateHeaders(new Headers(recommended)).status, 'pass');
  const alternate = new Headers(recommended);
  alternate.delete('content-security-policy');
  alternate.set('x-frame-options', 'DENY');
  alternate.set('x-content-type-options', 'NoSnIfF');
  assert.equal(evaluateHeaders(alternate).status, 'pass');
  const missing = evaluateHeaders(new Headers({ 'x-content-type-options': 'invalid' }));
  assert.equal(missing.status, 'warn');
  for (const name of ['strict-transport-security', 'x-content-type-options: nosniff',
    'content-security-policy or x-frame-options', 'referrer-policy']) assert.ok(missing.message.includes(name));
});

test('robots parsing handles multiple case-insensitive Sitemap lines and comments', () => {
  assert.deepEqual(parseSitemaps('# Sitemap: ignored\r\nUser-agent: *\r\n Sitemap: https://example.com/a.xml\r\nsitemap: /b.xml # note\nSitemap: \nDisallow: /private'),
    ['https://example.com/a.xml', '/b.xml']);
});

test('robots warns on missing, empty, HTML and failed responses, and notes sitemap URLs', async () => {
  for (const response of [new Response('', { status: 404 }), new Response(''),
    new Response('<html>missing</html>', { headers: { 'content-type': 'text/html' } })]) {
    assert.equal((await checkRobots(context('http://example.com', { fetchImpl: async () => response }))).status, 'warn');
  }
  const ctx = context('http://example.com', { fetchImpl: async () => new Response('Sitemap: /map.xml') });
  assert.match((await checkRobots(ctx)).message, /Sitemap: \/map.xml/);
  assert.deepEqual(ctx.sitemaps, ['/map.xml']);
  assert.equal((await checkRobots(context('http://example.com', { fetchImpl: async () => { throw new Error('offline'); } }))).status, 'warn');
});

test('sitemap detection accepts both XML roots and rejects HTML and misleading text', () => {
  for (const xml of ['<urlset></urlset>', '<?xml version="1.0"?>\n<urlset xmlns="example"></urlset>',
    '<!-- note --> <sitemapindex></sitemapindex>', '<urlset/>']) assert.equal(looksLikeSitemap(xml), true, xml);
  for (const text of ['', '<html><urlset></urlset></html>', 'not XML <urlset>', '<urlsetfake>', '<!-- <urlset> -->']) {
    assert.equal(looksLikeSitemap(text), false, text);
  }
});

test('sitemap uses the robots URL or root fallback and warns for status, XML and request failures', async () => {
  for (const sitemaps of [undefined, ['/from-robots.xml']]) {
    const ctx = context('http://example.com/nested', { sitemaps, fetchImpl: async (url) => {
      assert.equal(url, `http://example.com${sitemaps?.[0] || '/sitemap.xml'}`);
      return new Response('<sitemapindex></sitemapindex>');
    } });
    assert.equal((await checkSitemap(ctx)).status, 'pass');
  }
  for (const response of [new Response('<urlset/>', { status: 404 }), new Response('<html>no</html>')]) {
    assert.equal((await checkSitemap(context('http://example.com', { fetchImpl: async () => response }))).status, 'warn');
  }
  assert.equal((await checkSitemap(context('http://example.com', { sitemaps: ['file:///map.xml'] }))).status, 'warn');
});

test('TLS expiry evaluation covers valid, warning boundary, expired and invalid dates', () => {
  const now = Date.parse('2026-01-01T00:00:00Z');
  const expiry = (days) => new Date(now + days * 86400000).toUTCString();
  assert.equal(evaluateExpiry(expiry(22), now, 21).status, 'pass');
  assert.equal(evaluateExpiry(expiry(21), now, 21).status, 'pass');
  assert.equal(evaluateExpiry(expiry(20.5), now, 21).status, 'warn');
  assert.match(evaluateExpiry(expiry(2), now, 21).message, /2 days/);
  assert.equal(evaluateExpiry(expiry(0), now, 21).status, 'fail');
  assert.equal(evaluateExpiry(expiry(-2), now, 21).status, 'fail');
  assert.equal(evaluateExpiry('invalid', now, 21).status, 'fail');
  assert.equal(checkTls(context('http://example.com')).status, 'skip');
});

test('response evaluation fails server and network errors and warns only above two seconds', () => {
  for (const [status, ms, expected] of [[200, 1999, 'pass'], [200, 2000, 'pass'],
    [200, 2001, 'warn'], [404, 100, 'pass'], [503, 3000, 'fail']]) {
    const result = checkResponse({ home: { status, ms } });
    assert.equal(result.status, expected);
    assert.match(result.message, new RegExp(`HTTP ${status}; ${ms} ms`));
  }
  assert.equal(checkResponse({ homeError: new Error('offline') }).status, 'fail');
});

test('CLI parses domains, URLs, files, comments and option values', () => {
  const parsed = parseArguments(['example.com', 'http://example.com/path', '--file', 'sites.txt',
    '--json', '--timeout', '500', '--warn-days', '0'], (file, encoding) => {
    assert.equal(file, 'sites.txt');
    assert.equal(encoding, 'utf8');
    return '\r\n # comment\r\n www.example.com \r\n';
  });
  assert.deepEqual(parsed, { sites: ['https://example.com/', 'http://example.com/path', 'https://www.example.com/'],
    json: true, timeout: 500, warnDays: 0 });
  assert.equal(parseArguments(['example.com']).timeout, 10000);
  assert.equal(parseArguments(['example.com']).warnDays, 21);
  assert.deepEqual(parseArguments(['--help']), { help: true });
  for (const args of [[], ['--bad'], ['--timeout'], ['example.com', '--timeout', '0'],
    ['example.com', '--timeout', '2147483648'], ['example.com', '--timeout', '1.5'],
    ['example.com', '--warn-days', '-1'], ['example.com', '--warn-days', 'Infinity'],
    ['ftp://example.com'], ['https://user:secret@example.com'], ['bad domain']]) {
    assert.throws(() => parseArguments(args), undefined, args.join(' '));
  }
  assert.throws(() => parseArguments(['--file', 'absent'], () => { throw new Error('unreadable'); }), /unreadable/);
});

test('CLI returns usage errors, help and check exit codes with JSON output', async () => {
  let out = '';
  let err = '';
  const io = { stdout: { write: (text) => { out += text; } }, stderr: { write: (text) => { err += text; } } };
  assert.equal(await main(['--help'], io), 0);
  assert.match(out, /Usage: site-health-check/);
  out = '';
  assert.equal(await main(['--bad'], io), 2);
  assert.equal(out, '');
  assert.match(err, /Unknown option/);
  for (const [status, code] of [['pass', 0], ['warn', 0], ['skip', 0], ['fail', 1]]) {
    out = '';
    const results = [{ site: 'https://example.com/', checks: [{ id: 'response', status, message: 'example' }] }];
    assert.equal(await main(['example.com', '--json'], { ...io, runner: async () => results }), code);
    assert.deepEqual(JSON.parse(out), results);
  }
});

test('reports preserve JSON shape and print readable optionally coloured statuses', () => {
  const results = [{ site: 'https://example.com/', checks: [
    { id: 'response', status: 'warn', message: 'HTTP 200; 2100 ms\n\x1b[31m' },
  ] }];
  assert.deepEqual(JSON.parse(report(results, { json: true })), results);
  assert.deepEqual(Object.keys(JSON.parse(report(results, { json: true }))[0]), ['site', 'checks']);
  assert.match(report(results), /WARN  response\s+HTTP 200/);
  assert.equal(report(results).includes('\x1b'), false);
  assert.ok(report(results, { colour: true }).includes('\x1b[33mWARN\x1b[0m'));
  assert.equal(exitCode(results), 0);
});

test('run checks a local site end to end and follows robots sitemap discovery', async (t) => {
  const paths = [];
  const base = await server(t, (req, res) => {
    paths.push(req.url);
    if (req.url === '/robots.txt') res.writeHead(200, { 'content-type': 'text/plain' }).end('User-agent: *\nSitemap: /discovered.xml');
    else if (req.url === '/discovered.xml') res.end('<?xml version="1.0"?><urlset></urlset>');
    else res.writeHead(200, recommended).end('home');
  });
  const results = await run([`${base}/`]);
  assert.equal(results[0].site, `${base}/`);
  assert.deepEqual(results[0].checks.map(({ id, status }) => [id, status]), [
    ['tls', 'skip'], ['https-redirect', 'fail'], ['www-canonical', 'skip'],
    ['headers', 'pass'], ['robots', 'pass'], ['sitemap', 'pass'], ['response', 'pass'],
  ]);
  for (const check of results[0].checks) {
    assert.deepEqual(Object.keys(check).sort(), ['id', 'message', 'status']);
    assert.equal(typeof check.message, 'string');
  }
  assert.deepEqual(paths, ['/', '/', '/robots.txt', '/discovered.xml']);
  assert.match(results[0].checks.at(-1).message, /HTTP 200; \d+ ms/);
  assert.equal(exitCode(results), 1);
});

test('run records network failures and continues the remaining checks', async () => {
  const results = await run(['http://127.0.0.1/'], { fetchImpl: async () => { throw new Error('offline'); } });
  assert.deepEqual(results[0].checks.map(({ status }) => status), ['skip', 'fail', 'skip', 'warn', 'warn', 'warn', 'fail']);
});

test('run limits concurrent sites to four, keeps site order and checks sequential', async (t) => {
  let active = 0;
  let maximum = 0;
  const perSite = new Map();
  const fetchImpl = async (url) => {
    const { port, pathname } = new URL(url);
    const calls = perSite.get(port) || [];
    calls.push(pathname);
    perSite.set(port, calls);
    active++;
    maximum = Math.max(maximum, active);
    await new Promise((resolve) => setTimeout(resolve, 5));
    active--;
    return new Response(pathname === '/sitemap.xml' ? '<urlset></urlset>' : 'home');
  };
  const sites = Array.from({ length: 7 }, (_, n) => `http://127.0.0.1:${10000 + n}/`);
  const results = await run(sites, { fetchImpl });
  assert.equal(maximum, 4);
  assert.deepEqual(results.map(({ site }) => site), sites);
  for (const calls of perSite.values()) assert.deepEqual(calls, ['/', '/', '/robots.txt', '/sitemap.xml']);
});

async function cli(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['bin/site-health-check.js', ...args], { cwd: new URL('..', import.meta.url) });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.once('error', reject);
    child.once('close', (code) => resolve({ code, stdout, stderr }));
  });
}

test('CLI executable prints help, exits 2 for a bad flag and emits JSON for a local site', async (t) => {
  const help = await cli(['--help']);
  assert.equal(help.code, 0);
  assert.match(help.stdout, /Usage: site-health-check/);
  const bad = await cli(['--bad']);
  assert.equal(bad.code, 2);
  assert.match(bad.stderr, /Unknown option/);
  const base = await server(t, (_, res) => res.end('ok'));
  const result = await cli([base, '--json']);
  assert.equal(result.code, 1);
  assert.equal(result.stderr, '');
  assert.equal(JSON.parse(result.stdout)[0].checks.length, 7);
});
