import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';

export const marker = '<!-- evalve-codex-review -->';
export const allowedRepos = new Set(['evalve-app/evalve-ui', 'evalve-app/evalve-backend', 'evalve-app/evalve-deploy']);

export function storyIds(pr) {
  const text = `${pr.title}\n${pr.body ?? ''}\n${pr.head.ref}`;
  return [...new Set([
    ...[...text.matchAll(/\bsc[- /](\d+)\b/gi)].map(m => Number(m[1])),
    ...[...text.matchAll(/https:\/\/app\.shortcut\.com\/team-4-1\/story\/(\d+)\b/gi)].map(m => Number(m[1])),
  ])].filter(id => Number.isSafeInteger(id) && id > 0);
}

export function addedLines(patch = '') {
  const lines = new Set();
  let current;
  for (const line of patch.split('\n')) {
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
    if (hunk) current = Number(hunk[1]);
    else if (current !== undefined && line.startsWith('+')) lines.add(current++);
    else if (current !== undefined && (line.startsWith(' ') || line.startsWith('-'))) {
      if (line[0] !== '-') current++;
    }
  }
  return lines;
}

export function validateReview(review, files) {
  if (!review || typeof review.summary !== 'string' || review.summary.length > 3000 || !Array.isArray(review.findings) || review.findings.length > 5) throw new Error('Invalid review output.');
  return review.findings.map(f => {
    const file = files.find(file => file.filename === f.path);
    if (!file || !Number.isInteger(f.line) || !addedLines(file.patch).has(f.line)) throw new Error('Finding is not on an added line in the reviewed diff.');
    if (!['P1', 'P2'].includes(f.priority) || typeof f.title !== 'string' || !f.title || f.title.length > 160 || typeof f.body !== 'string' || !f.body || f.body.length > 2500) throw new Error('Invalid finding.');
    return { path: f.path, line: f.line, side: 'RIGHT', body: `[${f.priority}] ${f.title}\n\n${f.body}`.replace(/@/g, '@\u200b') };
  });
}

