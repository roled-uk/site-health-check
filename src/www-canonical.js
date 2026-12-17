import { request, errorMessage } from './http.js';

function unresolved(error) {
  return ['ENOTFOUND', 'EAI_AGAIN', 'ENODATA'].includes(error.code) ||
    (error.cause && unresolved(error.cause));
}

export async function checkWwwCanonical(context) {
  const bare = new URL('/', context.url);
  if (bare.hostname === 'localhost' || bare.hostname.includes(':') || /^[\d.]+$/.test(bare.hostname)) {
    return { id: 'www-canonical', status: 'skip', message: 'WWW variants do not apply to localhost or IP addresses' };
  }
  bare.hostname = bare.hostname.replace(/^www\./, '');
  const www = new URL(bare);
  www.hostname = `www.${bare.hostname}`;
  try {
    const first = await request(bare, context);
    const second = await request(www, context);
    const hosts = [new URL(first.url).hostname, new URL(second.url).hostname];
    return { id: 'www-canonical', status: hosts[0] === hosts[1] ? 'pass' : 'warn',
      message: `${bare.hostname} -> ${hosts[0]}; ${www.hostname} -> ${hosts[1]}` };
  } catch (error) {
    return { id: 'www-canonical', status: unresolved(error) ? 'skip' : 'warn', message: errorMessage(error) };
  }
}
