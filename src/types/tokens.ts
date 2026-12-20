import type { OKLCH, RGBA } from './ir.js';

export type PaletteRoleName =
  | 'surface.canvas'
  | 'surface.elevated'
  | 'surface.muted'
  | 'text.primary'
  | 'text.secondary'
  | 'text.muted'
  | 'text.inverse'
  | 'brand.primary'
  | 'brand.secondary'
  | 'accent'
  | 'border.subtle'
  | 'border.strong'
  | 'status.success'
  | 'status.warning'
  | 'status.danger';

export interface ColorToken {
  id: string;
  role: PaletteRoleName | string;
  hex: string;
  rgba: RGBA;
  oklch: OKLCH;
  cssVar: string;
  usageCount: number;
  pixelWeight: number;
  contexts: Array<'background' | 'text' | 'border' | 'interactive'>;
}

export interface ContrastPair {
  foregroundRole: string;
  backgroundRole: string;
  foregroundHex: string;
  backgroundHex: string;
  ratio: number;
  aaNormal: boolean;
  aaLarge: boolean;
  aaaNormal: boolean;
}

export interface PaletteRoles {
  tokens: ColorToken[];
  byRole: Partial<Record<PaletteRoleName, ColorToken>>;
  contrastPairs: ContrastPair[];
  themePolarity: 'light' | 'dark' | 'mixed';
}

export type TypographyRoleName =
  | 'display'
  | 'h1'
  | 'h2'
  | 'h3'
  | 'h4'
  | 'body-lg'
  | 'body'
  | 'body-sm'
  | 'caption'
  | 'label'
  | 'mono';

export interface TypeStyle {
  id: string;
  role: TypographyRoleName | string;
  fontFamily: string;
  genericStack: string;
  fontSizePx: number;
  lineHeightPx: number;
  lineHeightRatio: number;
  fontWeight: number;
  letterSpacingPx: number;
  textTransform: string;
  usageCount: number;
  charWeight: number;
  cssVarPrefix: string;
}

export interface TypeScale {
  baseSizePx: number;
  modularRatio: number;
  modularRatioName: string;
  fitError: number;
  fontFamilies: {
    sans: string;
    serif?: string;
    mono?: string;
    detectedOriginals: string[];
    resolved?: {
      sans?: string;
      serif?: string;
      mono?: string;
    };
  };
  styles: TypeStyle[];
  byRole: Partial<Record<TypographyRoleName, TypeStyle>>;
}

export interface SpacingToken {
  id: string;
  step: number;
  px: number;
  rem: number;
  usageCount: number;
  cssVar: string;
}

export interface SpacingSystem {
  baseQuantumPx: number;
  gridFitScore: number;
  scale: SpacingToken[];
  containerMaxWidthsPx: number[];
  sectionVerticalRhythmPx: number[];
}

export interface RadiusToken {
  id: string;
  name: 'none' | 'sm' | 'md' | 'lg' | 'xl' | 'pill' | string;
  px: number;
  cssValue: string;
  usageCount: number;
  cssVar: string;
}

export interface RadiusVocabulary {
  tokens: RadiusToken[];
}

export interface ShadowToken {
  id: string;
  name: 'sm' | 'md' | 'lg' | 'xl' | string;
  cssValue: string;
  elevationScore: number;
  usageCount: number;
  cssVar: string;
}

export interface ShadowVocabulary {
  tokens: ShadowToken[];
}

export interface MotionToken {
  id: string;
  name: string;
  durationMs: number;
  easing: string;
  properties: string[];
  kind: 'transition' | 'keyframe';
  keyframes?: Array<Record<string, string | number>>;
  usageCount: number;
}

export interface MotionVocabulary {
  tokens: MotionToken[];
}

export interface MultiPageConsistencyReport {
  pageCount: number;
  pageUrls: string[];
  paletteConsistency: number;
  typographyConsistency: number;
  spacingConsistency: number;
  radiiConsistency: number;
  overallConsistency: number;
  validatedTokenIds: string[];
  pageSpecificOverrides: Array<{
    pathname: string;
    category: 'palette' | 'typography' | 'spacing' | 'radii';
    detail: string;
  }>;
}

export interface DesignTokenSystem {
  version: '1.0.0';
  sourceUrl: string;
  extractedAt: string;
  breakpoints: Record<string, number>;
  palette: PaletteRoles;
  typography: TypeScale;
  spacing: SpacingSystem;
  radii: RadiusVocabulary;
  shadows: ShadowVocabulary;
  motion: MotionVocabulary;
  multiPage?: MultiPageConsistencyReport;
}
