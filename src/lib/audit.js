/**
 * audit.js — Plain-text activity logging for LabTrace.
 *
 * Writes concise, timestamped entries as Jira issue comments (encoded in ADF
 * via jira.addComment). Every action catches errors and returns plain text.
 * Log messages describe recorded actions only and make no compliance claims.
 */
import { addComment } from './jira.js';

/**
 * Formats a concise single-line audit entry with an ISO timestamp.
 */
export function formatAuditEntry(action, details) {
  const timestamp = new Date().toISOString();
  const cleanAction = String(action || 'event').trim();
  const cleanDetails = String(details || '').replace(/\s+/g, ' ').trim();
  return cleanDetails
    ? `[LabTrace] ${timestamp} | ${cleanAction}: ${cleanDetails}`
    : `[LabTrace] ${timestamp} | ${cleanAction}`;
}

/**
 * Records a plain-text activity entry as an ADF comment on the Jira issue.
 */
export async function logEvent(issueKey, action, details, options = {}) {
  try {
    const entry = formatAuditEntry(action, details);
    const res = await addComment(issueKey, entry, options);
    if (!res.ok) {
      return {
        ok: false,
        message: res.error || 'Failed to record activity comment.'
      };
    }

    return {
      ok: true,
      commentId: res.commentId,
      message: 'Activity entry recorded.'
    };
  } catch (err) {
    return {
      ok: false,
      message: (err && err.message) || 'Unexpected error recording activity entry.'
    };
  }
}

/**
 * Logs a checklist item toggle on the issue.
 */
export async function logChecklistChange(issueKey, itemLabel, checked, options = {}) {
  const state = checked ? 'checked' : 'unchecked';
  const label = String(itemLabel || 'checklist item').trim();
  return logEvent(issueKey, 'Checklist updated', `${label} marked ${state}.`, options);
}

/**
 * Logs the outcome of a shared evaluate(issueKey) check.
 */
export async function logEvaluation(issueKey, evaluation, options = {}) {
  const detail =
    evaluation && typeof evaluation.message === 'string'
      ? evaluation.message
      : 'Checklist evaluation executed.';
  return logEvent(issueKey, 'Checklist evaluated', detail, options);
}

/**
 * Records an audit summary entry on the issue and returns { ok, message }.
 */
export async function generateAudit(issueKey, options = {}) {
  return logEvent(issueKey, 'Audit requested', `Audit summary recorded for ${issueKey}.`, options);
}
