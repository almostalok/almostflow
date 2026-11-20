# Threat model outline

Trust boundaries include the local app stores, API, worker, database and queue, object storage, OAuth providers, and external AI providers. Model cross-account access, stolen or reused sessions, replayed mutations, provider credential exposure, malicious uploads, untrusted content presented to AI, and unauthorized external actions. Check permissions at execution and bind approval to the proposed action. Include recovery and verification for each boundary as its ticket lands.

## 19. Security controls

| Area                 | Requirement                                              |
| -------------------- | -------------------------------------------------------- |
| Authentication       | Secure sessions, refresh rotation, recovery              |
| Authorization        | Ownership checks on every resource                       |
| Secrets              | Managed secret storage, no secrets in client bundles     |
| Provider credentials | Encrypted storage and scoped access                      |
| Data transport       | HTTPS/TLS                                                |
| Database             | Encryption at rest, least-privilege credentials          |
| Health data          | Explicit consent and access controls                     |
| AI context           | Minimum necessary information                            |
| Audit                | Sensitive actions and permission changes logged          |
| Rate limiting        | Authentication, AI and provider operations               |
| File uploads         | Size/type validation, malware scanning where appropriate |
| Backups              | Encrypted, scheduled and restoration-tested              |
| Account deletion     | Defined deletion and retention workflow                  |
| Supply chain         | Dependency scanning and pinned releases                  |

For Indian users, privacy and consent requirements should be assessed against applicable Indian data protection law and rules before production launch, alongside relevant provider requirements.
