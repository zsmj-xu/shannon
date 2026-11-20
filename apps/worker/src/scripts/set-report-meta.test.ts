import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

for (const absolute of [true, false]) {
  test(`set-report-meta uses ${absolute ? 'absolute deliverables despite a different cwd' : 'legacy cwd fallback'}`, (t) => {
    const root = mkdtempSync(path.join(tmpdir(), 'report-meta-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const cwd = path.join(root, 'elsewhere');
    const destination = absolute ? path.join(root, 'scan', 'deliverables') : path.join(cwd, 'custom');
    mkdirSync(cwd);
    mkdirSync(destination, { recursive: true });
    writeFileSync(path.join(destination, 'report.json'), JSON.stringify({ findings: [{ finding_id: 'KEEP' }] }));
    const env: NodeJS.ProcessEnv = { ...process.env, SHANNON_DELIVERABLES_SUBDIR: 'custom' };
    delete env.SHANNON_DELIVERABLES_DIR;
    if (absolute) env.SHANNON_DELIVERABLES_DIR = destination;
    const output = execFileSync(
      process.execPath,
      [
        path.join(import.meta.dirname, 'set-report-meta.js'),
        '--target',
        'https://example.com',
        '--assessment-date',
        '2026-11-20',
        '--scope',
        'xss',
        '--executive-summary',
        'Summary',
      ],
      { cwd, env, encoding: 'utf8' },
    );
    assert.equal(JSON.parse(output).status, 'success');
    const report = JSON.parse(readFileSync(path.join(destination, 'report.json'), 'utf8'));
    assert.equal(report.report_meta.executive_summary, 'Summary');
    assert.deepEqual(report.findings, [{ finding_id: 'KEEP' }]);
    if (absolute) assert.equal(existsSync(path.join(cwd, 'custom', 'report.json')), false);
  });
}
