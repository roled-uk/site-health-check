import { request, errorMessage } from './http.js';

export function evaluateHeaders(headers) {
  const missing = [];
  if (!headers.get('strict-transport-security')) missing.push('strict-transport-security');
  if (headers.get('x-content-type-options')?.trim().toLowerCase() !== 'nosniff') missing.push('x-content-type-options: nosniff');
  if (!headers.get('content-security-policy') && !headers.get('x-frame-options')) missing.push('content-security-policy or x-frame-options');
  if (!headers.get('referrer-policy')) missing.push('referrer-policy');
  return { id: 'headers', status: missing.length ? 'warn' : 'pass',
    message: missing.length ? `Missing: ${missing.join(', ')}` : 'All recommended headers present' };
}

export async function checkHeaders(context) {
  try {
    context.home = await request(context.url, context);
    return evaluateHeaders(context.home.headers);
  } catch (error) {
    context.homeError = error;
    return { id: 'headers', status: 'warn', message: errorMessage(error) };
  }
}
