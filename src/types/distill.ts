import type { ComputedNode, Rect, StateDelta } from './ir.js';
import type { DesignTokenSystem } from './tokens.js';

export type BandRole =
  | 'header'
  | 'hero'
  | 'feature-grid'
  | 'split-content'
  | 'pricing'
  | 'testimonials'
  | 'cta'
  | 'canvas-showcase'
  | 'footer'
  | 'section';

export interface PageBand {
  id: string;
  index: number;
  role: BandRole;
  rect: Rect;
  domRootNodeIds: string[];
  visualBoundaryY: [number, number];
  domBoundaryY: [number, number];
  agreementScore: number;
  backgroundToken?: string;
  layoutKind: 'stack' | 'grid' | 'split' | 'nav-bar' | 'canvas';
  columnCount: number;
  componentInstanceIds: string[];
  hasCanvas: boolean;
}

export interface Blueprint {
  url: string;
  pathname: string;
  viewportWidth: number;
  pageHeight: number;
  bands: PageBand[];
  annotatedSvg: string;
  multimodalAgreement: number;
}

export type SlotKind = 'text' | 'media' | 'icon' | 'badge' | 'action' | 'optional-node' | 'canvas';

export interface ComponentSlot {
  name: string;
  kind: SlotKind;
  required: boolean;
  relativePath: number[];
  sampleLengthChars?: number;
  sampleWordCount?: number;
  typographyRole?: string;
  aspectRatio?: number;
}

export interface ComponentInstance {
  id: string;
  componentId: string;
  rootNodeId: string;
  rect: Rect;
  slotValues: Record<string, string>;
  presentOptionalSlots: string[];
}

export interface ComponentDefinition {
  id: string;
  name: string;
  structuralHash: string;
  similarityThreshold: number;
  instanceCount: number;
  isRepeated: boolean;
  canonicalNode: ComputedNode;
  slots: ComponentSlot[];
  instances: ComponentInstance[];
  interactionStates: StateDelta[];
  semanticCategory:
    | 'navigation'
    | 'hero-block'
    | 'card'
    | 'pricing-tier'
    | 'action-control'
    | 'canvas-stage'
    | 'footer-group'
    | 'content-block';
}

export interface ComponentInventory {
  components: ComponentDefinition[];
  nodeToComponentInstance: Record<string, { componentId: string; instanceId: string }>;
}

export interface DistilledPage {
  url: string;
  pathname: string;
  title: string;
  tokens: DesignTokenSystem;
  blueprint: Blueprint;
  inventory: ComponentInventory;
}

export interface DistilledSite {
  entryUrl: string;
  distilledAt: string;
  tokens: DesignTokenSystem;
  primaryPage: DistilledPage;
  pages: DistilledPage[];
  inventory: ComponentInventory;
  blueprint: Blueprint;
}
