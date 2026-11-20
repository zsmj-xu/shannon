import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import {
  commitExactPaths,
  commitGitSuccess,
  createGitCheckpoint,
  executeGitCommandWithRetry,
  getGitCommitHash,
  isGitRepository,
  rollbackGitWorkspace,
} from './git-manager.js';

const logger = { info() {}, warn() {}, error() {} };
const git = (dir: string, ...args: string[]) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' });

for (const operation of ['checkpoint', 'retry checkpoint', 'rollback', 'commit', 'exact commit', 'direct reset']) {
  test(`${operation} refuses a nested deliverables directory with no private git`, async (t) => {
    const parent = await mkdtemp(path.join(tmpdir(), 'git-scope-'));
    t.after(() => rm(parent, { recursive: true, force: true }));
    git(parent, 'init', '-q');
    git(parent, 'config', 'user.name', 'Test');
    git(parent, 'config', 'user.email', 'test@example.com');
    await writeFile(path.join(parent, 'tracked.txt'), 'original');
    git(parent, 'add', '.');
    git(parent, 'commit', '-qm', 'initial');
    const dir = path.join(parent, '.shannon', 'deliverables');
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, 'report.json'), 'keep report');
    await writeFile(path.join(parent, 'tracked.txt'), 'keep dirty parent');
    git(parent, 'add', 'tracked.txt');
    await writeFile(path.join(parent, 'untracked.txt'), 'keep untracked');
    const head = git(parent, 'rev-parse', 'HEAD');
    const index = await readFile(path.join(parent, '.git', 'index'));
    const status = git(parent, 'status', '--porcelain', '-uall');
    if (operation === 'exact commit' || operation === 'direct reset') {
      await assert.rejects(
        operation === 'exact commit'
          ? commitExactPaths(dir, ['report.json'], 'unsafe', logger)
          : executeGitCommandWithRetry(['git', 'reset', '--hard', 'HEAD'], dir, 'unsafe reset'),
        /deliverables git repo.*missing.*deleted/i,
      );
    } else {
      const result =
        operation === 'rollback'
          ? await rollbackGitWorkspace(dir, 'retry', logger)
          : operation === 'commit'
            ? await commitGitSuccess(dir, 'report', logger)
            : await createGitCheckpoint(dir, 'report', operation === 'retry checkpoint' ? 2 : 1, logger);
      assert.equal(result.success, false);
      assert.match(result.error?.message ?? '', /deliverables git repo.*missing.*deleted/i);
    }
    assert.equal(git(parent, 'rev-parse', 'HEAD'), head);
    assert.deepEqual(await readFile(path.join(parent, '.git', 'index')), index);
    assert.equal(git(parent, 'status', '--porcelain', '-uall'), status);
    assert.equal(await readFile(path.join(parent, 'tracked.txt'), 'utf8'), 'keep dirty parent');
    assert.equal(await readFile(path.join(parent, 'untracked.txt'), 'utf8'), 'keep untracked');
    assert.equal(await readFile(path.join(dir, 'report.json'), 'utf8'), 'keep report');
  });
}

test('ordinary non-git directories still skip optional git operations', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'not-git-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  assert.equal(await isGitRepository(dir), false);
  assert.equal(await getGitCommitHash(dir), null);
  assert.equal((await createGitCheckpoint(dir, 'test', 1, logger)).success, true);
  assert.equal((await rollbackGitWorkspace(dir, 'test', logger)).success, true);
  assert.equal((await commitGitSuccess(dir, 'test', logger)).success, true);
});

test('scan-owned operations fail when the private git is missing even without a parent repo', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'missing-deliverables-git-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  for (const result of [
    await createGitCheckpoint(dir, 'report', 1, logger, undefined, true),
    await rollbackGitWorkspace(dir, 'report', logger, undefined, true),
    await commitGitSuccess(dir, 'report', logger, undefined, true),
  ]) {
    assert.equal(result.success, false);
    assert.match(result.error?.message ?? '', /deliverables git repo.*missing.*deleted/i);
  }
});

test('private deliverables git supports checkpoint, rollback and success/exact commits independently of parent', async (t) => {
  const parent = await mkdtemp(path.join(tmpdir(), 'private-deliverables-git-'));
  t.after(() => rm(parent, { recursive: true, force: true }));
  git(parent, 'init', '-q');
  git(parent, 'config', 'user.name', 'Test');
  git(parent, 'config', 'user.email', 'test@example.com');
  git(parent, 'commit', '--allow-empty', '-qm', 'parent');
  const parentHead = git(parent, 'rev-parse', 'HEAD');
  const dir = path.join(parent, '.shannon', 'deliverables');
  await mkdir(dir, { recursive: true });
  await executeGitCommandWithRetry(['git', 'init', '-q'], dir, 'initialize private repo');
  git(dir, 'config', 'user.name', 'Test');
  git(dir, 'config', 'user.email', 'test@example.com');
  await writeFile(path.join(dir, 'report.json'), 'checkpoint');
  const checkpoint = await createGitCheckpoint(dir, 'report', 1, logger, undefined, true);
  assert.equal(checkpoint.success, true);
  assert.ok(checkpoint.commitHash);
  await writeFile(path.join(dir, 'report.json'), 'discard');
  await writeFile(path.join(dir, 'untracked.txt'), 'discard');
  assert.equal((await createGitCheckpoint(dir, 'report', 2, logger, undefined, true)).success, true);
  assert.equal(await readFile(path.join(dir, 'report.json'), 'utf8'), 'checkpoint');
  await assert.rejects(readFile(path.join(dir, 'untracked.txt')), { code: 'ENOENT' });
  await writeFile(path.join(dir, 'report.json'), 'success');
  assert.equal((await commitGitSuccess(dir, 'report', logger, undefined, true)).success, true);
  await writeFile(path.join(dir, 'report.json'), 'exact');
  const exact = await commitExactPaths(dir, ['report.json'], 'exact report', logger);
  assert.deepEqual(exact.changedPaths, ['report.json']);
  assert.equal(git(parent, 'rev-parse', 'HEAD'), parentHead);
});

test('gitfile worktrees remain supported with an explicit repository boundary', async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), 'gitfile-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const main = path.join(root, 'main');
  const worktree = path.join(root, 'worktree');
  await mkdir(main);
  git(main, 'init', '-q');
  git(main, 'config', 'user.name', 'Test');
  git(main, 'config', 'user.email', 'test@example.com');
  git(main, 'commit', '--allow-empty', '-qm', 'initial');
  git(main, 'worktree', 'add', '-qb', 'test-worktree', worktree);
  await writeFile(path.join(worktree, 'report.json'), 'worktree report');
  assert.equal((await commitGitSuccess(worktree, 'report', logger)).success, true);
  assert.equal(git(worktree, 'show', 'HEAD:report.json'), 'worktree report');
  assert.notEqual(await getGitCommitHash(main), await getGitCommitHash(worktree));
});
