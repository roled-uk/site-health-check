# site-health-check

[![CI](https://github.com/roled-uk/site-health-check/actions/workflows/ci.yml/badge.svg)](https://github.com/roled-uk/site-health-check/actions/workflows/ci.yml) [![Licence: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

A small, read-only website health checker for developers and agencies. Node.js
20 or newer; no runtime dependencies, build step or JavaScript rendering.

- **TLS:** certificate validity, days until expiry and issuer/subject CN help catch renewals before visitors see errors.
- **HTTPS redirects:** follows HTTP to HTTPS, reporting the chain, so visitors reach an encrypted connection.
- **WWW canonical:** compares the final hosts of bare and www variants to spot inconsistent destinations.
- **Headers:** recommends HSTS, nosniff, CSP or X-Frame-Options, and Referrer-Policy for browser protections.
- **robots.txt:** checks for a text response and reports Sitemap directives for crawler discovery.
- **Sitemap:** checks the first robots Sitemap URL, or `/sitemap.xml`, for sitemap XML.
- **Response:** reports status and time to the complete response, flagging server errors and responses over two seconds.

From a clone, with no install step:

```sh
npx --offline -- site-health-check example.com
node bin/site-health-check.js example.com
```

For a command available outside the clone:

```sh
npm link
site-health-check example.com https://www.example.com
```

Read a file with one URL or domain per line; blank lines and lines starting with
`#` are ignored. Bare domains use HTTPS.

```sh
site-health-check --file sites.txt --timeout 10000 --warn-days 21
site-health-check example.com --json
node --test
```

Illustrative output (actual values vary):

```text
https://example.com/
  PASS  tls              Certificate expires in 60 days; issuer CN: Example CA; subject CN: example.com
  PASS  https-redirect   http://example.com/ -> https://example.com/
  PASS  www-canonical    example.com -> example.com; www.example.com -> example.com
  WARN  headers          Missing: strict-transport-security
  PASS  robots           robots.txt found; Sitemap: https://example.com/sitemap.xml
  PASS  sitemap          https://example.com/sitemap.xml (HTTP 200); sitemap XML found
  PASS  response         HTTP 200; 140 ms to full response
```

JSON mode prints an array of `{ "site": "https://example.com/", "checks": [...] }`;
each check has `id`, `status` (`pass`, `warn`, `fail`, `skip`) and `message`.
Exit codes for CI or cron: **0** means no failures (warnings/skips allowed), **1**
means a failed check, **2** means invalid usage or an unreadable input file.
Colour is used only on a terminal with `NO_COLOR` unset.

Checks run sequentially per site, with up to four sites at once. Each network
call has a timeout; redirects have a five-hop limit. Requests use GET, send no
cookies or credentials, and identify as `site-health-check/1.0.0`.

Limitations: checks inspect one supplied home page and root discovery files,
without rendering JavaScript. WWW checks skip localhost/IP targets or unresolved
variants. HTTP inputs skip TLS. Redirect timing includes all hops and body transfer;
it is a single sample, not a performance benchmark. Sitemap detection is a simple
root-element check, not XML validation. Headers are advice, not a security audit.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for setup, tests and pull request guidance.

## Security

See [SECURITY.md](SECURITY.md) for supported versions and private vulnerability reporting.
