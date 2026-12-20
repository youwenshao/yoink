export interface Breakpoint {
  name: 'desktop' | 'tablet' | 'mobile' | string;
  width: number;
  height: number;
  deviceScaleFactor?: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RGBA {
  r: number;
  g: number;
  b: number;
  a: number;
}

export interface OKLCH {
  l: number;
  c: number;
  h: number;
  a: number;
}

export interface TextRun {
  text: string;
  rect: Rect;
}

export interface PseudoStyle {
  content: string;
  display: string;
  position: string;
  width: string;
  height: string;
  backgroundColor: string;
  backgroundImage: string;
  color: string;
  borderRadius: string;
  borderWidth: string;
  borderStyle: string;
  borderColor: string;
  boxShadow: string;
  opacity: string;
  transform: string;
  top: string;
  left: string;
  right: string;
  bottom: string;
  zIndex: string;
}

export interface ComputedStyleSnapshot {
  display: string;
  position: string;
  boxSizing: string;
  visibility: string;
  opacity: string;
  overflowX: string;
  overflowY: string;
  zIndex: string;

  // Box dimensions & offsets
  width: string;
  height: string;
  minWidth: string;
  maxWidth: string;
  minHeight: string;
  maxHeight: string;
  top: string;
  right: string;
  bottom: string;
  left: string;

  // Spacing
  marginTop: string;
  marginRight: string;
  marginBottom: string;
  marginLeft: string;
  paddingTop: string;
  paddingRight: string;
  paddingBottom: string;
  paddingLeft: string;

  // Flex / Grid
  flexDirection: string;
  flexWrap: string;
  justifyContent: string;
  alignItems: string;
  alignContent: string;
  alignSelf: string;
  flexGrow: string;
  flexShrink: string;
  flexBasis: string;
  order: string;
  gridTemplateColumns: string;
  gridTemplateRows: string;
  gridAutoFlow: string;
  gridColumnStart: string;
  gridColumnEnd: string;
  gridRowStart: string;
  gridRowEnd: string;
  rowGap: string;
  columnGap: string;

  // Typography
  fontFamily: string;
  fontSize: string;
  fontWeight: string;
  fontStyle: string;
  lineHeight: string;
  letterSpacing: string;
  textAlign: string;
  textTransform: string;
  textDecorationLine: string;
  whiteSpace: string;
  wordBreak: string;
  color: string;

  // Background & Visuals
  backgroundColor: string;
  backgroundImage: string;
  backgroundSize: string;
  backgroundPosition: string;
  backgroundRepeat: string;
  backgroundClip: string;

  // Border & Radii
  borderTopWidth: string;
  borderRightWidth: string;
  borderBottomWidth: string;
  borderLeftWidth: string;
  borderTopStyle: string;
  borderRightStyle: string;
  borderBottomStyle: string;
  borderLeftStyle: string;
  borderTopColor: string;
  borderRightColor: string;
  borderBottomColor: string;
  borderLeftColor: string;
  borderTopLeftRadius: string;
  borderTopRightRadius: string;
  borderBottomRightRadius: string;
  borderBottomLeftRadius: string;

  // Effects & Motion
  boxShadow: string;
  textShadow: string;
  transform: string;
  transformOrigin: string;
  filter: string;
  backdropFilter: string;
  transitionProperty: string;
  transitionDuration: string;
  transitionTimingFunction: string;
  cursor: string;
  objectFit: string;
  objectPosition: string;
}

export interface ComputedNode {
  id: string;
  tag: string;
  role?: string;
  ariaLabel?: string;
  href?: string;
  type?: string;
  placeholder?: string;
  /** Non-identifying semantic hint extracted from class/id tokens */
  semanticHints: string[];
  rect: Rect;
  isVisible: boolean;
  styles: ComputedStyleSnapshot;
  normalizedStyles?: NormalizedStyleValues;
  textContent: string;
  directText: string;
  textRuns: TextRun[];
  pseudoBefore?: PseudoStyle | null;
  pseudoAfter?: PseudoStyle | null;
  svgMarkup?: string;
  imgSrc?: string;
  imgAlt?: string;
  imgNaturalWidth?: number;
  imgNaturalHeight?: number;
  imgAssetHash?: string;
  backgroundAssetHash?: string;
  canvasId?: string;
  children: ComputedNode[];
}

export interface NormalizedStyleValues {
  fontSizePx: number;
  lineHeightPx: number;
  fontWeightNum: number;
  letterSpacingPx: number;
  paddingPx: [number, number, number, number];
  marginPx: [number, number, number, number];
  borderWidthPx: [number, number, number, number];
  borderRadiusPx: [number, number, number, number];
  rowGapPx: number;
  columnGapPx: number;
  opacityNum: number;
  colorRgba: RGBA | null;
  colorOklch: OKLCH | null;
  backgroundColorRgba: RGBA | null;
  backgroundColorOklch: OKLCH | null;
  borderTopColorRgba: RGBA | null;
}

export interface CapturedAnimation {
  id: string;
  nodeId: string;
  animationName?: string;
  playState: string;
  durationMs: number;
  delayMs: number;
  iterations: number | 'infinite';
  direction: string;
  easing: string;
  fill: string;
  keyframes: Array<Record<string, string | number>>;
}

export interface ShaderSource {
  type: 'vertex' | 'fragment' | 'unknown';
  source: string;
}

export interface CanvasSampleFrame {
  timestampMs: number;
  dataUrl: string;
}

export interface CanvasCapture {
  canvasId: string;
  nodeId: string;
  contextType: '2d' | 'webgl' | 'webgl2' | 'bitmaprenderer' | 'unknown';
  rect: Rect;
  width: number;
  height: number;
  frames: CanvasSampleFrame[];
  frameAssetHashes?: string[];
  shaders: ShaderSource[];
  isBlank: boolean;
}

export interface StateDelta {
  nodeId: string;
  pseudoState: 'hover' | 'focus' | 'active' | 'expanded';
  changes: Record<string, { before: string; after: string }>;
}

export interface RawAsset {
  url: string;
  kind: 'image' | 'font' | 'svg' | 'canvas-frame' | 'other';
  mimeType: string;
  base64: string;
  byteLength: number;
  fontFamily?: string;
  fontWeight?: string;
  fontStyle?: string;
}

export interface LoadedFontInfo {
  family: string;
  weight: string;
  style: string;
  status: string;
  url?: string;
}

export interface CapturedFontFace {
  family: string;
  weight?: string;
  style?: string;
  urls: string[];
}

export interface CaptureDiagnostics {
  stabilized: boolean;
  stabilizeWaitMs: number;
  networkInflightAtEnd: number;
  scrollPasses: number;
  forcedIntersectionCount: number;
  lazyImagesForced: number;
  interactionNodesProbed: number;
  warnings: string[];
}

export interface BreakpointCapture {
  breakpoint: Breakpoint;
  scrollWidth: number;
  scrollHeight: number;
  root: ComputedNode;
  viewportScreenshotBase64: string;
  fullPageScreenshotBase64: string;
  animations: CapturedAnimation[];
  canvases: CanvasCapture[];
  stateDeltas: StateDelta[];
  fonts: LoadedFontInfo[];
  scriptUrls?: string[];
  stylesheetHrefs?: string[];
  runtimeGlobals?: string[];
  fontFaces?: CapturedFontFace[];
  diagnostics: CaptureDiagnostics;
}

export interface PageCapture {
  url: string;
  pathname: string;
  title: string;
  capturedAt: string;
  breakpoints: Record<string, BreakpointCapture>;
  rawAssets: RawAsset[];
  discoveredLinks: string[];
}

export interface SiteCapture {
  entryUrl: string;
  origin: string;
  capturedAt: string;
  pages: PageCapture[];
}

export interface AssetEntry {
  hash: string;
  kind: RawAsset['kind'];
  mimeType: string;
  byteLength: number;
  dataUri: string;
  originalUrls: string[];
  fontFamily?: string;
  fontWeight?: string;
  fontStyle?: string;
}

export type AssetManifest = Record<string, AssetEntry>;

export interface NormalizedCapture {
  url: string;
  pathname: string;
  title: string;
  capturedAt: string;
  breakpoints: Record<string, BreakpointCapture>;
  assets: AssetManifest;
  urlToAssetHash: Record<string, string>;
  stats: {
    totalNodesBeforePrune: number;
    totalNodesAfterPrune: number;
    deduplicatedAssets: number;
    totalAssetBytes: number;
  };
}

export interface NormalizedSiteCapture {
  entryUrl: string;
  origin: string;
  capturedAt: string;
  pages: NormalizedCapture[];
  sharedAssets: AssetManifest;
}
