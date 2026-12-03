import assert from 'node:assert/strict';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { addedLines, prepare, publish, storyIds, validateReview, marker } from './review.mjs';
import { runReview } from './run-review.mjs';

const repo = 'evalve-app/evalve-deploy';
const head = 'a'.repeat(40);
const base = 'b'.repeat(40);
const files = [{ filename: 'src/app.js', status: 'modified', patch: '@@ -4,3 +4,4 @@\n context\n-old\n+new\n+extra\n context' }];
const finding = { priority: 'P2', title: 'Handle the missing value', body: 'An empty input throws before validation.', path: 'src/app.js', line: 5 };
const pr = { state: 'open', draft: false, title: '[sc-42] Fix input', body: 'https://app.shortcut.com/team-4-1/story/42', changed_files: 1, head: { sha: head, ref: 'alyssa/sc-42/fix', repo: { full_name: repo } }, base: { sha: base, ref: 'main' } };

test('story references match current Evalve title, URL and branch conventions', () => {
  assert.deepEqual(storyIds(pr), [42]);
  assert.deepEqual(storyIds({ title: 'Feature/sc 624/fix', body: 'https://app.shortcut.com/team-4-1/story/625', head: { ref: 'user/sc-626/fix' } }), [624, 626, 625]);
});

test('the real SDK buffers private CLI output and excludes service credentials from its environment', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'evalve-sdk-test-'));
  const savedEnv = { ...process.env };
  const savedLog = console.log;
  const logs = [];
  const cli = join(directory, 'fake-codex');
  try {
    await writeFile(join(directory, 'context.json'), JSON.stringify({ stories: [{ description: 'PRIVATE STORY' }], changes: [] }));
    await writeFile(cli, `#!/usr/bin/env node
let input = '';
process.stdin.on('data', chunk => input += chunk);
process.stdin.on('end', () => {
  if (process.env.GH_TOKEN || process.env.SHORTCUT_API_TOKEN || process.env.OPENAI_API_KEY || process.env.CODEX_API_KEY) process.exit(2);
  if (!process.env.CODEX_HOME || !input.includes('PRIVATE STORY')) process.exit(3);
  if (!process.argv.includes('features.shell_tool=false') || !process.argv.includes('features.unified_exec=false')) process.exit(4);
  process.stderr.write('PRIVATE STDERR: do not log');
  for (const event of [
    { type: 'thread.started', thread_id: 'test-thread' },
    { type: 'turn.started' },
    { type: 'item.completed', item: { id: 'reason', type: 'reasoning', text: 'PRIVATE MODEL REASONING' } },
    { type: 'item.completed', item: { id: 'answer', type: 'agent_message', text: JSON.stringify({ summary: 'No bugs identified.', findings: [] }) } },
    { type: 'turn.completed', usage: { input_tokens: 10, cached_input_tokens: 0, output_tokens: 5 } },
  ]) console.log(JSON.stringify(event));
});
`);
    await chmod(cli, 0o755);
    process.env.REVIEW_CODEX_HOME = join(directory, 'codex-home');
    process.env.GH_TOKEN = 'PRIVATE GH TOKEN';
    process.env.SHORTCUT_API_TOKEN = 'PRIVATE SHORTCUT TOKEN';
    process.env.OPENAI_API_KEY = 'PRIVATE OPENAI TOKEN';
    process.env.CODEX_API_KEY = 'PRIVATE CODEX TOKEN';
    console.log = (...args) => logs.push(args.join(' '));
    const output = join(directory, 'outputs');
    await runReview({ codexPathOverride: cli, directory, outputPath: output });
    assert.ok(!logs.join('\n').includes('PRIVATE'));
    const result = await readFile(output, 'utf8');
    assert.ok(result.includes('No bugs identified.'));
    assert.ok(!result.includes('PRIVATE'));
  } finally {
    console.log = savedLog;
    for (const key of Object.keys(process.env)) if (!(key in savedEnv)) delete process.env[key];
    Object.assign(process.env, savedEnv);
    await rm(directory, { recursive: true, force: true });
  }
});

test('findings must match an added line, including later diff hunks', () => {
  assert.deepEqual([...addedLines(files[0].patch)], [5, 6]);
  assert.deepEqual([...addedLines('@@ -1 +1 @@\n-old\n+new\n@@ -10,0 +11,2 @@\n+first\n+second')], [1, 11, 12]);
  assert.equal(validateReview({ summary: 'A bug.', findings: [finding] }, files).length, 1);
  for (const change of [{ line: 4 }, { line: 99 }, { path: '../secret' }, { priority: 'P3' }, { body: '' }]) {
    assert.throws(() => validateReview({ summary: 'A bug.', findings: [{ ...finding, ...change }] }, files));
  }
});

