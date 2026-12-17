const colours = { pass: 32, warn: 33, fail: 31, skip: 36 };

export function report(results, { json = false, colour = false } = {}) {
  if (json) return `${JSON.stringify(results, null, 2)}\n`;
  return results.map(({ site, checks }) => `${site}\n${checks.map(({ id, status, message }) => {
    const label = status.toUpperCase().padEnd(4);
    const symbol = colour ? `\x1b[${colours[status]}m${label}\x1b[0m` : label;
    // Keep remote text from injecting terminal control sequences or extra rows.
    const plain = String(message).replace(/[\x00-\x1f\x7f-\x9f]/g, ' ');
    return `  ${symbol}  ${id.padEnd(16)} ${plain}`;
  }).join('\n')}`).join('\n\n') + '\n';
}

export function exitCode(results) {
  return results.some(({ checks }) => checks.some(({ status }) => status === 'fail')) ? 1 : 0;
}
