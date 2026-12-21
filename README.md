# LabTrace

> **Codegeist 2026 Submission** — Audit-ready deviation investigation and evidence-gated closure support for regulated biotech labs on Jira and Confluence.

## Overview

LabTrace pairs a **Rovo Agent (`Deviation Analyst`)**, a **UI Kit 2 issue panel**, and a **Forge workflow validator** to help quality teams investigate deviations and manage evidence-gated closures inside a company-managed `QMS` Jira project (`Deviation`, `CAPA`) and `QMS` Confluence space.

**Workflow:** `Open > Investigation > Pending QA Review > Closed`

## Features

- **Related SOP Search (`find-related-sops`)** — Searches the `QMS` Confluence space and returns up to 3 relevant SOP pages with short excerpts.
- **Similar Deviation Search (`find-similar-deviations`)** — Searches `Deviation` issues in the `QMS` Jira project, excluding the current issue (`currentKey`), and returns up to 3 similar cases with short excerpts.
- **Human-Confirmed CAPA Creation (`create-capa`)** — Creates a `CAPA` issue in project `QMS` (ADF description) and records an activity comment only after explicit user confirmation.
- **Shared Closure Checklist Panel & Workflow Gate (`evaluate(issueKey)`)** — Persists checklist state in the `labtrace.checklist` Jira issue property. Both the UI Kit 2 issue panel (`LabTrace`) and the `Deviation closure gate` workflow validator share `evaluate(issueKey)` so the panel and transition gate always agree.
- **Confluence Audit-Trail Page Generation (`generate-audit-page`)** — Looks up the `QMS` Confluence space ID, reuses an existing summary page with the same title or creates a new one via `/wiki/api/v2/pages`, surfaces explicit error details on failure, and posts a Jira comment with the resulting page link or ID.

## Architecture & Setup

### Project Layout

```text
manifest.yml            # Rovo agent, 4 actions, issue panel, workflow validator, scopes
src/
  index.js              # Rovo action handlers and closureGate workflow validator
  resolver.js           # UI Kit 2 resolver (getState, setItem, generateAudit)
  frontend/
    index.jsx           # Native UI Kit 2 LabTrace checklist panel
  lib/
    jira.js             # Jira REST v3 helpers (ADF, issue properties, comments, JQL)
    confluence.js       # Confluence v1 search & v2 space/page lookup and creation
    checklist.js        # labtrace.checklist state and shared evaluate(issueKey)
    audit.js            # Timestamped plain-text activity logging via ADF comments
scripts/
  seed.mjs              # Seeds Confluence QMS SOPs and Jira QMS Deviations/CAPAs
seed/
  sops.json             # Sample SOP pages for Confluence space QMS
  deviations.json       # Sample Deviation and linked CAPA records for Jira project QMS
```

### Required Scopes

Defined in `manifest.yml` (`permissions.scopes`):

- `read:jira-work`
- `write:jira-work`
- `search:confluence`
- `read:space:confluence`
- `read:page:confluence`
- `write:page:confluence`

### Deployment & Installation

1. **Install dependencies and lint:**
   ```bash
   npm install
   forge lint
   ```
2. **Deploy to your target environment** (`development` or `production`):
   ```bash
   forge deploy -e production
   ```
3. **Install on both Jira and Confluence:**
   ```bash
   forge install -e production --site <your-site>.atlassian.net --product jira
   forge install -e production --site <your-site>.atlassian.net --product confluence
   ```
   *(If upgrading an existing install after scope changes, append `--upgrade`.)*

### Seed Sample QMS Data

Set your Atlassian Cloud credentials and run the seed script (ensure Jira project `QMS` with `Deviation` / `CAPA` issue types and Confluence space `QMS` exist):

```bash
SITE=<your-site>.atlassian.net EMAIL=<you@example.com> TOKEN=<api-token> node scripts/seed.mjs
```

### Attach the Workflow Validator

1. In Jira, open **Project settings → Workflows** for the `QMS` project.
2. Edit the workflow for the **Deviation** issue type.
3. Select the transition **Pending QA Review → Closed**.
4. Open **Validators → Add validator**, choose **Deviation closure gate**, and publish the workflow.

## Disclaimer

- All outputs produced by the **Deviation Analyst** Rovo agent and LabTrace summary pages are **drafts for human review**.
- LabTrace **does not claim regulatory compliance certification** with any regulation or standard (e.g., 21 CFR Part 11, EU Annex 11, ISO, or GxP). Teams remain responsible for QA review, verification, and regulatory compliance.