test('preparation and publishing isolate tokens, redact artifacts, deduplicate and reject stale feedback', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'evalve-review-test-'));
  const savedFetch = globalThis.fetch;
  const savedEnv = { ...process.env };
  let currentPr = structuredClone(pr);
  const requests = [];
  const reviews = [];
  const comments = [];
  process.env.GH_TOKEN = 'test-github-token';
  process.env.SHORTCUT_API_TOKEN = 'test-shortcut-token';
  process.env.GITHUB_ACTOR = 'writer';
  process.env.GITHUB_TRIGGERING_ACTOR = 'writer';
  delete process.env.GITHUB_OUTPUT;
  globalThis.fetch = async (url, options) => {
    const path = new URL(url).pathname;
    const payload = options.body ? JSON.parse(options.body) : undefined;
    requests.push({ url, options, payload });
    let response;
    if (url.startsWith('https://api.app.shortcut.com/')) {
      assert.equal(options.method, 'GET');
      assert.equal(options.headers['Shortcut-Token'], 'test-shortcut-token');
      assert.equal(options.headers.Authorization, undefined);
      response = { id: 42, app_url: 'https://app.shortcut.com/team-4-1/story/42', name: 'Input validation', description: 'PRIVATE REQUIREMENT: empty inputs are valid.', tasks: [] };
    } else {
      assert.equal(options.headers.Authorization, 'Bearer test-github-token');
      assert.equal(options.headers['Shortcut-Token'], undefined);
      if (path.endsWith('/permission')) response = { permission: 'write' };
      else if (path.endsWith('/pulls/7')) response = currentPr;
      else if (path.endsWith('/files')) response = files;
      else if (path.includes('/contents/')) response = { type: 'file', encoding: 'base64', content: Buffer.from('export const input = null;').toString('base64') };
      else if (path.includes('/git/trees/')) response = { tree: [{ type: 'blob', path: 'CODING_STANDARDS.md' }] };
      else if (path.endsWith('/reviews')) {
        if (options.method === 'POST') reviews.push({ ...payload, user: { login: 'github-actions[bot]' } });
        response = reviews;
      } else if (path.endsWith('/issues/7/comments')) {
        if (options.method === 'POST') comments.push({ ...payload, id: 123, user: { login: 'github-actions[bot]' } });
        response = comments;
      } else if (path.endsWith('/issues/comments/123')) {
        comments[0].body = payload.body;
        response = comments[0];
      } else throw new Error(`Unexpected request: ${options.method} ${path}`);
    }
    return { ok: true, status: 200, json: async () => structuredClone(response) };
  };
  try {
    await prepare(repo, 7, directory);
    const context = await readFile(join(directory, 'context.json'), 'utf8');
    const metadata = await readFile(join(directory, 'metadata.json'), 'utf8');
    assert.ok(context.includes('PRIVATE REQUIREMENT'));
    assert.ok(!metadata.includes('PRIVATE REQUIREMENT'));
    assert.ok(!context.includes('test-shortcut-token'));
    process.env.REVIEW_JSON = JSON.stringify({ summary: 'Check empty input.', findings: [finding] });
    await publish(repo, 7, directory);
    await publish(repo, 7, directory);
    assert.equal(reviews.length, 1);
    assert.equal(reviews[0].commit_id, head);
    assert.equal(reviews[0].event, 'COMMENT');
    assert.equal(comments.length, 1);
    assert.ok(comments[0].body.includes(marker));
    assert.ok(comments[0].body.includes('https://app.shortcut.com/team-4-1/story/42'));
    const count = requests.filter(r => r.options.method !== 'GET').length;
    currentPr.head.sha = 'c'.repeat(40);
    await publish(repo, 7, directory);
    assert.equal(requests.filter(r => r.options.method !== 'GET').length, count);
    currentPr = structuredClone(pr);
    process.env.REVIEW_JSON = JSON.stringify({ summary: 'Bad location.', findings: [{ ...finding, line: 999 }] });
    await assert.rejects(publish(repo, 7, directory), /added line/);
    assert.equal(requests.filter(r => r.options.method !== 'GET').length, count);
    currentPr.head.repo.full_name = 'outsider/fork';
    await assert.rejects(prepare(repo, 7, directory), /same-repository/);
    currentPr = structuredClone(pr);
    delete process.env.SHORTCUT_API_TOKEN;
    await assert.rejects(prepare(repo, 7, directory), /SHORTCUT_API_TOKEN/);
    const badMeta = JSON.parse(metadata);
    badMeta.repository = 'evil/repo';
    await writeFile(join(directory, 'metadata.json'), JSON.stringify(badMeta));
    await assert.rejects(publish(repo, 7, directory), /metadata/);
  } finally {
    globalThis.fetch = savedFetch;
    for (const key of Object.keys(process.env)) if (!(key in savedEnv)) delete process.env[key];
    Object.assign(process.env, savedEnv);
    await rm(directory, { recursive: true, force: true });
  }
});
