import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { ApplicationFailure, Context } from '@temporalio/activity';
import { AuditSession } from '../audit/index.js';
import { getOrCreateContainer, removeContainer } from '../services/container.js';
import { PentestError } from '../services/error-handling.js';
import { ErrorCode } from '../types/errors.js';
import { type DurableScanState, FIXED_ANALYSIS_CLASSES } from '../types/run-state.js';
import { runReportAgent } from './activities.js';

for (const summary of [undefined, '', ' \n\t', 'Valid summary']) {
  test(`report attempt validates executive_summary ${JSON.stringify(summary)}`, async (t) => {
    const dir = await mkdtemp(path.join(tmpdir(), 'report-attempt-'));
    const input = {
      repoPath: dir,
      deliverablesSubdir: '.',
      webUrl: 'https://example.com',
      assessmentDate: '2026-11-20',
      workflowId: dir,
      sessionId: dir,
      analysisClasses: FIXED_ANALYSIS_CLASSES,
    };
    t.after(async () => {
      removeContainer(dir);
      await rm(dir, { recursive: true, force: true });
    });
    const logger = { info() {}, warn() {}, error() {} };
    t.mock.method(Context, 'current', () => ({
      info: { attempt: 1 },
      log: logger,
      cancellationSignal: new AbortController().signal,
    }));
    t.mock.method(AuditSession.prototype, 'initialize', async () => {});
    t.mock.method(
      AuditSession.prototype,
      'getDurableScanState',
      async () =>
        ({
          exploit: false,
          participating_classes: [],
          report: { stage: 'pending', renumber_failed_classes: [] },
        }) as unknown as DurableScanState,
    );
    if (summary !== undefined)
      await writeFile(
        path.join(dir, 'report.json'),
        JSON.stringify({ report_meta: { executive_summary: summary }, findings: [] }),
      );
    const container = getOrCreateContainer(
      dir,
      { id: dir, repoPath: dir, webUrl: input.webUrl },
      { deliverablesSubdir: '.', auditDir: dir },
    );
    t.mock.method(
      container.agentExecution,
      'executeOrThrow',
      async (_name: string, options: Parameters<typeof container.agentExecution.executeOrThrow>[1]) => {
        try {
          await options.writeDeliverable?.(dir, { model: 'test-model' });
        } catch (error) {
          assert.ok(error instanceof PentestError);
          assert.equal(error.retryable, true);
          assert.equal(error.code, ErrorCode.OUTPUT_VALIDATION_FAILED);
          throw error;
        }
        return { cost_usd: 0, model: 'test-model' };
      },
    );
    if (summary === 'Valid summary') {
      await runReportAgent(input, false);
      assert.equal(
        JSON.parse(await readFile(path.join(dir, 'report.json'), 'utf8')).report_meta.executive_summary,
        summary,
      );
    } else {
      await assert.rejects(runReportAgent(input, false), (error: unknown) => {
        assert.ok(error instanceof ApplicationFailure);
        assert.equal(error.nonRetryable, false);
        assert.match(error.message, /executive.summary.*set-report-meta.*deliverables/i);
        return true;
      });
    }
  });
}
