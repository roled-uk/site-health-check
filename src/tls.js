import { connect } from 'node:tls';

export function evaluateExpiry(validTo, now = Date.now(), warnDays = 21) {
  const remaining = (Date.parse(validTo) - Number(now)) / 86400000;
  if (!Number.isFinite(remaining)) return { status: 'fail', message: 'Invalid certificate expiry date' };
  const days = Math.ceil(remaining);
  if (remaining <= 0) return { status: 'fail', message: `Certificate expired (${days} days remaining)` };
  return { status: remaining < warnDays ? 'warn' : 'pass', message: `Certificate expires in ${days} days` };
}

function certificateNames(cert) {
  return `issuer CN: ${cert?.issuer?.CN || 'unavailable'}; subject CN: ${cert?.subject?.CN || 'unavailable'}`;
}

export function checkTls({ url, timeout, warnDays }) {
  if (url.protocol === 'http:') return { id: 'tls', status: 'skip', message: 'HTTP URL has no TLS certificate' };
  return new Promise((resolve) => {
    const host = url.hostname.replace(/^\[|\]$/g, '');
    // Omit SNI for IP literals; certificate hostname verification still applies.
    const isIp = host.includes(':') || /^\d+\.\d+\.\d+\.\d+$/.test(host);
    const socket = connect({ host, port: Number(url.port || 443),
      ...(isIp ? {} : { servername: host }), rejectUnauthorized: true });
    const finish = (result) => {
      clearTimeout(timer);
      socket.destroy();
      resolve({ id: 'tls', ...result });
    };
    const timer = setTimeout(() => finish({ status: 'fail',
      message: `TLS timed out after ${timeout} ms; ${certificateNames(socket.getPeerCertificate())}` }), timeout);
    socket.once('secureConnect', () => {
      const cert = socket.getPeerCertificate();
      const result = evaluateExpiry(cert.valid_to, Date.now(), warnDays);
      finish({ ...result, message: `${result.message}; ${certificateNames(cert)}` });
    });
    socket.once('error', (error) => finish({ status: 'fail',
      message: `Invalid TLS connection: ${error.message}; ${certificateNames(socket.getPeerCertificate())}` }));
  });
}
