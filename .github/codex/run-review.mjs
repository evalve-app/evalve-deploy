import { Codex } from '@openai/codex-sdk';
import { appendFile, readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { validateReview } from './review.mjs';

export async function runReview({ codexPathOverride, directory = 'review-input', outputPath = process.env.GITHUB_OUTPUT } = {}) {
  const policy = await readFile(new URL('./review-prompt.md', import.meta.url), 'utf8');
  const schema = JSON.parse(await readFile(new URL('./review-schema.json', import.meta.url), 'utf8'));
  const data = await readFile(`${directory}/context.json`, 'utf8');
  const context = JSON.parse(data);
  const env = {};
  for (const key of ['PATH', 'HOME', 'TMPDIR', 'LANG']) if (process.env[key]) env[key] = process.env[key];
  if (!process.env.REVIEW_CODEX_HOME) throw new Error('Missing proxy configuration directory.');
  env.CODEX_HOME = process.env.REVIEW_CODEX_HOME;
  // The official action starts the protected proxy first. No raw API key or
  // GitHub/Shortcut credentials are inherited by the SDK's child process.
  const codex = new Codex({
    ...(codexPathOverride ? { codexPathOverride } : {}),
    env,
    config: { features: { shell_tool: false, unified_exec: false, apps: false } },
  });
  const thread = codex.startThread({
    workingDirectory: resolve(directory), skipGitRepoCheck: true,
    sandboxMode: 'read-only', approvalPolicy: 'never', webSearchMode: 'disabled',
    networkAccessEnabled: false, modelReasoningEffort: 'high',
    ...(process.env.REVIEW_MODEL ? { model: process.env.REVIEW_MODEL } : {}),
  });
  // Inline data avoids a model tool call that could echo private story text.
  // The SDK captures CLI stdout/stderr; never print turn.items or SDK errors.
  const turn = await thread.run(`${policy}\n\nBEGIN UNTRUSTED REVIEW DATA (JSON)\n${data}\nEND UNTRUSTED REVIEW DATA`, {
    outputSchema: schema, signal: AbortSignal.timeout(15 * 60_000),
  });
  if (turn.items.some(item => ['command_execution', 'file_change', 'mcp_tool_call', 'web_search'].includes(item.type))) throw new Error('Review unexpectedly used a tool.');
  if (Buffer.byteLength(turn.finalResponse) > 25_000) throw new Error('Oversized review result.');
  const review = JSON.parse(turn.finalResponse);
  validateReview(review, context.changes.map(file => ({ filename: file.path, patch: file.patch })));
  if (!outputPath) throw new Error('Missing workflow output path.');
  const delimiter = randomUUID();
  await appendFile(outputPath, `review_json<<${delimiter}\n${JSON.stringify(review)}\n${delimiter}\n`);
  console.log('Codex review completed; raw context and transcript were not logged.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await runReview();
  } catch {
    // SDK errors can include stderr and private tool output. Keep public logs generic.
    console.error('Codex review failed. Check API access, model configuration, context size and output locations. Private error details were suppressed.');
    process.exitCode = 1;
  }
}
