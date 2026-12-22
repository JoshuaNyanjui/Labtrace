# Privacy Notice — LabTrace

LabTrace runs entirely on the **Atlassian Forge** platform (eligible for the **Runs on Atlassian** program).

## Data Handling

- **No external storage:** LabTrace does not copy, transmit, or store customer or personal data outside Atlassian Cloud.
- **In-site processing:** All Jira and Confluence data (including deviation details, checklist states stored in the `labtrace.checklist` issue property, linked CAPAs, comments, and generated audit-trail pages) is processed strictly within the customer's Atlassian site using scoped Forge API calls (`@forge/api`).
- **No tracking or analytics:** LabTrace does not include third-party trackers, external telemetry, or advertising services.
- **Minimal scopes:** LabTrace requests only the Jira and Confluence scopes declared in `manifest.yml` (`read:jira-work`, `write:jira-work`, `search:confluence`, `read:space:confluence`, `read:page:confluence`, `write:page:confluence`).

## AI Outputs & Human Review

Rovo agent (**Deviation Analyst**) outputs are drafts for human QA review and operate within Atlassian's Rovo governance boundary. LabTrace does not claim regulatory compliance certification (e.g., 21 CFR Part 11 or EU Annex 11).

## Data Deletion

Uninstalling LabTrace from your Atlassian site stops all app processing. Jira issues, comments, issue properties (`labtrace.checklist`), and Confluence pages created by LabTrace remain under your organization's standard Atlassian site administration and retention controls.
