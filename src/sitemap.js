import { request, errorMessage } from './http.js';

export function looksLikeSitemap(text) {
  const xml = text.replace(/<!--[\s\S]*?-->/g, '').replace(/^\s*<\?xml[\s\S]*?\?>/, '').trim();
  return /^<(urlset|sitemapindex)(?=[\s/>])/i.test(xml);
}

export async function checkSitemap(context) {
  try {
    const url = new URL(context.sitemaps?.[0] || '/sitemap.xml', context.url);
    const result = await request(url, context);
    return { id: 'sitemap', status: result.status === 200 && looksLikeSitemap(result.text) ? 'pass' : 'warn',
      message: `${result.url} (HTTP ${result.status})${looksLikeSitemap(result.text) ? '; sitemap XML found' : '; sitemap XML not found'}` };
  } catch (error) {
    return { id: 'sitemap', status: 'warn', message: errorMessage(error) };
  }
}
