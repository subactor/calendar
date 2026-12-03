# Ticket 012: Add deployment.json for auto-update-pull

- **ID**: ticket-012
- **Owner**: owner:tom
- **Status**: IN_PROGRESS
- **Workflow state**: EDIT
- **Created**: 2026-12-03

## Goal and scope

Adopt `wellmanifest.deployment/v1` (`deployment.json`, `auto-update-pull`) with verified SHA-256 digests and whitelist `deployment.json` in `.governance/manifest.json`.

## Acceptance criteria

- [x] AC-01: deployment.json (wellmanifest.deployment/v1, auto-update-pull) added with verified SHA-256 digests and registered in .governance/manifest.json; governance-check.sh and wellman check pass with 0 errors.

## Tracking boundary

This directory contains the minimal reviewed intent. Optional participant prose
and raw command logs are not required delivery output.

<!-- ticket-radar:start -->
## Ticket Radar

Initial planned-scope estimate; advisory only, not execution or merge approval.

| Measure | Initial assessment |
| --- | --- |
| Impact score | 56/100 |
| Complexity | M |
| Estimated effort | 52 min |
| Planning budget | 30 min |
| Split recommended | yes |

Diagnostics: RADAR-ACCEPTANCE-MISSING, RADAR-BUDGET-EXCEEDED.
<!-- ticket-radar:end -->
