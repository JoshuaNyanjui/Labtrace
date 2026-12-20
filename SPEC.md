# LabTrace Specification

## App Overview

- **App name:** LabTrace
- **Property key:** `labtrace.checklist`

## Jira & Confluence Configuration

- **Project key:** `QMS` (Jira company-managed)
- **Issue types:** `Deviation`, `CAPA`
- **Confluence space:** `QMS`

## Workflow

`Open > Investigation > Pending QA Review > Closed`

## File Layout

```text
manifest.yml
src/
  index.js
  resolver.js
  lib/
    jira.js
    confluence.js
    checklist.js
    audit.js
  frontend/
    index.jsx