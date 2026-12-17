import crypto from 'node:crypto';
import type { ComputedNode, StateDelta } from '../../types/ir.js';
import type {
  ComponentDefinition,
  ComponentInstance,
  ComponentInventory,
  ComponentSlot,
} from '../../types/distill.js';

interface AnnotatedNode {
  node: ComputedNode;
  hash: string;
  size: number;
  depth: number;
  signatureSet: Set<string>;
}

function sha1Short(s: string): string {
  return crypto.createHash('sha1').update(s).digest('hex').slice(0, 12);
}

/**
 * Computes bottom-up structural Merkle hashes invariant to text & asset URLs/hashes.
 * Layout role, tag structure, display mode, and visual shape are encoded.
 */
function annotateSubtrees(
  node: ComputedNode,
  out: Map<string, AnnotatedNode>,
): AnnotatedNode {
  const childAnns = node.children.map((c) => annotateSubtrees(c, out));
  const size = 1 + childAnns.reduce((sum, c) => sum + c.size, 0);
  const depth = 1 + childAnns.reduce((max, c) => Math.max(max, c.depth), 0);

  const normTag = /^h[1-6]$/.test(node.tag) ? 'heading' : node.tag;
  const disp = node.styles.display.split(' ')[0];
  const hasBorder = (node.normalizedStyles?.borderWidthPx[0] ?? 0) > 0;
  const hasRadius = (node.normalizedStyles?.borderRadiusPx[0] ?? 0) > 0;
  const hasMedia = Boolean(node.imgSrc || node.svgMarkup || node.canvasId);

  const localSig = `${normTag}|${disp}|b:${hasBorder ? 1 : 0}|r:${hasRadius ? 1 : 0}|m:${hasMedia ? 1 : 0}`;
  const childHashes = childAnns.map((c) => c.hash).join(',');
  const hash = sha1Short(`${localSig}[${childHashes}]`);

  const signatureSet = new Set<string>([`${depth}:${localSig}`]);
  for (const c of childAnns) {
    for (const sig of c.signatureSet) {
      signatureSet.add(sig);
    }
  }

  const ann: AnnotatedNode = { node, hash, size, depth, signatureSet };
  out.set(node.id, ann);
  return ann;
}

function structuralJaccard(a: AnnotatedNode, b: AnnotatedNode): number {
  if (a.hash === b.hash) return 1.0;
  // Require compatible root tags for clustering
  const rootTagA = /^h[1-6]$/.test(a.node.tag) ? 'heading' : a.node.tag;
  const rootTagB = /^h[1-6]$/.test(b.node.tag) ? 'heading' : b.node.tag;
  if (rootTagA !== rootTagB) return 0;

  let inter = 0;
  for (const sig of a.signatureSet) {
    if (b.signatureSet.has(sig)) inter++;
  }
  const union = a.signatureSet.size + b.signatureSet.size - inter;
  return union > 0 ? inter / union : 0;
}

function collectNodeIds(node: ComputedNode, set: Set<string>): void {
  set.add(node.id);
  for (const c of node.children) collectNodeIds(c, set);
}

function inferComponentNameAndCategory(
  canonical: ComputedNode,
  index: number,
  isRepeated: boolean,
): { name: string; category: ComponentDefinition['semanticCategory'] } {
  const hints = new Set(canonical.semanticHints);
  const textLower = canonical.textContent.toLowerCase();

  if (canonical.canvasId || canonical.children.some((c) => Boolean(c.canvasId))) {
    return { name: `CanvasStage${index > 1 ? index : ''}`, category: 'canvas-stage' };
  }
  if (canonical.tag === 'header' || canonical.tag === 'nav' || hints.has('navbar') || hints.has('header')) {
    return { name: 'Navbar', category: 'navigation' };
  }
  if (canonical.tag === 'footer' || hints.has('footer')) {
    return { name: 'Footer', category: 'footer-group' };
  }
  if (hints.has('pricing') || hints.has('tier') || hints.has('plan') || (isRepeated && /\$\d+/.test(textLower))) {
    return { name: 'PricingCard', category: 'pricing-tier' };
  }
  if (hints.has('feature') || hints.has('card') || (isRepeated && (canonical.tag === 'article' || canonical.tag === 'div' || canonical.tag === 'li'))) {
    const hasImg = Boolean(findFirst(canonical, (n) => n.tag === 'img'));
    const hasIcon = Boolean(findFirst(canonical, (n) => n.tag === 'svg'));
    if (hasImg && !hasIcon) return { name: 'MediaCard', category: 'card' };
    return { name: isRepeated ? 'FeatureCard' : `Card${index}`, category: 'card' };
  }
  if (canonical.tag === 'button' || canonical.tag === 'a' || canonical.role === 'button') {
    return { name: 'ActionButton', category: 'action-control' };
  }
  return { name: `ContentBlock${index}`, category: 'content-block' };
}