async function request(url, token, method = 'GET', data) {
  const isGithub = url.startsWith('https://api.github.com/');
  const response = await fetch(url, {
    method, redirect: 'error', signal: AbortSignal.timeout(30_000),
    headers: isGithub
      ? { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json' }
      : { 'Shortcut-Token': token, 'Content-Type': 'application/json' },
    ...(data === undefined ? {} : { body: JSON.stringify(data) }),
  });
  if (!response.ok) throw new Error(`${isGithub ? 'GitHub' : 'Shortcut'} API returned HTTP ${response.status}.`);
  return response.status === 204 ? null : response.json();
}

function gh(repo, suffix, method, data) {
  return request(`https://api.github.com/repos/${repo}/${suffix}`, process.env.GH_TOKEN, method, data);
}

async function pages(repo, suffix) {
  const results = [];
  for (let page = 1; page <= 30; page++) {
    const batch = await gh(repo, `${suffix}${suffix.includes('?') ? '&' : '?'}per_page=100&page=${page}`);
    results.push(...batch);
    if (batch.length < 100) return results;
  }
  throw new Error('Pagination limit exceeded; review was not published.');
}

function safeText(value, max) {
  // Hide comments/control characters often used to conceal instructions; data remains untrusted.
  return String(value ?? '').replace(/<!--[\s\S]*?-->/g, '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').slice(0, max);
}

async function content(repo, path, ref) {
  const result = await gh(repo, `contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${ref}`);
  if (result.type !== 'file' || result.encoding !== 'base64') return null;
  const buffer = Buffer.from(result.content, 'base64');
  if (buffer.includes(0) || buffer.length > 150_000) return null;
  return buffer.toString('utf8');
}

export async function prepare(repo, number, directory = 'review-input') {
  if (!allowedRepos.has(repo) || !Number.isSafeInteger(number) || number < 1) throw new Error('Invalid PR target.');
  const pr = await gh(repo, `pulls/${number}`);
  if (pr.state !== 'open' || pr.draft || pr.head.repo?.full_name !== repo || pr.base.ref !== 'main') throw new Error('Only ready, same-repository PRs into main are eligible.');
  for (const actor of new Set([process.env.GITHUB_ACTOR, process.env.GITHUB_TRIGGERING_ACTOR])) {
    if (!actor) throw new Error('Missing triggering identity.');
    const permission = await gh(repo, `collaborators/${encodeURIComponent(actor)}/permission`);
    if (!['admin', 'maintain', 'write'].includes(permission.permission)) throw new Error('PR review requires a repository writer.');
  }
  const files = await pages(repo, `pulls/${number}/files`);
  if (files.length !== pr.changed_files || files.length > 100) throw new Error('PR is too large for automatic review (100 files maximum), or changed while loading.');
  const coverage = [];
  const changes = [];
  let total = 0;
  for (const file of files) {
    const entry = { path: file.filename, status: file.status, previous_path: file.previous_filename ?? null, patch: file.patch ?? null };
    if (!file.patch) coverage.push(`${file.filename}: no text patch (binary or GitHub patch limit).`);
    // Fixed API host and numeric/git refs prevent untrusted PR text from choosing a credential destination.
    if (file.status !== 'removed') {
      entry.head_content = await content(repo, file.filename, pr.head.sha);
      if (entry.head_content === null) coverage.push(`${file.filename}: full content omitted (binary or >150 KB).`);
    }
    total += Buffer.byteLength(JSON.stringify(entry));
    if (total > 800_000) throw new Error('PR exceeds the automatic review context limit (800 KB).');
    changes.push(entry);
  }
  const ids = storyIds(pr);
  if (ids.length > 5) throw new Error('More than five linked stories; narrow the PR scope.');
  if (ids.length && !process.env.SHORTCUT_API_TOKEN) throw new Error('Linked stories require the SHORTCUT_API_TOKEN Actions secret.');
  const stories = [];
  for (const id of ids) {
    const story = await request(`https://api.app.shortcut.com/api/v3/stories/${id}`, process.env.SHORTCUT_API_TOKEN);
    if (!story.app_url?.startsWith('https://app.shortcut.com/team-4-1/story/')) throw new Error('Shortcut token belongs to a different workspace.');
    stories.push({ id, url: story.app_url, name: safeText(story.name, 300), description: safeText(story.description, 30_000), tasks: (story.tasks ?? []).map(t => ({ description: safeText(t.description, 2000), complete: t.complete })) });
    if ((story.description ?? '').length > 30_000) coverage.push(`Shortcut sc-${id}: description truncated at 30,000 characters.`);
  }
  if (!stories.length) coverage.push('No linked Shortcut story; acceptance criteria were not checked.');
  const documents = [];
  const docs = await gh(repo, `git/trees/${pr.base.sha}?recursive=1`);
  if (docs.truncated) throw new Error('Repository document tree was truncated.');
  const docPaths = docs.tree.filter(f => f.type === 'blob' && /^(CODING_STANDARDS\.md|GLOSSARY\.md|docs\/adr\/[^/]+\.md)$/.test(f.path)).map(f => f.path);
  for (const path of docPaths) documents.push({ repo, path, content: await content(repo, path, pr.base.sha) });
  if (repo !== 'evalve-app/evalve-deploy') {
    const domain = await gh('evalve-app/evalve-deploy', 'commits/main');
    const tree = await gh('evalve-app/evalve-deploy', `git/trees/${domain.sha}?recursive=1`);
    if (tree.truncated) throw new Error('Canonical domain document tree was truncated.');
    for (const file of tree.tree.filter(f => f.type === 'blob' && /^(GLOSSARY\.md|docs\/adr\/[^/]+\.md)$/.test(f.path))) {
      documents.push({ repo: 'evalve-app/evalve-deploy', path: file.path, ref: domain.sha, content: await content('evalve-app/evalve-deploy', file.path, domain.sha) });
    }
  }
  const input = { repository: repo, number, head_sha: pr.head.sha, base_sha: pr.base.sha, title: safeText(pr.title, 500), body: safeText(pr.body, 20_000), coverage, stories, documents, changes };
  if (Buffer.byteLength(JSON.stringify(input)) > 1_200_000) throw new Error('Combined review context exceeds 1.2 MB.');
  const latest = await gh(repo, `pulls/${number}`);
  if (latest.head.sha !== pr.head.sha || latest.base.sha !== pr.base.sha) throw new Error('PR changed during context collection; rerun the workflow.');
  await mkdir(directory, { recursive: true });
  const context = JSON.stringify(input);
  const reviewKey = createHash('sha256').update(context).digest('hex');
  await writeFile(`${directory}/context.json`, context);
  await writeFile(`${directory}/metadata.json`, JSON.stringify({ repository: repo, number, head_sha: pr.head.sha, base_sha: pr.base.sha, review_key: reviewKey, story_ids: ids, coverage }));
  if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `head_sha=${pr.head.sha}\nbase_sha=${pr.base.sha}\n`);
}

