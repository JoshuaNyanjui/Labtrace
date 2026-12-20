/**
 * jira.js — Jira REST API v3 helpers for LabTrace.
 *
 * Uses @forge/api exclusively. All rich-text fields and comments are sent
 * as Atlassian Document Format (ADF). Every exported action catches errors
 * and returns plain-text messages instead of throwing.
 */
import api, { route } from '@forge/api';

export const PROPERTY_KEY = 'labtrace.checklist';
export const PROJECT_KEY = 'QMS';
export const MAX_SEARCH_RESULTS = 3;
export const EXCERPT_MAX_LENGTH = 160;

/**
 * Selects the Forge API client context.
 * Use asUser() from UI resolvers so Jira enforces the caller's permissions.
 * Pass { asApp: true } from workflow validators or background contexts.
 */
function getClient() {
  return api.asApp();
}

/**
 * Safely extracts a plain-text error message from any thrown value.
 */
function toPlainTextError(err, fallback) {
  if (!err) return fallback;
  if (typeof err === 'string') return err;
  return err.message || fallback;
}

/**
 * Reads a Jira HTTP error response and converts it into a short plain-text string.
 */
async function readErrorText(response, fallback) {
  try {
    const raw = await response.text();
    if (!raw) return `${fallback} (HTTP ${response.status})`;
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed.errorMessages) && parsed.errorMessages.length > 0) {
        return parsed.errorMessages.join('; ');
      }
      if (parsed.errors && typeof parsed.errors === 'object') {
        const values = Object.values(parsed.errors).filter(Boolean);
        if (values.length > 0) return values.join('; ');
      }
    } catch {
      // Response body was not JSON; fall through to raw text.
    }
    return raw.slice(0, 300);
  } catch {
    return `${fallback} (HTTP ${response.status})`;
  }
}

/**
 * Truncates text to a short excerpt with an ellipsis when needed.
 */
export function truncateExcerpt(text, maxLength = EXCERPT_MAX_LENGTH) {
  const normalized = String(text || '').replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxLength) return normalized;
  return `${normalized.slice(0, Math.max(0, maxLength - 3)).trimEnd()}...`;
}

/**
 * Converts a plain-text string into a minimal valid Jira REST v3 ADF document.
 * Each newline becomes a separate paragraph node.
 */
export function textToAdf(text) {
  const lines = String(text || '').split(/\r?\n/);
  const content = lines.map((line) => ({
    type: 'paragraph',
    content: line.length > 0 ? [{ type: 'text', text: line }] : []
  }));

  return {
    type: 'doc',
    version: 1,
    content
  };
}

/**
 * Recursively extracts plain text from an ADF node tree.
 */
export function adfToText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (node.type === 'text' && typeof node.text === 'string') {
    return node.text;
  }
  if (!Array.isArray(node.content)) return '';

  const separator = node.type === 'doc' ? '\n' : '';
  return node.content.map((child) => adfToText(child)).join(separator).trim();
}

/**
 * Fetches basic issue metadata for a Jira issue.
 */
export async function getIssue(issueKey, options = {}) {
  try {
    if (!issueKey) {
      return { ok: false, error: 'Issue key is required.' };
    }
    const client = getClient(options);
    const response = await client.requestJira(
      route`/rest/api/3/issue/${issueKey}?fields=summary,description,issuetype,status,project,issuelinks`,
      { headers: { Accept: 'application/json' } }
    );

    if (!response.ok) {
      return {
        ok: false,
        error: await readErrorText(response, `Failed to load issue ${issueKey}`)
      };
    }

    const data = await response.json();
    const fields = data.fields || {};
    return {
      ok: true,
      issue: {
        key: data.key,
        summary: fields.summary || '',
        descriptionExcerpt: truncateExcerpt(adfToText(fields.description)),
        issueType: fields.issuetype ? fields.issuetype.name : '',
        status: fields.status ? fields.status.name : '',
        projectKey: fields.project ? fields.project.key : '',
        issueLinks: Array.isArray(fields.issuelinks) ? fields.issuelinks : []
      }
    };
  } catch (err) {
    return {
      ok: false,
      error: toPlainTextError(err, `Unexpected error loading issue ${issueKey}.`)
    };
  }
}

