/**
 * confluence.js — Confluence REST API helpers for LabTrace.
 *
 * Uses @forge/api exclusively. Searches the QMS Confluence space and
 * returns at most the top 3 results with short plain-text excerpts.
 * Every exported action catches errors and returns plain-text messages.
 */
import api, { route } from '@forge/api';

export const SPACE_KEY = 'QMS';
export const MAX_SEARCH_RESULTS = 3;
export const EXCERPT_MAX_LENGTH = 160;

export class ConfluenceError extends Error {
  constructor(step, status, body) {
    super(`Confluence ${step} failed (${status}): ${body}`);
    this.step = step;
    this.status = status;
  }
}

async function callV2(step, path, options = {}) {
  const res = await api.asApp().requestConfluence(path, {
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    ...options
  });
  if (!res.ok) {
    const text = await res.text();
    console.error(`[confluence:${step}]`, res.status, text);
    throw new ConfluenceError(step, res.status, text.slice(0, 300));
  }
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

/**
 * Looks up the numeric Confluence spaceId for a space key (e.g. "QMS").
 */
export async function getSpaceId(spaceKey = SPACE_KEY) {
  const data = await callV2('space-lookup', route`/wiki/api/v2/spaces?keys=${spaceKey}&limit=1`);
  const space = data && Array.isArray(data.results) ? data.results[0] : null;
  if (!space) {
    throw new ConfluenceError('space-lookup', 404, `No space with key ${spaceKey}`);
  }
  return space.id;
}

/**
 * Finds an existing Confluence page in spaceId by exact title.
 */
export async function findPageByTitle(spaceId, title) {
  const data = await callV2(
    'page-lookup',
    route`/wiki/api/v2/pages?space-id=${spaceId}&title=${title}&limit=1`
  );
  return (data && Array.isArray(data.results) && data.results[0]) || null;
}

/**
 * Creates a Confluence page using /wiki/api/v2/pages.
 */
export async function createPage({ spaceId, title, storageBody, parentId }) {
  const payload = {
    spaceId,
    status: 'current',
    title,
    body: {
      representation: 'storage',
      value: storageBody
    },
    ...(parentId ? { parentId } : {})
  };
  return callV2('create-page', route`/wiki/api/v2/pages`, {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

/**
 * Selects the Forge API client context.
 * Prefer asUser() from UI resolvers; pass { asApp: true } for app contexts.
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
 * Strips HTML tags and normalizes whitespace into a short plain-text excerpt.
 */
function htmlToExcerpt(html, maxLength = EXCERPT_MAX_LENGTH) {
  const plain = String(html || '')
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();

  if (plain.length <= maxLength) return plain;
  return `${plain.slice(0, Math.max(0, maxLength - 3)).trimEnd()}...`;
}

/**
 * Escapes double quotes and backslashes for safe inclusion in a CQL string literal.
 */
function escapeCql(value) {
  return String(value || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

/**
 * Searches Confluence pages in the QMS space.
 * Always returns at most 3 results with short plain-text excerpts.
 */
export async function searchPages(query, options = {}) {
  try {
    const cleanQuery = String(query || '').trim();
    if (!cleanQuery) {
      return { ok: true, results: [] };
    }

    const cql = `space = "${SPACE_KEY}" AND type = page AND text ~ "${escapeCql(cleanQuery)}"`;
    const client = getClient(options);
    const response = await client.requestConfluence(
      route`/wiki/rest/api/content/search?cql=${cql}&limit=${MAX_SEARCH_RESULTS}&expand=body.view,version,space`,
      { headers: { Accept: 'application/json' } }
    );

    if (!response.ok) {
      return {
        ok: false,
        error: `Failed to search Confluence space ${SPACE_KEY} (HTTP ${response.status}).`,
        results: []
      };
    }

    const data = await response.json();
    const items = Array.isArray(data.results) ? data.results : [];
    const results = items.slice(0, MAX_SEARCH_RESULTS).map((page) => ({
      id: page.id || '',
      title: page.title || 'Untitled page',
      url: page._links && page._links.webui ? `/wiki${page._links.webui}` : '',
      excerpt: htmlToExcerpt(page.body && page.body.view ? page.body.view.value : '')
    }));

    return { ok: true, results };
  } catch (err) {
    return {
      ok: false,
      error: toPlainTextError(err, `Unexpected error searching Confluence space ${SPACE_KEY}.`),
      results: []
    };
  }
}

/**
 * Fetches a single Confluence page by ID and returns its title and short excerpt.
 */
export async function getPageExcerpt(pageId, options = {}) {
  try {
    if (!pageId) {
      return { ok: false, error: 'Page ID is required.' };
    }

    const client = getClient(options);
    const response = await client.requestConfluence(
      route`/wiki/rest/api/content/${pageId}?expand=body.view,version,space`,
      { headers: { Accept: 'application/json' } }
    );

    if (!response.ok) {
      return {
        ok: false,
        error: `Failed to load Confluence page ${pageId} (HTTP ${response.status}).`
      };
    }

    const page = await response.json();
    return {
      ok: true,
      page: {
        id: page.id || pageId,
        title: page.title || 'Untitled page',
        url: page._links && page._links.webui ? `/wiki${page._links.webui}` : '',
        excerpt: htmlToExcerpt(page.body && page.body.view ? page.body.view.value : '')
      }
    };
  } catch (err) {
    return {
      ok: false,
      error: toPlainTextError(err, `Unexpected error loading Confluence page ${pageId}.`)
    };
  }
}
