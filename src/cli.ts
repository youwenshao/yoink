#!/usr/bin/env node
import { Command } from 'commander';
import path from 'node:path';
import type { DistilledSite } from './types/distill.js';
import type { NormalizedSiteCapture, SiteCapture } from './types/ir.js';
import { crawlSite, DEFAULT_BREAKPOINTS } from './stages/capture/index.js';
import { distillSite } from './stages/distill/index.js';
import { liftDesign } from './stages/lift/index.js';
import { normalizeSite } from './stages/normalize/index.js';
import { verifyReconstruction } from './stages/verify/index.js';
import {
  readJson,
  writeJson,
  writeLiftDeliverables,
  writeVerificationArtifacts,
} from './pipeline/io.js';
import { runYoinkPipeline } from './pipeline/orchestrator.js';
import fs from 'node:fs/promises';

const program = new Command();

program
  .name('yoink')
  .description('Intent-first website inspiration engine for AI coding agents')
  .version('0.1.0');

program
  .command('run')
  .description('Run the full capture -> normalize -> distill -> lift <-> verify pipeline')
  .argument('<url>', 'Target public or local URL')
  .option('-o, --out <dir>', 'Output directory', './yoink-out')
  .option('-p, --max-pages <n>', 'Maximum pages to crawl for token validation', '3')
  .option('--min-ssim <score>', 'Minimum SSIM convergence threshold', '0.88')
  .option('--min-iou <score>', 'Minimum median bounding-box IoU threshold', '0.85')
  .option('--max-iterations <n>', 'Maximum differential verification iterations', '4')
  .option('--chrome <path>', 'Path to Chrome/Chromium executable')
  .option('--save-ir', 'Persist intermediate capture/normalized/distilled JSON files', false)
  .action(async (url: string, opts) => {
    const res = await runYoinkPipeline(url, {
      outDir: opts.out,
      maxPages: parseInt(opts.maxPages, 10),
      minSsim: parseFloat(opts.minSsim),
      minMedianIoU: parseFloat(opts.minIou),
      maxIterations: parseInt(opts.maxIterations, 10),
      executablePath: opts.chrome,
      saveIntermediates: Boolean(opts.saveIr),
    });

    console.log(
      JSON.stringify(
        {
          converged: res.verification.converged,
          hermetic: res.verification.hermetic,
          iterationsRun: res.verification.iterationsRun,
          neutralizationPassed: res.lift.neutralizationAudit.passed,
          componentsDetected: res.distilled.inventory.components.length,
          multiPageConsistency: res.distilled.tokens.multiPage?.overallConsistency ?? 1,
          breakpoints: Object.fromEntries(
            Object.entries(res.verification.finalBreakpoints).map(([k, v]) => [
              k,
              { ssim: v.ssim, medianIoU: v.medianIoU, hermetic: v.hermetic },
            ]),
          ),
          outputs: res.paths,
        },
        null,
        2,
      ),
    );
  });

program
  .command('capture')
  .description('Stage 1: Capture live computed DOM, styles, assets, animations, and canvas shaders')
  .argument('<url>', 'Target URL')
  .option('-o, --out <file>', 'Output capture JSON file', './capture.json')
  .option('-p, --max-pages <n>', 'Maximum pages to crawl', '3')
  .option('--chrome <path>', 'Path to Chrome/Chromium executable')
  .action(async (url: string, opts) => {
    const siteCapture = await crawlSite(url, {
      maxPages: parseInt(opts.maxPages, 10),
      breakpoints: DEFAULT_BREAKPOINTS,
      executablePath: opts.chrome,
    });
    await writeJson(path.resolve(opts.out), siteCapture);
    console.log(`Captured ${siteCapture.pages.length} page(s) -> ${path.resolve(opts.out)}`);
  });

program
  .command('normalize')
  .description('Stage 2: Content-hash assets, inline data URIs, and normalize/prune computed tree')
  .argument('<captureJson>', 'Input capture.json file')
  .option('-o, --out <file>', 'Output normalized JSON file', './normalized.json')
  .action(async (captureJson: string, opts) => {
    const capture = await readJson<SiteCapture>(path.resolve(captureJson));
    const normalized = normalizeSite(capture);
    await writeJson(path.resolve(opts.out), normalized);
    console.log(`Normalized ${normalized.pages.length} page(s) -> ${path.resolve(opts.out)}`);
  });

program
  .command('distill')
  .description('Stage 3: Distill design tokens, multimodal blueprint, and isomorphic component inventory')
  .argument('<normalizedJson>', 'Input normalized.json file')
  .option('-o, --out <file>', 'Output distilled JSON file', './distilled.json')
  .action(async (normalizedJson: string, opts) => {
    const normalized = await readJson<NormalizedSiteCapture>(path.resolve(normalizedJson));
    const distilled = distillSite(normalized);
    await writeJson(path.resolve(opts.out), distilled);
    console.log(
      `Distilled ${distilled.inventory.components.length} components, ${distilled.blueprint.bands.length} bands -> ${path.resolve(opts.out)}`,
    );
  });

program
  .command('lift')
  .description('Stage 4: Lift distilled IR into clean React/Tailwind skeleton + regenerated internal snapshot')
  .argument('<distilledJson>', 'Input distilled.json file')
  .argument('<normalizedJson>', 'Input normalized.json file')
  .option('-o, --out <dir>', 'Output directory', './yoink-out')
  .action(async (distilledJson: string, normalizedJson: string, opts) => {
    const distilled = await readJson<DistilledSite>(path.resolve(distilledJson));
    const normalized = await readJson<NormalizedSiteCapture>(path.resolve(normalizedJson));
    const lift = await liftDesign(distilled, normalized.pages[0]);
    const paths = await writeLiftDeliverables(path.resolve(opts.out), lift, distilled);
    console.log(
      JSON.stringify({ neutralizationPassed: lift.neutralizationAudit.passed, ...paths }, null, 2),
    );
  });

program
  .command('verify')
  .description('Stage 5: Run closed differential verification loop on regenerated snapshot')
  .argument('<snapshotHtml>', 'Input internal-snapshot/index.html')
  .argument('<distilledJson>', 'Input distilled.json file')
  .argument('<normalizedJson>', 'Input normalized.json file')
  .option('-o, --out <dir>', 'Output directory', './yoink-out')
  .option('--min-ssim <score>', 'Minimum SSIM threshold', '0.88')
  .option('--min-iou <score>', 'Minimum median IoU threshold', '0.85')
  .option('--max-iterations <n>', 'Maximum calibration iterations', '4')
  .option('--chrome <path>', 'Path to Chrome/Chromium executable')
  .action(async (snapshotHtml: string, distilledJson: string, normalizedJson: string, opts) => {
    const html = await fs.readFile(path.resolve(snapshotHtml), 'utf8');
    const distilled = await readJson<DistilledSite>(path.resolve(distilledJson));
    const normalized = await readJson<NormalizedSiteCapture>(path.resolve(normalizedJson));
    const report = await verifyReconstruction(html, normalized.pages[0], distilled, {
      minSsim: parseFloat(opts.minSsim),
      minMedianIoU: parseFloat(opts.minIou),
      maxIterations: parseInt(opts.maxIterations, 10),
      executablePath: opts.chrome,
    });
    const reportPath = await writeVerificationArtifacts(path.resolve(opts.out), report);
    console.log(
      JSON.stringify(
        {
          converged: report.converged,
          hermetic: report.hermetic,
          iterationsRun: report.iterationsRun,
          reportPath,
        },
        null,
        2,
      ),
    );
  });

program.parseAsync(process.argv).catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
