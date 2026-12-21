/**
 * index.js — Rovo action handlers and Jira workflow validator for LabTrace.
 *
 * Every action catches its own errors and returns a plain-text string.
 * closureGate calls the shared evaluate(issue.key) helper and returns
 * { result: missing.length === 0, errorMessage }.
 */
import api, { route } from '@forge/api';
import {
  PROJECT_KEY,
  textToAdf,
  getIssue,
  searchIssues
} from './lib/jira.js';
import {
  SPACE_KEY,
  ConfluenceError,
  searchPages,
  getSpaceId,
  findPageByTitle,
  createPage
} from './lib/confluence.js';
import { getChecklist, evaluate } from './lib/checklist.js';
import { logEvent } from './lib/audit.js';

/**
 * Normalizes event input from Forge action/function invocations.
 */
function getPayload(event) {
  if (!event || typeof event !== 'object') return {};
  return event.payload && typeof event.payload === 'object' ? event.payload : event;
}

/**
 * Safely converts a caught error into a plain-text string.
 */
function toErrorText(err, fallback) {
  if (!err) return fallback;
  if (typeof err === 'string') return err;
  return err.message || fallback;
}

/**
 * Sanitizes user-supplied search queries by stripping control characters,
 * quotes, and backslashes, normalizing whitespace, and capping length.
 */
function sanitizeQuery(value) {
  return String(value || '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/["'\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
}

/**
 * Escapes double quotes and backslashes for safe inclusion in a JQL string literal.
 */
function escapeJql(value) {
  return String(value || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

/**
 * Escapes HTML special characters for safe inclusion in Confluence storage format.
 */
function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Resolves and sanitizes a search query from explicit input or the issue summary.
 */
async function resolveQuery(payload) {
  const currentKey = String(
    payload.currentKey || payload.issueKey || (payload.issue && payload.issue.key) || ''
  ).trim();

  const explicit = sanitizeQuery(payload.query);
  if (explicit) {
    return { ok: true, query: explicit, currentKey };
  }

  if (!currentKey) {
    return { ok: false, error: 'Provide either a search query or an issue key.' };
  }

  const issueRes = await getIssue(currentKey);
  if (!issueRes.ok) {
    return { ok: false, error: issueRes.error };
  }

  const summary = sanitizeQuery(issueRes.issue.summary);
  if (!summary) {
    return { ok: false, error: `Issue ${currentKey} has no summary to search with.` };
  }

  return { ok: true, query: summary, currentKey };
}

/**
 * Searches the QMS Confluence space for up to 3 related SOP pages.
 */
export async function findRelatedSops(event) {
  try {
    const payload = getPayload(event);
    const resolved = await resolveQuery(payload);
    if (!resolved.ok) return resolved.error;

    const res = await searchPages(resolved.query);
    if (!res.ok) return res.error || 'Failed to search related SOPs.';

    if (!res.results.length) {
      return `No related SOP pages found in Confluence space ${SPACE_KEY} for "${resolved.query}".`;
    }

    const lines = res.results.slice(0, 3).map((page, index) => {
      const excerpt = page.excerpt || 'No excerpt available.';
      return `${index + 1}. ${page.title} (${page.url || page.id})\n   ${excerpt}`;
    });

    return `Top ${Math.min(3, res.results.length)} related SOP page(s) in ${SPACE_KEY}:\n${lines.join('\n')}`;
  } catch (err) {
    return toErrorText(err, 'Unexpected error searching related SOPs.');
  }
}

/**
 * Searches Jira project QMS for up to 3 similar Deviation issues,
 * excluding currentKey when provided.
 */
export async function findSimilarDeviations(event) {
  try {
    const payload = getPayload(event);
    const resolved = await resolveQuery(payload);
    if (!resolved.ok) return resolved.error;

    const excludeClause = resolved.currentKey
      ? ` AND key != "${escapeJql(resolved.currentKey)}"`
      : '';
    const jql = `project = "${PROJECT_KEY}" AND issuetype = "Deviation"${excludeClause} AND text ~ "${escapeJql(resolved.query)}" ORDER BY updated DESC`;

    const res = await searchIssues(jql);
    if (!res.ok) return res.error || 'Failed to search similar Deviations.';

    if (!res.results.length) {
      return `No similar Deviation issues found in project ${PROJECT_KEY} for "${resolved.query}".`;
    }

    const lines = res.results.slice(0, 3).map((item, index) => {
      const excerpt = item.excerpt || 'No description excerpt.';
      return `${index + 1}. ${item.key} [${item.status || 'Unknown'}] ${item.summary}\n   ${excerpt}`;
    });

    return `Top ${Math.min(3, res.results.length)} similar Deviation(s) in ${PROJECT_KEY}:\n${lines.join('\n')}`;
  } catch (err) {
    return toErrorText(err, 'Unexpected error searching similar Deviations.');
  }
}

/**
 * Creates a CAPA issue in Jira project QMS using ADF for the description.
 */
export async function createCapa(event) {
  try {
    const payload = getPayload(event);
    const sourceKey = String(
      payload.deviationKey || payload.currentKey || payload.issueKey || (payload.issue && payload.issue.key) || ''
    ).trim();
    const summary = String(payload.summary || '').trim();

    if (!summary) {
      return 'Summary is required to create a CAPA issue.';
    }

    const descriptionLines = [];
    if (payload.description) {
      descriptionLines.push(String(payload.description).trim());
    }
    if (sourceKey) {
      descriptionLines.push(`Created from ${sourceKey} via LabTrace.`);
    }
    const descriptionText =
      descriptionLines.join('\n\n') || `CAPA created in project ${PROJECT_KEY} via LabTrace.`;

    const response = await api.asApp().requestJira(route`/rest/api/3/issue`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        fields: {
          project: { key: PROJECT_KEY },
          issuetype: { name: 'CAPA' },
          summary,
          description: textToAdf(descriptionText)
        }
      })
    });

    if (!response.ok) {
      const raw = await response.text();
      return `Failed to create CAPA issue (HTTP ${response.status})${raw ? `: ${raw.slice(0, 200)}` : '.'}`;
    }

    const created = await response.json();
    const capaKey = created.key || '';

    if (sourceKey && capaKey) {
      await logEvent(sourceKey, 'CAPA created', `Created ${capaKey}: ${summary}`);
    }

    return `Created CAPA ${capaKey}: ${summary}`;
  } catch (err) {
    return toErrorText(err, 'Unexpected error creating CAPA issue.');
  }
}