function findFirst(node: ComputedNode, pred: (n: ComputedNode) => boolean): ComputedNode | null {
  if (pred(node)) return node;
  for (const c of node.children) {
    const res = findFirst(c, pred);
    if (res) return res;
  }
  return null;
}

function nodeSlotSignature(n: ComputedNode): string {
  const normTag = /^h[1-6]$/.test(n.tag) ? 'heading' : n.tag;
  const isBadge = n.semanticHints.includes('badge') || n.semanticHints.includes('pill');
  return `${normTag}${isBadge ? ':badge' : ''}`;
}

function findMatchingDescendant(
  member: ComputedNode,
  templateNode: ComputedNode,
  path: number[],
): ComputedNode | null {
  const direct = getAtPath(member, path);
  const sig = nodeSlotSignature(templateNode);
  if (direct && nodeSlotSignature(direct) === sig) {
    return direct;
  }
  // If an optional sibling shifted indices (e.g. an optional badge before heading),
  // look among siblings under the same parent path
  const parentPath = path.slice(0, -1);
  const parent = getAtPath(member, parentPath);
  if (!parent) return null;
  const match = parent.children.find((c) => nodeSlotSignature(c) === sig);
  return match ?? null;
}

function extractSlotsAndDiffs(
  canonical: ComputedNode,
  members: ComputedNode[],
): { slots: ComponentSlot[]; instanceSlotValues: Array<{ values: Record<string, string>; presentOptional: string[] }> } {
  const slots: ComponentSlot[] = [];
  const slotPathKeys = new Set<string>();

  // Walk template node and align with members by structural signature + parent path
  function walkAlign(node: ComputedNode, path: number[]): void {
    const pathKey = path.join('.');

    const alignedNodes = members.map((m) =>
      path.length === 0 ? m : findMatchingDescendant(m, node, path),
    );
    const presentCount = alignedNodes.filter(Boolean).length;
    const isOptional = presentCount < members.length;

    if (node.canvasId) {
      const name = ensureUniqueSlotName(slots, 'canvasStage');
      slots.push({
        name,
        kind: 'canvas',
        required: !isOptional,
        relativePath: path,
        aspectRatio: node.rect.height > 0 ? Math.round((node.rect.width / node.rect.height) * 100) / 100 : 16 / 9,
      });
      slotPathKeys.add(pathKey);
      return;
    }

    if (node.tag === 'img') {
      const name = ensureUniqueSlotName(slots, 'media');
      slots.push({
        name,
        kind: 'media',
        required: !isOptional,
        relativePath: path,
        aspectRatio: node.rect.height > 0 ? Math.round((node.rect.width / node.rect.height) * 100) / 100 : 1.5,
      });
      slotPathKeys.add(pathKey);
      return;
    }

    if (node.tag === 'svg') {
      const name = ensureUniqueSlotName(slots, 'icon');
      slots.push({
        name,
        kind: 'icon',
        required: !isOptional,
        relativePath: path,
      });
      slotPathKeys.add(pathKey);
      return;
    }

    if (node.directText.length > 0) {
      let baseName = 'label';
      if (/^h[1-6]$/.test(node.tag) || node.semanticHints.includes('title') || node.semanticHints.includes('heading')) {
        baseName = 'title';
      } else if (node.semanticHints.includes('badge') || node.semanticHints.includes('pill')) {
        baseName = 'badge';
      } else if (node.tag === 'button' || node.tag === 'a') {
        baseName = 'actionLabel';
      } else if (node.directText.length > 36 || node.tag === 'p') {
        baseName = 'description';
      }
      const name = ensureUniqueSlotName(slots, baseName);
      slots.push({
        name,
        kind: baseName === 'badge' ? 'badge' : baseName === 'actionLabel' ? 'action' : 'text',
        required: !isOptional,
        relativePath: path,
        sampleLengthChars: node.directText.length,
        sampleWordCount: node.directText.split(/\s+/).filter(Boolean).length,
      });
      slotPathKeys.add(pathKey);
    }

    node.children.forEach((child, idx) => {
      walkAlign(child, [...path, idx]);
    });
  }

  // Pick the member with the richest subtree (most nodes) as alignment template so optional slots are discovered
  const template = [...members].sort((a, b) => countSubtreeNodes(b) - countSubtreeNodes(a))[0] ?? canonical;
  walkAlign(template, []);

  const instanceSlotValues = members.map((m) => {
    const values: Record<string, string> = {};
    const presentOptional: string[] = [];
    for (const slot of slots) {
      const templateTarget = getAtPath(template, slot.relativePath);
      const target =
        slot.relativePath.length === 0
          ? m
          : templateTarget
            ? findMatchingDescendant(m, templateTarget, slot.relativePath)
            : getAtPath(m, slot.relativePath);
      if (target) {
        if (!slot.required) presentOptional.push(slot.name);
        if (slot.kind === 'text' || slot.kind === 'badge' || slot.kind === 'action') {
          values[slot.name] = target.directText || target.textContent;
        } else if (slot.kind === 'media') {
          values[slot.name] = target.imgAssetHash || target.imgSrc || 'media';
        } else if (slot.kind === 'icon') {
          values[slot.name] = 'icon';
        } else if (slot.kind === 'canvas') {
          values[slot.name] = target.canvasId || 'canvas';
        }
      }
    }
    return { values, presentOptional };
  });

  return { slots, instanceSlotValues };
}

