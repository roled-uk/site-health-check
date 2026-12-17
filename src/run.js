import { httpUrl } from './http.js';
import { checkTls } from './tls.js';
import { checkHttpsRedirect } from './https-redirect.js';
import { checkWwwCanonical } from './www-canonical.js';
import { checkHeaders } from './headers.js';
import { checkRobots } from './robots.js';
import { checkSitemap } from './sitemap.js';
import { checkResponse } from './response.js';

const checks = [checkTls, checkHttpsRedirect, checkWwwCanonical, checkHeaders,
  checkRobots, checkSitemap, checkResponse];

export async function run(sites, options = {}) {
  const results = new Array(sites.length);
  let next = 0;
  async function worker() {
    while (next < sites.length) {
      const index = next++;
      const context = { timeout: 10000, warnDays: 21, ...options, url: httpUrl(sites[index]) };
      const result = { site: context.url.href, checks: [] };
      for (const check of checks) result.checks.push(await check(context));
      results[index] = result;
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, sites.length) }, worker));
  return results;
}
