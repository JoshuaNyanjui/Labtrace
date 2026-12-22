import fs from 'node:fs/promises';

const { SITE, EMAIL, TOKEN, SKIP_SOPS } = process.env;

if (!SITE || !EMAIL || !TOKEN) {
  console.error('Missing required environment variables: SITE, EMAIL, and TOKEN.');
  process.exit(1);
}

const cleanSite = SITE.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
const auth = 'Basic ' + Buffer.from(`${EMAIL}:${TOKEN}`).toString('base64');

const call = async (path, method = 'GET', body) => {
  const res = await fetch(`https://${cleanSite}${path}`, {
    method,
    headers: { Authorization: auth, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${await res.text()}`);
  const text = await res.text();
  return text ? JSON.parse(text) : null;
};

const adf = (text) => ({
  type: 'doc',
  version: 1,
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});

const read = async (file) => JSON.parse(await fs.readFile(file, 'utf8'));

// 1. SOP pages in the QMS space (set SKIP_SOPS=1 to skip when re-seeding Jira only)
if (SKIP_SOPS !== '1') {
  const space = await call('/wiki/api/v2/spaces?keys=QMS');
  const spaceId = space.results[0].id;
  for (const sop of await read('seed/sops.json')) {
    await call('/wiki/api/v2/pages', 'POST', {
      spaceId,
      status: 'current',
      title: sop.title,
      body: { representation: 'storage', value: sop.html },
    });
    console.log('SOP created:', sop.title);
  }
}

// 2. Past deviations, their CAPAs, and the walk to Closed
const createIssue = async (issueType, summary, description) =>
  (await call('/rest/api/3/issue', 'POST', {
    fields: { project: { key: 'QMS' }, issuetype: { name: issueType }, summary, description: adf(description) },
  })).key;

const closeIssue = async (key) => {
  for (const target of ['Investigation', 'Pending QA Review', 'Closed']) {
    const { transitions } = await call(`/rest/api/3/issue/${key}/transitions`);
    const t = transitions.find((x) => x.to.name === target);
    if (t) await call(`/rest/api/3/issue/${key}/transitions`, 'POST', { transition: { id: t.id } });
  }
};

for (const dev of await read('seed/deviations.json')) {
  const key = await createIssue('Deviation', dev.summary, dev.description);
  for (const capa of dev.capas || []) {
    const capaKey = await createIssue('CAPA', capa.summary, capa.description);
    await call('/rest/api/3/issueLink', 'POST', {
      type: { name: 'Relates' },
      inwardIssue: { key },
      outwardIssue: { key: capaKey },
    });
  }
  await closeIssue(key);
  console.log('Deviation created and closed:', key);
}
