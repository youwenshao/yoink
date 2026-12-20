import type { CapturedFontFace, Rect, StateDelta } from './ir.js';

export type { CapturedFontFace };

export type FontSourceKind = 'google' | 'adobe' | 'self-hosted' | 'system';

export interface FontManifestEntry {
  family: string;
  weight: string;
  style: string;
  source: FontSourceKind;
  host?: string;
}

export interface FontsManifest {
  fonts: FontManifestEntry[];
}

export type LibraryCategory = 'motion' | 'scroll' | '3d' | 'ui' | 'animation';

export type LibraryDetectionVia = 'script' | 'global' | 'tag';

export interface DetectedLibrary {
  name: string;
  category: LibraryCategory;
  detectedVia: LibraryDetectionVia[];
  evidence: string[];
}

export interface LibrariesManifest {
  libraries: DetectedLibrary[];
  technologyTags: string[];
}

export interface CaptureRuntimeMetadata {
  scriptUrls: string[];
  stylesheetHrefs: string[];
  runtimeGlobals: string[];
  fontFaces: CapturedFontFace[];
}

export interface SectionMotionToken {
  id: string;
  name: string;
  durationMs: number;
  easing: string;
  kind: 'transition' | 'keyframe';
  nodeId?: string;
}

export interface LiftedSectionMeta {
  band_id: string;
  role: string;
  rect: Rect;
  column_count: number;
  typography_roles: string[];
  motion: SectionMotionToken[];
  interaction_states: StateDelta[];
}

export interface SlimComponentRecord {
  id: string;
  name: string;
  semanticCategory: string;
  instanceCount: number;
  isRepeated: boolean;
  slots: Array<{ name: string; kind: string; required: boolean }>;
  interactionStates: StateDelta[];
}

export interface SlimComponentsFile {
  components: SlimComponentRecord[];
}

export interface SlimMetaFile {
  url: string;
  host: string;
  slug: string;
  status: 'succeeded';
  stats: {
    title: string;
    components: number;
    palette_tokens: number;
    typography_roles: number;
    bands: number;
    themePolarity: string;
  };
  tool: string;
}

export interface LiftSectionOptions {
  outDir: string;
  bands?: string[];
  executablePath?: string;
  technologyTags?: string[];
  saveIntermediates?: boolean;
  slimWunderkammer?: boolean;
  irDir?: string;
}

export interface LiftSectionResult {
  outDir: string;
  bands: string[];
  neutralizationPassed: boolean;
  files: string[];
}
