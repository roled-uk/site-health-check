import { parseArgs } from 'node:util';
import { readFileSync } from 'node:fs';
import { httpUrl } from './http.js';
import { run } from './run.js';
import { report, exitCode } from './report.js';

export const usage = `Usage: site-health-check <url-or-domain>... [--file sites.txt] [--json] [--timeout 10000] [--warn-days 21]

  --file PATH       Read sites, one per line; blank lines and # comments ignored
  --json            Print a JSON array
  --timeout MS      Timeout per network request (default: 10000)
  --warn-days DAYS  Warn below this certificate lifetime (default: 21)
  --help, -h        Show this help
`;

export function parseArguments(args, readFile = readFileSync) {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, strict: true,
    options: { file: { type: 'string' }, json: { type: 'boolean' },
      timeout: { type: 'string', default: '10000' }, 'warn-days': { type: 'string', default: '21' },
      help: { type: 'boolean', short: 'h' } } });
  if (values.help) return { help: true };
  const timeout = Number(values.timeout);
  const warnDays = Number(values['warn-days']);
  if (!/^\d+$/.test(values.timeout) || timeout < 1 || timeout > 2147483647) throw new Error('--timeout must be an integer from 1 to 2147483647');
  if (!/^\d+$/.test(values['warn-days']) || !Number.isSafeInteger(warnDays)) throw new Error('--warn-days must be a non-negative safe integer');
  const inputs = [...positionals];
  if (values.file !== undefined) {
    inputs.push(...readFile(values.file, 'utf8').split(/\r?\n/)
      .map((line) => line.trim()).filter((line) => line && !line.startsWith('#')));
  }
  if (!inputs.length) throw new Error('Provide at least one URL or domain');
  const sites = inputs.map((input) => httpUrl(input.includes('://') ? input : `https://${input}`).href);
  return { sites, timeout, warnDays, json: values.json || false };
}

export async function main(args, { stdout = process.stdout, stderr = process.stderr, runner = run } = {}) {
  let options;
  try {
    options = parseArguments(args);
  } catch (error) {
    stderr.write(`${error.message}\n${usage}`);
    return 2;
  }
  if (options.help) { stdout.write(usage); return 0; }
  const results = await runner(options.sites, options);
  stdout.write(report(results, { json: options.json, colour: Boolean(stdout.isTTY) && process.env.NO_COLOR === undefined }));
  return exitCode(results);
}