/**
 * Reads the labtrace.checklist property from a Jira issue.
 * Returns { ok: true, value: null } if the property has not been set yet (HTTP 404).
 */
export async function getChecklistProperty(issueKey, options = {}) {
  try {
    if (!issueKey) {
      return { ok: false, error: 'Issue key is required.' };
    }
    const client = getClient(options);
    const response = await client.requestJira(
      route`/rest/api/3/issue/${issueKey}/properties/${PROPERTY_KEY}`,
      { headers: { Accept: 'application/json' } }
    );

    if (response.status === 404) {
      return { ok: true, value: null };
    }

    if (!response.ok) {
      return {
        ok: false,
        error: await readErrorText(response, `Failed to read property ${PROPERTY_KEY}`)
      };
    }

    const data = await response.json();
    return { ok: true, value: data.value ?? null };
  } catch (err) {
    return {
      ok: false,
      error: toPlainTextError(err, `Unexpected error reading property ${PROPERTY_KEY}.`)
    };
  }
}

/**
 * Writes the labtrace.checklist property value to a Jira issue.
 */
export async function setChecklistProperty(issueKey, value, options = {}) {
  try {
    if (!issueKey) {
      return { ok: false, error: 'Issue key is required.' };
    }
    const client = getClient(options);
    const response = await client.requestJira(
      route`/rest/api/3/issue/${issueKey}/properties/${PROPERTY_KEY}`,
      {
        method: 'PUT',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(value)
      }
    );

    if (!response.ok) {
      return {
        ok: false,
        error: await readErrorText(response, `Failed to save property ${PROPERTY_KEY}`)
      };
    }

    return { ok: true, value };
  } catch (err) {
    return {
      ok: false,
      error: toPlainTextError(err, `Unexpected error saving property ${PROPERTY_KEY}.`)
    };
  }
}

/**
 * Adds a plain-text comment to a Jira issue using ADF (Jira REST API v3).
 */
export async function addComment(issueKey, text, options = {}) {
  try {
    if (!issueKey) {
      return { ok: false, error: 'Issue key is required.' };
    }
    const cleanText = String(text || '').trim();
    if (!cleanText) {
      return { ok: false, error: 'Comment text cannot be empty.' };
    }

    const client = getClient(options);
    const response = await client.requestJira(
      route`/rest/api/3/issue/${issueKey}/comment`,
      {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          body: textToAdf(cleanText)
        })
      }
    );

    if (!response.ok) {
      return {
        ok: false,
        error: await readErrorText(response, `Failed to add comment to ${issueKey}`)
      };
    }

    const data = await response.json();
    return { ok: true, commentId: data.id || null };
  } catch (err) {
    return {
      ok: false,
      error: toPlainTextError(err, `Unexpected error adding comment to ${issueKey}.`)
    };
  }
}

/**
 * Searches Jira issues with JQL and returns at most the top 3 results
 * with short plain-text excerpts.
 */
export async function searchIssues(jql, options = {}) {
  try {
    const query = String(jql || '').trim();
    if (!query) {
      return { ok: true, results: [] };
    }

    const client = getClient(options);
    const response = await client.requestJira(route`/rest/api/3/search/jql`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        jql: query,
        maxResults: MAX_SEARCH_RESULTS,
        fields: ['summary', 'description', 'status', 'issuetype']
      })
    });

    if (!response.ok) {
      return {
        ok: false,
        error: await readErrorText(response, 'Failed to search Jira issues'),
        results: []
      };
    }

    const data = await response.json();
    const issues = Array.isArray(data.issues) ? data.issues : [];
    const results = issues.slice(0, MAX_SEARCH_RESULTS).map((item) => {
      const fields = item.fields || {};
      return {
        key: item.key,
        summary: fields.summary || '',
        status: fields.status ? fields.status.name : '',
        issueType: fields.issuetype ? fields.issuetype.name : '',
        excerpt: truncateExcerpt(adfToText(fields.description))
      };
    });

    return { ok: true, results };
  } catch (err) {
    return {
      ok: false,
      error: toPlainTextError(err, 'Unexpected error searching Jira issues.'),
      results: []
    };
  }
}
