/**
 * checklist.js — Checklist state and shared evaluation logic for LabTrace.
 *
 * Persists checklist state in the Jira issue property `labtrace.checklist`.
 * The evaluate(issueKey) function is shared by both the issue panel and the
 * workflow gate so both surfaces report identical readiness results.
 */
import {
  PROPERTY_KEY,
  getIssue,
  getChecklistProperty,
  setChecklistProperty
} from './jira.js';

export { PROPERTY_KEY };

/**
 * Default checklist items for QMS Deviation and CAPA records.
 * These are operational review items and do not imply regulatory compliance.
 */
export const DEFAULT_ITEMS = [
  {
    id: 'description_recorded',
    label: 'Event description and initial impact recorded',
    required: true,
    checked: false,
    note: ''
  },
  {
    id: 'root_cause_documented',
    label: 'Investigation summary or root cause documented',
    required: true,
    checked: false,
    note: ''
  },
  {
    id: 'reference_checked',
    label: 'Relevant QMS Confluence procedure reviewed',
    required: true,
    checked: false,
    note: ''
  },
  {
    id: 'follow_up_action',
    label: 'Follow-up CAPA or corrective action noted',
    required: true,
    checked: false,
    note: ''
  }
];

/**
 * Builds a fresh default checklist object.
 */
export function getDefaultChecklist() {
  return {
    items: DEFAULT_ITEMS.map((item) => ({ ...item })),
    updatedAt: null
  };
}

/**
 * Normalizes a raw checklist payload read from the issue property.
 * Ensures all expected default items are present with safe field types.
 */
function normalizeChecklist(raw) {
  if (!raw || !Array.isArray(raw.items)) {
    return getDefaultChecklist();
  }

  const byId = new Map();
  for (const item of raw.items) {
    if (item && typeof item.id === 'string') {
      byId.set(item.id, item);
    }
  }

  const items = DEFAULT_ITEMS.map((defaultItem) => {
    const saved = byId.get(defaultItem.id);
    if (!saved) return { ...defaultItem };
    return {
      id: defaultItem.id,
      label: typeof saved.label === 'string' && saved.label.trim() ? saved.label : defaultItem.label,
      required: typeof saved.required === 'boolean' ? saved.required : defaultItem.required,
      checked: Boolean(saved.checked),
      note: typeof saved.note === 'string' ? saved.note : ''
    };
  });

  return {
    items,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : null
  };
}

/**
 * Loads the checklist for an issue from `labtrace.checklist`.
 * Falls back to default unchecked items if the property does not yet exist.
 */
export async function getChecklist(issueKey, options = {}) {
  try {
    const res = await getChecklistProperty(issueKey, options);
    if (!res.ok) {
      return { ok: false, error: res.error || 'Unable to load checklist.' };
    }
    return {
      ok: true,
      propertyKey: PROPERTY_KEY,
      checklist: normalizeChecklist(res.value)
    };
  } catch (err) {
    return {
      ok: false,
      error: (err && err.message) || 'Unexpected error loading checklist.'
    };
  }
}

/**
 * Saves a full checklist array to the `labtrace.checklist` issue property.
 */
export async function saveChecklist(issueKey, items, options = {}) {
  try {
    if (!Array.isArray(items)) {
      return { ok: false, error: 'Checklist items must be an array.' };
    }

    const payload = {
      items: normalizeChecklist({ items }).items,
      updatedAt: new Date().toISOString()
    };

    const res = await setChecklistProperty(issueKey, payload, options);
    if (!res.ok) {
      return { ok: false, error: res.error || 'Unable to save checklist.' };
    }

    return {
      ok: true,
      propertyKey: PROPERTY_KEY,
      checklist: payload
    };
  } catch (err) {
    return {
      ok: false,
      error: (err && err.message) || 'Unexpected error saving checklist.'
    };
  }
}

/**
 * Updates a single checklist item's checked flag and optional note.
 */
export async function updateChecklistItem(issueKey, itemId, checked, note, options = {}) {
  try {
    const current = await getChecklist(issueKey, options);
    if (!current.ok) {
      return current;
    }

    let found = false;
    const nextItems = current.checklist.items.map((item) => {
      if (item.id !== itemId) return item;
      found = true;
      return {
        ...item,
        checked: Boolean(checked),
        note: typeof note === 'string' ? note.slice(0, 500) : item.note
      };
    });

    if (!found) {
      return { ok: false, error: `Checklist item "${itemId}" was not found.` };
    }

    return await saveChecklist(issueKey, nextItems, options);
  } catch (err) {
    return {
      ok: false,
      error: (err && err.message) || 'Unexpected error updating checklist item.'
    };
  }
}

/**
 * Evaluates whether an issue's checklist is complete for transition review.
 * Shared by both the issue panel UI and the Jira workflow gate validator.
 *
 * Returns plain-text messages only and never claims regulatory compliance.
 */
export async function evaluate(issueKey, options = {}) {
  try {
    if (!issueKey) {
      return {
        ok: false,
        ready: false,
        items: [],
        missing: [],
        message: 'Issue key is required to evaluate checklist readiness.'
      };
    }

    const [issueRes, checklistRes] = await Promise.all([
      getIssue(issueKey, options),
      getChecklist(issueKey, options)
    ]);

    if (!checklistRes.ok) {
      return {
        ok: false,
        ready: false,
        items: [],
        missing: [],
        message: checklistRes.error || 'Unable to read checklist property.'
      };
    }

    const items = checklistRes.checklist.items.map((item) => ({
      ...item,
      done: Boolean(item.checked),
      manual: item.manual !== undefined ? Boolean(item.manual) : true
    }));
    const requiredItems = items.filter((item) => item.required);
    const missing = requiredItems
      .filter((item) => !item.checked)
      .map((item) => item.label);
    const checkedCount = requiredItems.length - missing.length;
    const totalCount = requiredItems.length;
    const ready = missing.length === 0;
    const status = issueRes.ok ? issueRes.issue.status : '';

    const message = ready
      ? `Checklist complete (${checkedCount}/${totalCount} items checked). Ready for next workflow step.`
      : `Checklist incomplete (${checkedCount}/${totalCount} items checked). Missing: ${missing.join('; ')}.`;

    return {
      ok: true,
      ready,
      issueKey,
      status,
      items,
      missing,
      message
    };
  } catch (err) {
    return {
      ok: false,
      ready: false,
      items: [],
      missing: [],
      message: (err && err.message) || 'Unexpected error evaluating checklist.'
    };
  }
}