function countSubtreeNodes(node: ComputedNode): number {
  let total = 1;
  for (const c of node.children) total += countSubtreeNodes(c);
  return total;
}

function getAtPath(root: ComputedNode, path: number[]): ComputedNode | null {
  let curr: ComputedNode | undefined = root;
  for (const idx of path) {
    curr = curr.children[idx];
    if (!curr) return null;
  }
  return curr;
}

function ensureUniqueSlotName(slots: ComponentSlot[], base: string): string {
  if (!slots.some((s) => s.name === base)) return base;
  let i = 2;
  while (slots.some((s) => s.name === `${base}${i}`)) i++;
  return `${base}${i}`;
}

export function detectComponents(
  root: ComputedNode,
  stateDeltas: StateDelta[] = [],
  similarityThreshold = 0.78,
): ComponentInventory {
  const annotations = new Map<string, AnnotatedNode>();
  annotateSubtrees(root, annotations);

  // Candidate subtrees: size >= 2 (at least 1 child), depth >= 2, visible, non-trivial area
  const candidates = Array.from(annotations.values())
    .filter(
      (a) =>
        a.node.tag !== 'body' &&
        a.node.tag !== 'main' &&
        a.node.isVisible &&
        a.size >= 2 &&
        a.node.rect.width >= 40 &&
        a.node.rect.height >= 24,
    )
    // Prefer larger subtrees first to capture maximal isomorphic components (cards before inner spans)
    .sort((a, b) => b.size - a.size || a.node.rect.y - b.node.rect.y);

  const clusters: AnnotatedNode[][] = [];
  const claimedNodeIds = new Set<string>();

  for (const cand of candidates) {
    if (claimedNodeIds.has(cand.node.id)) continue;

    // Find all unclaimed peers with structural similarity >= threshold and compatible size
    const peers = candidates.filter((other) => {
      if (other === cand || claimedNodeIds.has(other.node.id)) return false;
      const sizeRatio = Math.min(cand.size, other.size) / Math.max(cand.size, other.size);
      if (sizeRatio < 0.6) return false;
      // Avoid matching ancestor/descendant pairs
      const candDescendants = new Set<string>();
      collectNodeIds(cand.node, candDescendants);
      if (candDescendants.has(other.node.id)) return false;
      const otherDescendants = new Set<string>();
      collectNodeIds(other.node, otherDescendants);
      if (otherDescendants.has(cand.node.id)) return false;

      return structuralJaccard(cand, other) >= similarityThreshold;
    });

    if (peers.length >= 1) {
      const group = [cand, ...peers].sort(
        (a, b) => a.node.rect.y - b.node.rect.y || a.node.rect.x - b.node.rect.x,
      );
      // Verify no mutual containment and claim their descendant node IDs so sub-parts aren't double-counted
      const groupIds = new Set<string>();
      for (const m of group) {
        collectNodeIds(m.node, groupIds);
      }
      for (const id of groupIds) claimedNodeIds.add(id);
      clusters.push(group);
    }
  }

  const components: ComponentDefinition[] = [];
  const nodeToComponentInstance: ComponentInventory['nodeToComponentInstance'] = {};
  const usedNames = new Set<string>();

  clusters.forEach((group, idx) => {
    const canonical = group[0].node;
    const { name: rawName, category } = inferComponentNameAndCategory(canonical, idx + 1, true);
    let name = rawName;
    let suffix = 2;
    while (usedNames.has(name)) {
      name = `${rawName}${suffix++}`;
    }
    usedNames.add(name);

    const compId = `comp-${name.toLowerCase()}`;
    const members = group.map((g) => g.node);
    const { slots, instanceSlotValues } = extractSlotsAndDiffs(canonical, members);

    // Aggregate state deltas belonging to any node inside any member instance
    const memberDescendantIds = new Set<string>();
    members.forEach((m) => collectNodeIds(m, memberDescendantIds));
    const compStates = stateDeltas.filter((sd) => memberDescendantIds.has(sd.nodeId));

    const instances: ComponentInstance[] = members.map((m, i) => {
      const instId = `${compId}-inst-${i + 1}`;
      nodeToComponentInstance[m.id] = { componentId: compId, instanceId: instId };
      return {
        id: instId,
        componentId: compId,
        rootNodeId: m.id,
        rect: m.rect,
        slotValues: instanceSlotValues[i]?.values ?? {},
        presentOptionalSlots: instanceSlotValues[i]?.presentOptional ?? [],
      };
    });

    components.push({
      id: compId,
      name,
      structuralHash: group[0].hash,
      similarityThreshold,
      instanceCount: instances.length,
      isRepeated: instances.length >= 2,
      canonicalNode: canonical,
      slots,
      instances,
      interactionStates: compStates,
      semanticCategory: category,
    });
  });

  // Also register singleton landmark components (Navbar, Footer, CanvasStage) if not already captured
  const landmarkNodes: ComputedNode[] = [];
  function findLandmarks(n: ComputedNode): void {
    if (claimedNodeIds.has(n.id)) return;
    if (
      n.tag === 'header' ||
      n.tag === 'nav' ||
      n.tag === 'footer' ||
      n.canvasId ||
      n.semanticHints.includes('navbar') ||
      n.semanticHints.includes('footer')
    ) {
      landmarkNodes.push(n);
      return;
    }
    for (const c of n.children) findLandmarks(c);
  }
  findLandmarks(root);

  landmarkNodes.forEach((lm, idx) => {
    const { name: rawName, category } = inferComponentNameAndCategory(lm, idx + 1, false);
    let name = rawName;
    let suffix = 2;
    while (usedNames.has(name)) {
      name = `${rawName}${suffix++}`;
    }
    usedNames.add(name);
    const compId = `comp-${name.toLowerCase()}`;
    const instId = `${compId}-inst-1`;
    const { slots, instanceSlotValues } = extractSlotsAndDiffs(lm, [lm]);

    const lmIds = new Set<string>();
    collectNodeIds(lm, lmIds);
    const compStates = stateDeltas.filter((sd) => lmIds.has(sd.nodeId));
    nodeToComponentInstance[lm.id] = { componentId: compId, instanceId: instId };

    components.push({
      id: compId,
      name,
      structuralHash: annotations.get(lm.id)?.hash ?? sha1Short(lm.id),
      similarityThreshold: 1,
      instanceCount: 1,
      isRepeated: false,
      canonicalNode: lm,
      slots,
      instances: [
        {
          id: instId,
          componentId: compId,
          rootNodeId: lm.id,
          rect: lm.rect,
          slotValues: instanceSlotValues[0]?.values ?? {},
          presentOptionalSlots: instanceSlotValues[0]?.presentOptional ?? [],
        },
      ],
      interactionStates: compStates,
      semanticCategory: category,
    });
  });

  return {
    components,
    nodeToComponentInstance,
  };
}
