import { request, errorMessage } from './http.js';

export async function checkHttpsRedirect(context) {
  const start = new URL('/', context.url);
  start.protocol = 'http:';
  try {
    const result = await request(start, context);
    const secure = new URL(result.url).protocol === 'https:';
    return { id: 'https-redirect', status: secure ? 'pass' : 'fail',
      message: (secure ? '' : 'Stays on http: ') + result.chain.join(' -> ') };
  } catch (error) {
    return { id: 'https-redirect', status: 'fail', message: errorMessage(error) };
  }
}
