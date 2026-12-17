# Changelog

All notable changes to this project are documented here, following the Keep a
Changelog format. Versions follow Semantic Versioning.

## [1.0.0] - 2026-12-17

### Added

- A read-only website health checker for Node.js 20 or newer, with no runtime dependencies or build step.
- TLS certificate validity, expiry warnings and issuer/subject common name reporting.
- HTTP-to-HTTPS redirect chains and comparison of bare and www canonical hosts.
- Recommendations for HSTS, nosniff, framing protection and Referrer-Policy headers.
- robots.txt checks, Sitemap directive discovery and sitemap XML root detection with a `/sitemap.xml` fallback.
- HTTP status and full-response timing, flagging server errors and responses over two seconds.
- URL, domain and file inputs; configurable request timeouts and certificate warning thresholds; up to four sites checked concurrently.
- Terminal and JSON reports, optional terminal colour and exit codes for automation, with tests using the built-in Node.js test runner.

[1.0.0]: https://github.com/roled-uk/site-health-check/releases/tag/v1.0.0