export async function publish(repo, number, directory = 'review-input') {
  if (!allowedRepos.has(repo) || !Number.isSafeInteger(number) || number < 1) throw new Error('Invalid PR target.');
  const meta = JSON.parse(await readFile(`${directory}/metadata.json`, 'utf8'));
  if (meta.repository !== repo || meta.number !== number || !/^[a-f0-9]{40}$/.test(meta.head_sha) || !/^[a-f0-9]{40}$/.test(meta.base_sha) || !/^[a-f0-9]{64}$/.test(meta.review_key)) throw new Error('Mismatched review metadata.');
  const raw = process.env.REVIEW_JSON ?? '';
  if (Buffer.byteLength(raw) > 25_000) throw new Error('Oversized review output.');
  const review = JSON.parse(raw);
  let pr = await gh(repo, `pulls/${number}`);
  if (pr.state !== 'open' || pr.draft || pr.head.sha !== meta.head_sha || pr.base.sha !== meta.base_sha) {
    console.log('PR changed or closed; stale feedback was not published.');
    return;
  }
  const files = await pages(repo, `pulls/${number}/files`);
  const comments = validateReview(review, files);
  // Validate once more after pagination, before the first write.
  pr = await gh(repo, `pulls/${number}`);
  if (pr.head.sha !== meta.head_sha || pr.base.sha !== meta.base_sha || pr.state !== 'open' || pr.draft) return;
  const reviews = await pages(repo, `pulls/${number}/reviews`);
  const reviewMarker = `${marker}\n<!-- context:${meta.review_key} -->`;
  const alreadyReviewed = reviews.some(r => r.user?.login === 'github-actions[bot]' && r.body?.includes(reviewMarker));
  if (!alreadyReviewed) {
    await gh(repo, `pulls/${number}/reviews`, 'POST', { commit_id: meta.head_sha, event: 'COMMENT', body: `${reviewMarker}\n${comments.length ? `${comments.length} actionable finding(s).` : 'No actionable findings identified in the supplied context.'}`, comments });
  }
  const clean = text => safeText(text, 6000).replace(/@/g, '@\u200b');
  const limits = meta.coverage.length ? `\n\nCoverage limits:\n${meta.coverage.map(c => `- ${clean(c)}`).join('\n')}` : '';
  const body = `${marker}\n### Codex review\nReviewed commit \`${meta.head_sha}\` against \`${meta.base_sha}\`.\n\n${clean(review.summary)}\n\n${comments.length ? `${comments.length} finding(s); see the inline review.` : 'No actionable findings identified in the supplied context.'}\n\nShortcut: ${meta.story_ids.length ? meta.story_ids.map(id => `[sc-${id}](https://app.shortcut.com/team-4-1/story/${id})`).join(', ') : 'no linked stories'}.${limits}\n\nChanged files, their patches, linked story descriptions/tasks, coding standards, glossaries and ADRs were supplied. Unchanged implementation files and story comments were not supplied. No PR code or tests were executed. This review is advisory.`;
  const existing = (await pages(repo, `issues/${number}/comments`)).find(c => c.user?.login === 'github-actions[bot]' && c.body?.includes(marker));
  if (existing) await gh(repo, `issues/comments/${existing.id}`, 'PATCH', { body });
  else await gh(repo, `issues/${number}/comments`, 'POST', { body });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, repo, number] = process.argv.slice(2);
  if (!['prepare', 'publish'].includes(command)) throw new Error('Expected prepare or publish.');
  await (command === 'prepare' ? prepare : publish)(repo, Number(number));
}
