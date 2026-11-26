# almostflow. repository instructions

Read the applicable documents under `docs/` and the active ticket in `docs/execution/TICKETS.md` before editing. Work on one approved ticket at a time. Follow the sprint order and acceptance gates in `docs/execution/SPRINTS.md`. Sprint 08 is accepted. Use the roadmap and sprint plan to sequence Sprint 09 once work on it begins. Follow the frozen stack in `docs/architecture/SYSTEM.md`. Surface unresolved product or architecture decisions before implementing affected behavior.

Keep server-side ownership and validation authoritative. Share contracts and tokens across clients while respecting native platform constraints. Keep credentials out of source control and user data out of logs. Use test fixtures and local-only services for development.

Run the ticket's relevant verification. Report changed paths, commands and outcomes, prerequisites still missing, and any unverified acceptance criteria. Record major product or architecture decisions for approval before implementation. Product features require functional interactions and accessible loading, empty, error and success states where applicable.
