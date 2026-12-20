/**
 * resolver.js — UI Kit 2 panel resolver for LabTrace.
 */
import Resolver from '@forge/resolver';
import { PROPERTY_KEY, getChecklistProperty, setChecklistProperty } from './lib/jira.js';
import { evaluate, getDefaultChecklist } from './lib/checklist.js';
import { generateAudit } from './lib/audit.js';

const resolver = new Resolver();

resolver.define('getState', async ({ context }) => {
  const key = context.extension.issue.key;
  return evaluate(key);
});

resolver.define('setItem', async ({ payload, context }) => {
  const key = context.extension.issue.key;
  const res = await getChecklistProperty(key);
  const current = res.ok && res.value ? res.value : getDefaultChecklist();

  const items = Array.isArray(current.items)
    ? current.items.map((item) =>
        item.id === payload.id ? { ...item, checked: Boolean(payload.done) } : item
      )
    : [];

  await setChecklistProperty(key, {
    ...current,
    [payload.id]: Boolean(payload.done),
    items,
    propertyKey: PROPERTY_KEY,
    updatedAt: new Date().toISOString()
  });

  return evaluate(key);
});

resolver.define('generateAudit', async ({ context }) => {
  const key = context.extension.issue.key;
  try {
    const res = await generateAudit(key);
    return { message: res.message || 'Audit entry recorded.' };
  } catch (err) {
    return { message: (err && err.message) || 'Failed to generate audit entry.' };
  }
});

export const handler = resolver.getDefinitions();
