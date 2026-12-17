import { request, errorMessage } from './http.js';

export function parseSitemaps(text) {
  return text.split(/\r?\n/).flatMap((line) => {
    const match = line.match(/^\s*Sitemap:\s*([^#]+?)(?:\s*#.*)?$/i);
    return match ? [match[1].trim()].filter(Boolean) : [];
  });
}

export async function checkRobots(context) {
  try {
    const result = await request(new URL('/robots.txt', context.url), context);
    const isText = !result.headers.get('content-type') || /^text\/plain\b/i.test(result.headers.get('content-type'));
    const valid = result.status === 200 && isText && Boolean(result.text.trim());
    context.sitemaps = valid ? parseSitemaps(result.text) : [];
    return { id: 'robots', status: valid ? 'pass' : 'warn',
      message: valid ? `robots.txt found${context.sitemaps.length ? `; Sitemap: ${context.sitemaps.join(', ')}` : ''}`
        : `robots.txt missing or not text (HTTP ${result.status})` };
  } catch (error) {
    return { id: 'robots', status: 'warn', message: errorMessage(error) };
  }
}
