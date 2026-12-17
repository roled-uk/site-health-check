import { errorMessage } from './http.js';

export function checkResponse(context) {
  if (context.homeError) return { id: 'response', status: 'fail', message: errorMessage(context.homeError) };
  const { status, ms } = context.home;
  return { id: 'response', status: status >= 500 ? 'fail' : ms > 2000 ? 'warn' : 'pass',
    message: `HTTP ${status}; ${ms} ms to full response` };
}
