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
import { runDesktopSlimDistill } from './pipeline/desktop-slim.js';
import { runLiftSection } from './pipeline/lift-section.js';
import { writeSlimWunderkammerArtifacts } from './pipeline/slim.js';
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
  .option('--desktop-only', 'Capture and distill the desktop 1440x900 breakpoint only', false)
  .option('--slim-wunderkammer', 'Emit the 5 slim wunderkammer files (implies --desktop-only, skips lift/verify)', false)
  .option('--tech-tags <tags>', 'Comma-separated external technology tags to pass through libraries.json')
  .option('--ir-dir <dir>', 'Directory for raw IR files when using slim/desktop-only modes')
  .action(async (url: string, opts) => {
    const slim = Boolean(opts.slimWunderkammer);
    const desktopOnly = Boolean(opts.desktopOnly) || slim;
    if (slim) {
      const res = await runDesktopSlimDistill(url, {
        outDir: opts.out,
        executablePath: opts.chrome,
        saveIntermediates: Boolean(opts.saveIr),
        irDir: opts.irDir,
        technologyTags: parseTechTags(opts.techTags),
      });
      console.log(
        JSON.stringify(
          {
            mode: 'slim-wunderkammer',
            desktopOnly: true,
            files: res.files,
            bands: res.distilled.blueprint.bands.length,
            components: res.distilled.inventory.components.length,
            outDir: res.outDir,
          },
          null,
          2,
        ),
      );
      return;
    }

    const res = await runYoinkPipeline(url, {
      outDir: opts.out,
      maxPages: parseInt(opts.maxPages, 10),
      minSsim: parseFloat(opts.minSsim),
      minMedianIoU: parseFloat(opts.minIou),
      maxIterations: parseInt(opts.maxIterations, 10),
      executablePath: opts.chrome,
      saveIntermediates: Boolean(opts.saveIr),
      breakpoints: desktopOnly ? DEFAULT_BREAKPOINTS.filter((bp) => bp.name === 'desktop') : undefined,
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
  .option('--desktop-only', 'Capture only the desktop 1440x900 breakpoint', false)
  .action(async (url: string, opts) => {
    const siteCapture = await crawlSite(url, {
      maxPages: parseInt(opts.maxPages, 10),
      breakpoints: opts.desktopOnly ? DEFAULT_BREAKPOINTS.filter((bp) => bp.name === 'desktop') : DEFAULT_BREAKPOINTS,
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
  .option('-o, --out <file>', 'Output distilled JSON file or slim output directory', './distilled.json')
  .option('--slim-wunderkammer', 'Write tokens.json, components.json, blueprint.json, desktop.png, and meta.json', false)
  .option('--desktop-only', 'Require a desktop breakpoint in the normalized capture', false)
  .option('--tech-tags <tags>', 'Comma-separated external technology tags to pass through libraries.json')
  .option('--save-ir', 'Persist distilled.json under .yoink-ir when writing slim output', false)
  .option('--ir-dir <dir>', 'Directory for raw IR files when using --slim-wunderkammer')
  .action(async (normalizedJson: string, opts) => {
    const normalized = await readJson<NormalizedSiteCapture>(path.resolve(normalizedJson));
    if (opts.desktopOnly || opts.slimWunderkammer) {
      for (const page of normalized.pages ?? []) {
        if (!page.breakpoints.desktop) {
          throw new Error('desktop-only distill requires a desktop breakpoint in normalized capture');
        }
      }
    }
    const distilled = distillSite(normalized);
    if (opts.slimWunderkammer) {
      const outDir = path.resolve(opts.out === './distilled.json' ? './yoink-out' : opts.out);
      const written = await writeSlimWunderkammerArtifacts(outDir, distilled, normalized, {
        technologyTags: parseTechTags(opts.techTags),
      });
      if (opts.saveIr) {
        const irDir = path.resolve(opts.irDir ?? path.join(outDir, '.yoink-ir'));
        await writeJson(path.join(irDir, 'normalized.json'), normalized);
        await writeJson(path.join(irDir, 'distilled.json'), distilled);
      }
      console.log(
        JSON.stringify(
          {
            mode: 'slim-wunderkammer',
            files: written.files,
            components: distilled.inventory.components.length,
            bands: distilled.blueprint.bands.length,
            outDir,
          },
          null,
          2,
        ),
      );
      return;
    }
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

program
  .command('lift-section')
  .description('Desktop-only structural lift of selected page bands into neutralized TSX, JSON metadata, and cropped WebP')
  .argument('<target>', 'Target URL or local capture/normalized directory')
  .option('-o, --out <dir>', 'Output directory', './yoink-out')
  .option('--bands <selectors>', 'Comma-separated band IDs or roles (hero, nav, footer, all)', 'hero')
  .option('--chrome <path>', 'Path to Chrome/Chromium executable')
  .option('--tech-tags <tags>', 'Comma-separated external technology tags (e.g. Awwwards metadata)')
  .option('--slim-wunderkammer', 'Also emit the 5 slim wunderkammer files', false)
  .option('--save-ir', 'Persist capture/normalized/distilled JSON under .yoink-ir', false)
  .option('--ir-dir <dir>', 'Directory for raw IR files')
  .action(async (target: string, opts) => {
    const result = await runLiftSection(target, {
      outDir: opts.out,
      bands: String(opts.bands)
        .split(',')
        .map((s: string) => s.trim())
        .filter(Boolean),
      executablePath: opts.chrome,
      technologyTags: parseTechTags(opts.techTags),
      saveIntermediates: Boolean(opts.saveIr),
      slimWunderkammer: Boolean(opts.slimWunderkammer),
      irDir: opts.irDir,
    });
    console.log(JSON.stringify(result, null, 2));
  });

program.parseAsync(process.argv).catch((err) => {
  console.error(err);
  process.exitCode = 1;
});

function parseTechTags(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((tag) => tag.trim())
    .filter(Boolean);
}
