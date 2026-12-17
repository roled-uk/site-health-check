export const VERSION = '1.0.0';
const redirects = new Set([301, 302, 303, 307, 308]);

export function httpUrl(value) {
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new Error('Only http and https URLs are allowed');
  }
  if (url.username || url.password) throw new Error('URLs must not contain credentials');
  url.hash = '';
  return url;
}

export async function request(value, { timeout = 10000, fetchImpl = fetch } = {}) {
  let url = httpUrl(value);
  const chain = [];
  const seen = new Set();
  const started = Date.now();
  for (;;) {
    if (seen.has(url.href)) throw new Error(`Redirect loop: ${chain.join(' -> ')} -> ${url.href}`);
    seen.add(url.href);
    chain.push(url.href);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const response = await fetchImpl(url.href, {
        method: 'GET', redirect: 'manual', credentials: 'omit',
        headers: { 'User-Agent': `site-health-check/${VERSION}` },
        signal: controller.signal,
      });
      const location = response.headers.get('location');
      if (redirects.has(response.status) && location) {
        await response.body?.cancel();
        if (chain.length > 5) throw new Error(`Redirect limit (5 hops): ${chain.join(' -> ')}`);
        url = httpUrl(new URL(location, url));
        continue;
      }
      const text = await response.text();
      return { url: url.href, status: response.status, headers: response.headers,
        text, chain, ms: Date.now() - started };
    } catch (error) {
      if (controller.signal.aborted) throw new Error(`Request timed out after ${timeout} ms`, { cause: error });
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }
}

export function errorMessage(error) {
  return error.cause?.code ? `${error.message} (${error.cause.code})` : error.message;
}
