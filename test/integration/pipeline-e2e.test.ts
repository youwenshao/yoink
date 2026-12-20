import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runYoinkPipeline } from '../../src/pipeline/orchestrator.js';
import { startFixtureServer, type FixtureServer } from '../fixtures/fixture-server.js';

const execFileAsync = promisify(execFile);
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

describe('yoink end-to-end multi-page pipeline + CLI stages', () => {
  let server: FixtureServer;
  let tmpRoot: string;

  beforeAll(async () => {
    server = await startFixtureServer();
    tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'yoink-e2e-'));
  });

  afterAll(async () => {
    await server.close();
    await fs.rm(tmpRoot, { recursive: true, force: true });
  });

  it('produces verified hermetic snapshot (SSIM >= 0.90 across breakpoints), valid tokens.json, and tsc-clean neutralized React skeleton', async () => {
    const outDir = path.join(tmpRoot, 'full-run');
    const result = await runYoinkPipeline(server.url, {
      outDir,
      maxPages: 3,
      minSsim: 0.9,
      minMedianIoU: 0.85,
      maxIterations: 4,
      saveIntermediates: true,
    });

    // 1. Multi-page crawl & token validation
    expect(result.siteCapture.pages.length).toBe(3);
    expect(result.distilled.tokens.multiPage?.pageCount).toBe(3);
    expect(result.distilled.tokens.multiPage?.overallConsistency).toBeGreaterThanOrEqual(0.75);
    expect(result.distilled.tokens.palette.byRole['brand.primary']).toBeDefined();
    expect(result.distilled.tokens.spacing.baseQuantumPx).toBe(8);

    // 2. Isomorphic components detected
    const repeated = result.distilled.inventory.components.filter((c) => c.isRepeated);
    expect(repeated.length).toBeGreaterThanOrEqual(1);
    expect(repeated[0].instanceCount).toBe(6);

    // 3. Content neutralization gate
    expect(result.lift.neutralizationAudit.passed).toBe(true);
    expect(result.lift.neutralizationAudit.verbatimThreeGramMatches).toHaveLength(0);
    expect(result.lift.neutralizationAudit.externalUrlLeaks).toHaveLength(0);
    expect(result.lift.neutralizationAudit.binaryAssetLeaks).toHaveLength(0);

    // 4. Emitted React + Tailwind skeleton compiles cleanly with tsc --noEmit
    const skeletonDir = result.paths.skeletonDir;
    const nodeModulesLink = path.join(skeletonDir, 'node_modules');
    await fs.symlink(path.resolve(repoRoot, 'node_modules'), nodeModulesLink);
    const skeletonTsconfig = {
      compilerOptions: {
        target: 'ES2022',
        module: 'ESNext',
        moduleResolution: 'Bundler',
        jsx: 'react-jsx',
        strict: true,
        noEmit: true,
        skipLibCheck: true,
      },
      include: ['**/*.ts', '**/*.tsx'],
    };
    await fs.writeFile(
      path.join(skeletonDir, 'tsconfig.json'),
      JSON.stringify(skeletonTsconfig, null, 2),
      'utf8',
    );
    const tscBin = path.resolve(repoRoot, 'node_modules/.bin/tsc');
    const tscCheck = await execFileAsync(tscBin, ['--noEmit', '-p', path.join(skeletonDir, 'tsconfig.json')]);
    expect(tscCheck.stderr).toBe('');

    // 5. Closed differential verification loop & hermeticity
    expect(result.verification.hermetic).toBe(true);
    expect(result.verification.allBlockedRequests).toHaveLength(0);
    expect(result.verification.converged).toBe(true);

    for (const bpName of ['desktop', 'tablet', 'mobile']) {
      const bv = result.verification.finalBreakpoints[bpName];
      expect(bv).toBeDefined();
      expect(bv.hermetic).toBe(true);
      expect(bv.ssim).toBeGreaterThanOrEqual(0.9);
      expect(bv.medianIoU).toBeGreaterThanOrEqual(0.85);
    }

    // 6. Verify all 3 deliverable artifacts exist on disk and snapshot does not lift source scripts
    const tokensRaw = await fs.readFile(result.paths.tokensPath, 'utf8');
    expect(JSON.parse(tokensRaw).version).toBe('1.0.0');

    const snapshotHtml = await fs.readFile(
      path.join(result.paths.snapshotDir, 'index.html'),
      'utf8',
    );
    expect(snapshotHtml).toContain('data-yoink-id=');
    expect(snapshotHtml).not.toContain('<script');
    expect(snapshotHtml).not.toContain('new IntersectionObserver');
  });

  it('executes each pipeline stage independently via CLI subcommands', async () => {
    const cliDir = path.join(tmpRoot, 'cli-stages');
    await fs.mkdir(cliDir, { recursive: true });
    const cliBin = path.resolve(repoRoot, 'dist/cli.js');

    const capFile = path.join(cliDir, 'capture.json');
    const normFile = path.join(cliDir, 'normalized.json');
    const distFile = path.join(cliDir, 'distilled.json');
    const outDir = path.join(cliDir, 'out');

    await execFileAsync('node', [cliBin, 'capture', server.url, '-p', '1', '-o', capFile]);
    await execFileAsync('node', [cliBin, 'normalize', capFile, '-o', normFile]);
    await execFileAsync('node', [cliBin, 'distill', normFile, '-o', distFile]);
    await execFileAsync('node', [cliBin, 'lift', distFile, normFile, '-o', outDir]);
    const verifyOut = await execFileAsync('node', [
      cliBin,
      'verify',
      path.join(outDir, 'internal-snapshot', 'index.html'),
      distFile,
      normFile,
      '-o',
      outDir,
      '--min-ssim',
      '0.9',
    ]);

    const parsed = JSON.parse(verifyOut.stdout);
    expect(parsed.converged).toBe(true);
    expect(parsed.hermetic).toBe(true);
  });
});
