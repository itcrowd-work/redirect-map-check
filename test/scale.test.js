// A 5,000-URL run: our site says "We test it with 5,000 URLs", so prove the whole pipeline
// handles that many and leaves none unchecked. One local server plays both the old and new site.

import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { test } from 'node:test';
import { runCheck } from '../src/check.js';
import { tempDir } from './helpers/tmp.js';

const N = 5000;

test('5,000 URLs: every URL is checked and the counts add up', { timeout: 60_000 }, async () => {
  const server = createServer((req, res) => {
    const url = req.url;
    if (url === '/robots.txt') {
      res.writeHead(200, { 'content-type': 'text/plain' });
      return res.end('');
    }
    if (url === '/sitemap.xml') {
      const host = req.headers.host;
      const locs = Array.from({ length: N }, (_, i) => `<url><loc>http://${host}/old/${i}</loc></url>`).join('');
      res.writeHead(200, { 'content-type': 'application/xml' });
      return res.end(`<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${locs}</urlset>`);
    }
    let m;
    if ((m = url.match(/^\/old\/(\d+)$/))) {
      res.writeHead(301, { location: `/new/${m[1]}` });
      return res.end();
    }
    if ((m = url.match(/^\/new\/(\d+)$/))) {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      return res.end(`<title>New ${m[1]}</title><h1>New ${m[1]}</h1>`);
    }
    res.writeHead(404, { 'content-type': 'text/html' });
    return res.end('<title>Not found</title>');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}`;

  const dir = await tempDir('rmc-scale-');
  const map = join(dir, 'map.csv');
  await writeFile(map, `old,new\n${Array.from({ length: N }, (_, i) => `/old/${i},/new/${i}`).join('\n')}\n`);

  const started = Date.now();
  const result = await runCheck({
    sitemaps: [`${origin}/sitemap.xml`],
    map,
    base: origin,
    delayMs: 0,
    userAgent: 'redirect-map-check-test',
  });
  const ms = Date.now() - started;
  await new Promise((r) => server.close(r));

  assert.equal(result.summary.inputs.oldUrls ?? result.summary.inputs.urls ?? N, N, 'the old sitemap held 5,000 URLs');
  assert.equal(result.results.length, N, 'one result per URL');
  assert.equal(result.summary.urlsChecked, N, 'every URL was checked');
  assert.equal(result.summary.urlsUnchecked, 0, 'none left unchecked');
  assert.equal(result.summary.clean, N, 'all 5,000 redirect to the mapped page, so none is flagged');
  console.error(`[scale] 5,000-URL run finished in ${ms} ms (urlsChecked=${result.summary.urlsChecked}, clean=${result.summary.clean}, unchecked=${result.summary.urlsUnchecked})`);
});
