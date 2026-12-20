import type { BreakpointCapture } from '../../types/ir.js';
import type {
  DetectedLibrary,
  LibrariesManifest,
  LibraryCategory,
  LibraryDetectionVia,
} from '../../types/wunderkammer.js';

interface LibrarySignature {
  name: string;
  category: LibraryCategory;
  scriptPatterns: RegExp[];
  globals: string[];
  tagAliases: string[];
}

const LIBRARY_SIGNATURES: LibrarySignature[] = [
  {
    name: 'GSAP',
    category: 'motion',
    scriptPatterns: [/gsap/i, /greensock/i, /tweenmax/i, /tweenlite/i],
    globals: ['gsap'],
    tagAliases: ['gsap', 'greensock'],
  },
  {
    name: 'ScrollTrigger',
    category: 'scroll',
    scriptPatterns: [/scrolltrigger/i],
    globals: ['ScrollTrigger'],
    tagAliases: ['scrolltrigger'],
  },
  {
    name: 'Lenis',
    category: 'scroll',
    scriptPatterns: [/lenis/i, /studio-freight.*lenis/i, /@studio-freight\/lenis/i],
    globals: ['Lenis'],
    tagAliases: ['lenis'],
  },
  {
    name: 'Locomotive Scroll',
    category: 'scroll',
    scriptPatterns: [/locomotive-scroll/i, /locomotivescroll/i],
    globals: ['LocomotiveScroll'],
    tagAliases: ['locomotive', 'locomotive-scroll', 'locomotive scroll'],
  },
  {
    name: 'Framer Motion',
    category: 'motion',
    scriptPatterns: [/framer-motion/i, /motion\.dev/i, /framer\.com\/motion/i],
    globals: ['Motion', 'framerMotion'],
    tagAliases: ['framer-motion', 'framer motion', 'motion'],
  },
  {
    name: 'Three.js',
    category: '3d',
    scriptPatterns: [/three(\.min)?\.js/i, /three\/build/i, /three\.module/i],
    globals: ['THREE'],
    tagAliases: ['three', 'three.js', 'threejs'],
  },
  {
    name: 'Lottie',
    category: 'animation',
    scriptPatterns: [/lottie/i, /bodymovin/i],
    globals: ['lottie', 'bodymovin'],
    tagAliases: ['lottie', 'bodymovin'],
  },
  {
    name: 'React Three Fiber',
    category: '3d',
    scriptPatterns: [/react-three-fiber/i, /@react-three\/fiber/i, /r3f/i],
    globals: ['__REACT_THREE_FIBER__'],
    tagAliases: ['r3f', 'react-three-fiber', 'react three fiber'],
  },
  {
    name: 'WebGL',
    category: '3d',
    scriptPatterns: [/webgl/i],
    globals: ['WebGL'],
    tagAliases: ['webgl'],
  },
  {
    name: 'PixiJS',
    category: '3d',
    scriptPatterns: [/pixi(\.min)?\.js/i, /pixi\.js/i],
    globals: ['PIXI'],
    tagAliases: ['pixi', 'pixijs'],
  },
  {
    name: 'Rive',
    category: 'animation',
    scriptPatterns: [/rive/i, /@rive-app/i],
    globals: ['Rive'],
    tagAliases: ['rive'],
  },
  {
    name: 'Anime.js',
    category: 'motion',
    scriptPatterns: [/anime(\.min)?\.js/i, /animejs/i],
    globals: ['anime'],
    tagAliases: ['anime', 'anime.js', 'animejs'],
  },
  {
    name: 'Swiper',
    category: 'ui',
    scriptPatterns: [/swiper/i],
    globals: ['Swiper'],
    tagAliases: ['swiper'],
  },
];

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url.replace(/^https?:\/\//i, '').split('/')[0] || url;
  }
}

function addDetection(
  map: Map<string, DetectedLibrary>,
  signature: LibrarySignature,
  via: LibraryDetectionVia,
  evidence: string,
): void {
  const existing = map.get(signature.name);
  if (existing) {
    if (!existing.detectedVia.includes(via)) existing.detectedVia.push(via);
    if (!existing.evidence.includes(evidence)) existing.evidence.push(evidence);
    return;
  }
  map.set(signature.name, {
    name: signature.name,
    category: signature.category,
    detectedVia: [via],
    evidence: [evidence],
  });
}

export function extractLibrariesManifest(
  bp: Pick<BreakpointCapture, 'scriptUrls' | 'runtimeGlobals' | 'canvases'>,
  technologyTags: string[] = [],
): LibrariesManifest {
  const detected = new Map<string, DetectedLibrary>();
  const scripts = bp.scriptUrls ?? [];
  const globals = new Set(bp.runtimeGlobals ?? []);

  for (const signature of LIBRARY_SIGNATURES) {
    for (const src of scripts) {
      if (signature.scriptPatterns.some((re) => re.test(src))) {
        addDetection(detected, signature, 'script', hostOf(src));
      }
    }
    for (const globalName of signature.globals) {
      if (globals.has(globalName)) {
        addDetection(detected, signature, 'global', `global:${globalName}`);
      }
    }
  }

  if ((bp.canvases ?? []).some((c) => c.contextType === 'webgl' || c.contextType === 'webgl2')) {
    const webgl = LIBRARY_SIGNATURES.find((s) => s.name === 'WebGL');
    if (webgl) addDetection(detected, webgl, 'global', 'canvas:webgl');
  }

  const tags = technologyTags.map((t) => t.trim()).filter(Boolean);
  for (const tag of tags) {
    const lower = tag.toLowerCase();
    const signature = LIBRARY_SIGNATURES.find(
      (s) => s.name.toLowerCase() === lower || s.tagAliases.includes(lower),
    );
    if (signature) {
      addDetection(detected, signature, 'tag', `tag:${tag}`);
    }
  }

  const libraries = Array.from(detected.values()).sort((a, b) => a.name.localeCompare(b.name));
  return {
    libraries,
    technologyTags: tags,
  };
}
