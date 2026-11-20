# Copilot and Agent

## 14. AI subsystem

**User request**

Text or supported voice input

**AI Orchestrator**

Context selection · Model routing · Policy checks

**Copilot**

Read, explain, propose

**Agent**

Validated tool execution

**Permission and approval gateway**

Typed tools · Authorization · Audit

**Application services**

Tasks · Calendar · Goals · Health · Notes · Communications

## 15. Initial agent tools

| Tool                       | Permission level                      |
| -------------------------- | ------------------------------------- |
| `tasks.search`             | Read                                  |
| `tasks.create`             | Low-risk write                        |
| `tasks.update`             | Low-risk write                        |
| `calendar.read`            | Read                                  |
| `calendar.proposeSchedule` | Proposal only                         |
| `calendar.createEvent`     | Approval for external calendar writes |
| `habits.readProgress`      | Read                                  |
| `goals.readProgress`       | Read                                  |
| `health.readSummary`       | Sensitive read with consent           |
| `notes.search`             | Read within granted scope             |
| `notes.create`             | Low-risk write                        |
| `communications.draft`     | Draft only                            |
| `communications.send`      | Explicit approval                     |
| `agent.createDailyPlan`    | Proposal only                         |
| `agent.applyDailyPlan`     | Approval required                     |

The agent's access to health and communication data must be controlled separately from general productivity data.

## 16. Agent execution contract

Each agent action requires:

- Typed input schema.
- Authenticated user context.
- Resource ownership validation.
- Permission classification.
- Idempotency key.
- Maximum execution time.
- Retry policy.
- Audit record.
- User-visible outcome.
- Compensation or recovery behavior where possible.

AI tool calls must not execute arbitrary SQL or unrestricted shell commands.

Define tool schemas, approval lifetimes, provider routing, budgets and evaluation cases before implementation.