/**
 * Generates a Confluence summary page in the QMS space for a Jira issue.
 * Records operational facts only and makes no compliance claims.
 */
export async function generateAuditPage(event) {
  try {
    const payload = getPayload(event);
    const issueKey = String(
      payload.deviationKey || payload.currentKey || payload.issueKey || (payload.issue && payload.issue.key) || ''
    ).trim();

    if (!issueKey) {
      return 'Issue key is required to generate an audit page.';
    }

    const [issueRes, checklistRes, evalRes] = await Promise.all([
      getIssue(issueKey),
      getChecklist(issueKey),
      evaluate(issueKey)
    ]);

    if (!issueRes.ok) {
      return issueRes.error || `Failed to load issue ${issueKey}.`;
    }

    const issue = issueRes.issue;
    const items = checklistRes.ok ? checklistRes.checklist.items : [];
    const generatedAt = new Date().toISOString();
    const title = `LabTrace Summary - ${issue.key} - ${issue.summary}`.slice(0, 255);

    const checklistHtml = items.length
      ? `<ul>${items
          .map(
            (item) =>
              `<li>${item.checked ? '[x]' : '[ ]'} ${escapeHtml(item.label)}${
                item.note ? ` - ${escapeHtml(item.note)}` : ''
              }</li>`
          )
          .join('')}</ul>`
      : '<p>No checklist items recorded.</p>';

    const storageBody = [
      `<h2>Deviation summary</h2>`,
      `<p><strong>Work item:</strong> ${escapeHtml(issue.key)}: ${escapeHtml(issue.summary)}</p>`,
      `<p><strong>Type:</strong> ${escapeHtml(issue.issueType)}</p>`,
      `<p><strong>Status:</strong> ${escapeHtml(issue.status)}</p>`,
      `<p><strong>Generated:</strong> ${escapeHtml(generatedAt)}</p>`,
      `<h3>Checklist Status</h3>`,
      `<p>${escapeHtml(evalRes.message)}</p>`,
      checklistHtml
    ].join('\n');

    let page;
    try {
      const spaceId = await getSpaceId(SPACE_KEY);
      page =
        (await findPageByTitle(spaceId, title)) ??
        (await createPage({ spaceId, title, storageBody }));
    } catch (err) {
      const reason =
        err instanceof ConfluenceError ? `${err.step} returned ${err.status}` : toErrorText(err, 'Unknown error');
      console.error('[generateAuditPage]', issueKey, err);
      return `Audit page NOT created for ${issueKey}: ${reason}`;
    }

    const url =
      page._links && page._links.base && page._links.webui
        ? `${page._links.base}${page._links.webui}`
        : page._links && page._links.webui
          ? `/wiki${page._links.webui}`
          : null;

    await logEvent(
      issueKey,
      'Audit page created',
      url ? `${url}` : `page ID ${page.id}`
    );

    return `Audit page created for ${issueKey}: ${url || `page ID ${page.id}`}`;
  } catch (err) {
    return toErrorText(err, 'Unexpected error generating audit page.');
  }
}

/**
 * Jira workflow validator gate.
 * Calls the shared evaluate(issue.key) function and returns { result: missing.length === 0, errorMessage }.
 */
export async function closureGate(event) {
  try {
    const issueKey = event && event.issue && event.issue.key ? String(event.issue.key).trim() : '';
    if (!issueKey) {
      return {
        result: false,
        errorMessage: 'Issue key is missing; cannot evaluate closure gate.'
      };
    }

    const { missing, message } = await evaluate(issueKey);
    const result = missing.length === 0;
    return {
      result,
      errorMessage: result ? '' : message || `Checklist incomplete. Missing: ${missing.join('; ')}.`
    };
  } catch (err) {
    return {
      result: false,
      errorMessage: toErrorText(err, 'Unexpected error evaluating closure gate.')
    };
  }
}
