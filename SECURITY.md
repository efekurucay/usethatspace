# Security

Use That Space is an early-access, single-owner application. Only issue keys to tools you trust to read and modify every artifact, including the archive. Spaces organize work and provide no tenant isolation. Use separate deployments for separate trust domains. Protect database files, exports, environment variables and backups like the original material.

Use the [hosting checklist](wiki/modules/hosting.md) and review [the trust boundaries](wiki/modules/security.md) before exposing a service. Do not rely on HTML preview to contain deliberately hostile code. Keep secrets out of artifact bundles.

## Reporting

Report a security issue privately to the repository owner through GitHub private vulnerability reporting when available or a private contact method on the maintainer's GitHub profile. Include the affected release, environment and impact. Use synthetic test data. Do not publish private access links, cookies, tokens, customer data or unpatched security details in public issues.
