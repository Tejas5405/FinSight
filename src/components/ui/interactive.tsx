import * as React from 'react';
import { cn } from '../../lib/utils';

/**
 * Zero-dependency architectural blueprint & motion primitives inspired by
 * nualt.fr/en, engineered strictly with compositor-only transforms/opacity,
 * IntersectionObserver triggers, and full prefers-reduced-motion compliance.
 */

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function isFinePointer(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(hover: hover) and (pointer: fine)').matches;
}

function useInViewOnce<T extends HTMLElement>(
  immediate = false,
  rootMargin = '0px 0px -36px 0px'
) {
  const ref = React.useRef<T | null>(null);
  const [visible, setVisible] = React.useState<boolean>(() => {
    if (immediate) return true;
    if (typeof window === 'undefined') return true;
    if (prefersReducedMotion()) return true;
    return !('IntersectionObserver' in window);
  });

  React.useEffect(() => {
    if (visible) return;
    const el = ref.current;
    if (!el) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin, threshold: 0.06 }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [visible, rootMargin]);

  return { ref, visible };
}

/* ------------------------------------------------------------------
   Legacy preserved primitives (used across inner workspace cards)
   ------------------------------------------------------------------ */

export interface SpotlightCardProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
}

export const SpotlightCard = React.forwardRef<HTMLDivElement, SpotlightCardProps>(
  ({ className, onPointerMove, onPointerLeave, children, ...props }, ref) => {
    const innerRef = React.useRef<HTMLDivElement | null>(null);

    const setRefs = React.useCallback(
      (node: HTMLDivElement | null) => {
        innerRef.current = node;
        if (typeof ref === 'function') {
          ref(node);
        } else if (ref) {
          ref.current = node;
        }
      },
      [ref]
    );

    const handleMove = React.useCallback(
      (e: React.PointerEvent<HTMLDivElement>) => {
        onPointerMove?.(e);
        const el = innerRef.current;
        if (!el || !isFinePointer() || prefersReducedMotion()) return;
        const rect = el.getBoundingClientRect();
        el.style.setProperty('--spot-x', `${e.clientX - rect.left}px`);
        el.style.setProperty('--spot-y', `${e.clientY - rect.top}px`);
        el.style.setProperty('--spot-opacity', '1');
      },
      [onPointerMove]
    );

    const handleLeave = React.useCallback(
      (e: React.PointerEvent<HTMLDivElement>) => {
        onPointerLeave?.(e);
        const el = innerRef.current;
        if (!el) return;
        el.style.setProperty('--spot-opacity', '0');
      },
      [onPointerLeave]
    );

    return (
      <div
        ref={setRefs}
        onPointerMove={handleMove}
        onPointerLeave={handleLeave}
        className={cn('fs-spotlight-card', className)}
        {...props}
      >
        {children}
      </div>
    );
  }
);
SpotlightCard.displayName = 'SpotlightCard';

export interface TiltFrameProps extends React.HTMLAttributes<HTMLDivElement> {
  maxTiltDeg?: number;
  children: React.ReactNode;
}

export function TiltFrame({
  maxTiltDeg = 2.5,
  className,
  onPointerMove,
  onPointerLeave,
  children,
  ...props
}: TiltFrameProps) {
  const frameRef = React.useRef<HTMLDivElement | null>(null);

  const handleMove = React.useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      onPointerMove?.(e);
      const el = frameRef.current;
      if (!el || !isFinePointer() || prefersReducedMotion()) return;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      const px = (e.clientX - rect.left) / rect.width - 0.5;
      const py = (e.clientY - rect.top) / rect.height - 0.5;
      el.style.setProperty('--tilt-rx', `${(-py * maxTiltDeg * 2).toFixed(2)}deg`);
      el.style.setProperty('--tilt-ry', `${(px * maxTiltDeg * 2).toFixed(2)}deg`);
    },
    [maxTiltDeg, onPointerMove]
  );

  const handleLeave = React.useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      onPointerLeave?.(e);
      const el = frameRef.current;
      if (!el) return;
      el.style.setProperty('--tilt-rx', '0deg');
      el.style.setProperty('--tilt-ry', '0deg');
    },
    [onPointerLeave]
  );

  return (
    <div
      ref={frameRef}
      onPointerMove={handleMove}
      onPointerLeave={handleLeave}
      className={cn('fs-tilt-frame', className)}
      {...props}
    >
      {children}
    </div>
  );
}

export interface RevealProps extends React.HTMLAttributes<HTMLDivElement> {
  delayMs?: number;
  children: React.ReactNode;
}

export function Reveal({ delayMs = 0, className, style, children, ...props }: RevealProps) {
  const { ref, visible } = useInViewOnce<HTMLDivElement>(false);

  return (
    <div
      ref={ref}
      data-visible={visible ? 'true' : 'false'}
      style={delayMs > 0 ? { transitionDelay: `${delayMs}ms`, ...style } : style}
      className={cn('fs-reveal', className)}
      {...props}
    >
      {children}
    </div>
  );
}

/* ------------------------------------------------------------------
   Rolling / Unfolding Display Headline
   ------------------------------------------------------------------ */

export function RollingText({
  lines,
  immediate = false,
  className,
  lineClassName,
  staggerMs = 95,
}: {
  lines: string[];
  immediate?: boolean;
  className?: string;
  lineClassName?: string;
  staggerMs?: number;
}) {
  const { ref, visible } = useInViewOnce<HTMLSpanElement>(immediate);

  return (
    <span ref={ref} className={cn('block', className)}>
      {lines.map((line, i) => (
        <span
          key={`${line}-${i}`}
          data-visible={visible ? 'true' : 'false'}
          className={cn('fs-rolling-line block pb-[0.06em] -mb-[0.06em]', lineClassName)}
        >
          <span style={{ animationDelay: `${i * staggerMs}ms` }}>{line}</span>
        </span>
      ))}
    </span>
  );
}

/* ------------------------------------------------------------------
   Hero Falling Tetris Blueprint Grid (Ivory blocks on Cobalt canvas)
   ------------------------------------------------------------------ */

export type HeroFilterCategory = 'ALL' | 'EC2' | 'EBS' | 'RDS' | 'SNAP' | 'EIP';

export interface HeroTopologyBlock {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  delay: number;
  tone: 'solid' | 'soft' | 'wire' | 'glint';
  category: Exclude<HeroFilterCategory, 'ALL'>;
  rule: string;
  spec: string;
  region: 'us-east-1' | 'us-west-2' | 'eu-west-1';
  savings: string;
  amount: number;
  formula: string;
  signal: string;
}

const REGION_BY_COL = (col: number): HeroTopologyBlock['region'] =>
  col < 4 ? 'us-east-1' : col < 8 ? 'us-west-2' : 'eu-west-1';

const RULE_CATALOG: Record<
  Exclude<HeroFilterCategory, 'ALL'>,
  { rule: string; spec: string; savings: string; amount: number; formula: string; signal: string }[]
> = {
  EC2: [
    {
      rule: 'ec2_idle',
      spec: 'm6i.2xlarge',
      savings: '$280.32/mo',
      amount: 280.32,
      formula: '$0.384/hr × 730h',
      signal: '1.4% avg CPU (14d)',
    },
    {
      rule: 'ec2_stopped_with_volumes',
      spec: 'gp3 · 500 GiB',
      savings: '$40.00/mo',
      amount: 40.0,
      formula: '500 GiB × $0.08/GB',
      signal: 'Stopped 48d · paid disk',
    },
  ],
  EBS: [
    {
      rule: 'ebs_unattached',
      spec: 'io2 · 2,048 GiB',
      savings: '$321.00/mo',
      amount: 321.0,
      formula: '2,048×$0.125 + IOPS',
      signal: 'Detached · 0 IOPS',
    },
    {
      rule: 'ebs_unattached',
      spec: 'gp3 · 1,000 GiB',
      savings: '$80.00/mo',
      amount: 80.0,
      formula: '1,000 GiB × $0.08/GB',
      signal: 'Detached · 19d',
    },
  ],
  RDS: [
    {
      rule: 'rds_idle',
      spec: 'db.r6g.2xlarge',
      savings: '$1,051.20/mo',
      amount: 1051.2,
      formula: '($1.92−$0.48) × 730h',
      signal: '2.8% P95 CPU · ≤1 conn',
    },
  ],
  SNAP: [
    {
      rule: 'snapshot_old',
      spec: '856 GiB · 214d',
      savings: '$42.80/mo',
      amount: 42.8,
      formula: '856 GiB × $0.05/GB',
      signal: 'Source volume deleted',
    },
  ],
  EIP: [
    {
      rule: 'eip_unassociated',
      spec: 'IPv4 · idle 730h',
      savings: '$3.65/mo',
      amount: 3.65,
      formula: '$0.005/hr × 730h',
      signal: 'No ENI association',
    },
  ],
};

function makeHeroBlock(
  id: string,
  x: number,
  y: number,
  w: number,
  h: number,
  delay: number,
  tone: HeroTopologyBlock['tone'],
  category: Exclude<HeroFilterCategory, 'ALL'>,
  variant = 0
): HeroTopologyBlock {
  const list = RULE_CATALOG[category];
  const sample = list[variant % list.length];
  return {
    id,
    x,
    y,
    w,
    h,
    delay,
    tone,
    category,
    region: REGION_BY_COL(x),
    ...sample,
  };
}

// 12 cols x 5 rows balanced architectural skyline (always 100% visible inside frame)
export const HERO_TOPOLOGY_BLOCKS: HeroTopologyBlock[] = [
  // Row 4 (foundation)
  makeHeroBlock('b-rds-1', 0, 4, 2, 1, 40, 'solid', 'RDS', 0),
  makeHeroBlock('b-snap-1', 2, 4, 1, 1, 100, 'soft', 'SNAP', 0),
  makeHeroBlock('b-ebs-1', 3, 4, 1, 1, 150, 'solid', 'EBS', 0),
  makeHeroBlock('b-eip-1', 4, 4, 1, 1, 190, 'wire', 'EIP', 0),
  makeHeroBlock('b-ec2-1', 5, 4, 2, 1, 240, 'solid', 'EC2', 0),
  makeHeroBlock('b-ec2-2', 7, 4, 1, 1, 290, 'soft', 'EC2', 1),
  makeHeroBlock('b-ebs-2', 8, 4, 2, 1, 340, 'glint', 'EBS', 1),
  makeHeroBlock('b-snap-2', 10, 4, 1, 1, 390, 'solid', 'SNAP', 0),
  makeHeroBlock('b-eip-2', 11, 4, 1, 1, 430, 'wire', 'EIP', 0),

  // Row 3
  makeHeroBlock('b-ec2-3', 0, 3, 1, 1, 220, 'soft', 'EC2', 0),
  makeHeroBlock('b-ec2-4', 1, 3, 1, 1, 270, 'solid', 'EC2', 1),
  makeHeroBlock('b-ebs-3', 3, 3, 1, 1, 320, 'solid', 'EBS', 1),
  makeHeroBlock('b-snap-3', 5, 3, 1, 1, 380, 'soft', 'SNAP', 0),
  makeHeroBlock('b-rds-2', 6, 3, 2, 1, 440, 'solid', 'RDS', 0),
  makeHeroBlock('b-ec2-5', 9, 3, 1, 1, 500, 'solid', 'EC2', 0),
  makeHeroBlock('b-ebs-4', 10, 3, 2, 1, 550, 'soft', 'EBS', 0),

  // Row 2
  makeHeroBlock('b-eip-3', 0, 2, 1, 1, 460, 'wire', 'EIP', 0),
  makeHeroBlock('b-snap-4', 2, 2, 1, 1, 520, 'solid', 'SNAP', 0),
  makeHeroBlock('b-ec2-6', 4, 2, 1, 1, 580, 'glint', 'EC2', 0),
  makeHeroBlock('b-ebs-5', 7, 2, 1, 1, 640, 'solid', 'EBS', 1),
  makeHeroBlock('b-eip-4', 9, 2, 1, 1, 700, 'wire', 'EIP', 0),
  makeHeroBlock('b-ec2-7', 11, 2, 1, 1, 740, 'solid', 'EC2', 1),

  // Row 1 (upper skyline)
  makeHeroBlock('b-ebs-6', 1, 1, 1, 1, 680, 'soft', 'EBS', 1),
  makeHeroBlock('b-snap-5', 5, 1, 1, 1, 740, 'wire', 'SNAP', 0),
  makeHeroBlock('b-ec2-8', 8, 1, 1, 1, 800, 'solid', 'EC2', 0),
  makeHeroBlock('b-eip-5', 11, 1, 1, 1, 860, 'wire', 'EIP', 0),
];

export const HERO_FILTER_CATEGORIES: HeroFilterCategory[] = ['ALL', 'EC2', 'EBS', 'RDS', 'SNAP', 'EIP'];

export function summarizeHeroTopology(category: HeroFilterCategory) {
  const matching =
    category === 'ALL'
      ? HERO_TOPOLOGY_BLOCKS
      : HERO_TOPOLOGY_BLOCKS.filter((b) => b.category === category);
  const totalSavings = matching.reduce((acc, b) => acc + b.amount, 0);
  return {
    count: matching.length,
    totalSavings,
    regions: Array.from(new Set(matching.map((b) => b.region))).length,
  };
}

export function getHeroCategoryBreakdown() {
  const categories: Array<Exclude<HeroFilterCategory, 'ALL'>> = ['RDS', 'EBS', 'EC2', 'SNAP', 'EIP'];
  const total = HERO_TOPOLOGY_BLOCKS.reduce((sum, b) => sum + b.amount, 0);
  return categories
    .map((cat) => {
      const matching = HERO_TOPOLOGY_BLOCKS.filter((b) => b.category === cat);
      const amount = matching.reduce((sum, b) => sum + b.amount, 0);
      return {
        category: cat,
        count: matching.length,
        amount,
        share: total > 0 ? (amount / total) * 100 : 0,
      };
    })
    .sort((a, b) => b.amount - a.amount);
}

/* ------------------------------------------------------------------
   2.5D Isometric Region Islands Geometry (3x3 floating AWS slabs)
   ------------------------------------------------------------------ */

interface IsoTowerSpec {
  blockId: string;
  region: HeroTopologyBlock['region'];
  col: number; // 0..2
  row: number; // 0..2
  height: number; // scaled to cost severity
}

interface IsoIslandConfig {
  region: HeroTopologyBlock['region'];
  label: string;
  sublabel: string;
  originX: number; // top vertex X of the 3x3 slab
  originY: number; // top vertex Y of the 3x3 slab
  slabDepth: number;
}

const ISO_TW = 44; // half-width of one isometric grid cell
const ISO_TH = 22; // half-height of one isometric grid cell

const ISO_ISLANDS: IsoIslandConfig[] = [
  { region: 'us-east-1', label: 'US-EAST-1', sublabel: 'PRIMARY · 9 NODES', originX: 235, originY: 256, slabDepth: 16 },
  { region: 'us-west-2', label: 'US-WEST-2', sublabel: 'CORE DB · 8 NODES', originX: 560, originY: 218, slabDepth: 20 },
  { region: 'eu-west-1', label: 'EU-WEST-1', sublabel: 'EDGE · 9 NODES', originX: 885, originY: 264, slabDepth: 16 },
];

const ISO_TOWERS: IsoTowerSpec[] = [
  // US-EAST-1 (9 blocks)
  { blockId: 'b-eip-3', region: 'us-east-1', col: 0, row: 0, height: 14 },
  { blockId: 'b-ebs-6', region: 'us-east-1', col: 1, row: 0, height: 48 },
  { blockId: 'b-snap-4', region: 'us-east-1', col: 2, row: 0, height: 28 },
  { blockId: 'b-ec2-3', region: 'us-east-1', col: 0, row: 1, height: 68 },
  { blockId: 'b-rds-1', region: 'us-east-1', col: 1, row: 1, height: 122 },
  { blockId: 'b-ebs-3', region: 'us-east-1', col: 2, row: 1, height: 54 },
  { blockId: 'b-ec2-4', region: 'us-east-1', col: 0, row: 2, height: 34 },
  { blockId: 'b-snap-1', region: 'us-east-1', col: 1, row: 2, height: 24 },
  { blockId: 'b-ebs-1', region: 'us-east-1', col: 2, row: 2, height: 78 },

  // US-WEST-2 (8 blocks)
  { blockId: 'b-snap-5', region: 'us-west-2', col: 0, row: 0, height: 24 },
  { blockId: 'b-ec2-6', region: 'us-west-2', col: 1, row: 0, height: 72 },
  { blockId: 'b-ebs-5', region: 'us-west-2', col: 2, row: 0, height: 46 },
  { blockId: 'b-snap-3', region: 'us-west-2', col: 0, row: 1, height: 28 },
  { blockId: 'b-rds-2', region: 'us-west-2', col: 1, row: 1, height: 138 },
  { blockId: 'b-ec2-2', region: 'us-west-2', col: 2, row: 1, height: 36 },
  { blockId: 'b-eip-1', region: 'us-west-2', col: 0, row: 2, height: 14 },
  { blockId: 'b-ec2-1', region: 'us-west-2', col: 1, row: 2, height: 78 },

  // EU-WEST-1 (9 blocks)
  { blockId: 'b-ec2-8', region: 'eu-west-1', col: 0, row: 0, height: 74 },
  { blockId: 'b-eip-4', region: 'eu-west-1', col: 1, row: 0, height: 14 },
  { blockId: 'b-ec2-7', region: 'eu-west-1', col: 2, row: 0, height: 38 },
  { blockId: 'b-ebs-2', region: 'eu-west-1', col: 0, row: 1, height: 52 },
  { blockId: 'b-ec2-5', region: 'eu-west-1', col: 1, row: 1, height: 84 },
  { blockId: 'b-ebs-4', region: 'eu-west-1', col: 2, row: 1, height: 96 },
  { blockId: 'b-snap-2', region: 'eu-west-1', col: 0, row: 2, height: 28 },
  { blockId: 'b-eip-2', region: 'eu-west-1', col: 1, row: 2, height: 14 },
  { blockId: 'b-eip-5', region: 'eu-west-1', col: 2, row: 2, height: 14 },
];

function islandPoint(island: IsoIslandConfig, u: number, v: number, z = 0) {
  return {
    x: island.originX + (u - v) * ISO_TW,
    y: island.originY + (u + v) * ISO_TH - z,
  };
}

function diamondPath(cx: number, cy: number, hw: number, hh: number) {
  return `M ${cx} ${cy - hh} L ${cx + hw} ${cy} L ${cx} ${cy + hh} L ${cx - hw} ${cy} Z`;
}

export interface TetrisGridCanvasProps {
  className?: string;
  activeCategory?: HeroFilterCategory;
  onCategoryChange?: (category: HeroFilterCategory) => void;
  onActiveBlockChange?: (block: HeroTopologyBlock | null) => void;
  replayKey?: number;
}

export function TetrisGridCanvas({
  className,
  activeCategory = 'ALL',
  onCategoryChange,
  onActiveBlockChange,
  replayKey = 0,
}: TetrisGridCanvasProps) {
  const { ref, visible } = useInViewOnce<HTMLDivElement>(true);
  const [hoveredId, setHoveredId] = React.useState<string | null>(null);
  const [pinnedId, setPinnedId] = React.useState<string | null>(null);

  const activeId = hoveredId ?? pinnedId;
  const activeBlock = React.useMemo(
    () => (activeId ? HERO_TOPOLOGY_BLOCKS.find((b) => b.id === activeId) ?? null : null),
    [activeId]
  );

  React.useEffect(() => {
    onActiveBlockChange?.(activeBlock);
  }, [activeBlock, onActiveBlockChange]);

  const handlePointerMove = React.useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const el = ref.current;
    if (!el || !isFinePointer() || prefersReducedMotion()) return;
    const rect = el.getBoundingClientRect();
    el.style.setProperty('--cx', `${(e.clientX - rect.left).toFixed(1)}px`);
    el.style.setProperty('--cy', `${(e.clientY - rect.top).toFixed(1)}px`);
    el.style.setProperty('--c-opacity', '1');
  }, [ref]);

  const handlePointerLeave = React.useCallback(() => {
    setHoveredId(null);
    const el = ref.current;
    if (el) el.style.setProperty('--c-opacity', '0');
  }, [ref]);

  const blockMap = React.useMemo(() => {
    const map = new Map<string, HeroTopologyBlock>();
    HERO_TOPOLOGY_BLOCKS.forEach((b) => map.set(b.id, b));
    return map;
  }, []);

  const isHighlighted = (b: HeroTopologyBlock) => {
    if (activeBlock) {
      return b.id === activeBlock.id || b.category === activeBlock.category;
    }
    if (activeCategory !== 'ALL') {
      return b.category === activeCategory;
    }
    return true;
  };

  // Compute callout anchor for active block, active category top node, or flagship RDS anomaly
  const activeIsoCallout = React.useMemo(() => {
    const categoryTopId =
      activeCategory === 'ALL'
        ? 'b-rds-2'
        : HERO_TOPOLOGY_BLOCKS.filter((b) => b.category === activeCategory).sort(
            (a, b) => b.amount - a.amount
          )[0]?.id ?? 'b-rds-2';
    const targetId = activeBlock?.id ?? categoryTopId;
    const spec = ISO_TOWERS.find((t) => t.blockId === targetId);
    const block = blockMap.get(targetId);
    if (!spec || !block) return null;
    const island = ISO_ISLANDS.find((isl) => isl.region === spec.region);
    if (!island) return null;
    const roof = islandPoint(island, spec.col + 0.5, spec.row + 0.5, spec.height);
    const cardW = 212;
    const isRightSide = roof.x > 660;
    const liftOffset = activeBlock ? 16 : activeCategory !== 'ALL' ? 6 : 2;
    return {
      block,
      spec,
      roofX: roof.x,
      roofY: roof.y - liftOffset,
      cardX: isRightSide ? roof.x - (cardW + 24) : roof.x + 26,
      cardY: Math.max(20, roof.y - 72),
      cardW,
      pinned: !!pinnedId && pinnedId === block.id,
      isAuto: !activeBlock,
      isFilteredTop: !activeBlock && activeCategory !== 'ALL',
    };
  }, [activeBlock, activeCategory, blockMap, pinnedId]);

  const reduceMotion = typeof window !== 'undefined' && prefersReducedMotion();

  return (
    <div
      ref={ref}
      role="region"
      aria-label="Interactive AWS waste topology isometric blueprint diorama"
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className={cn(
        'fs-hero-canvas fs-grid-pattern relative h-full w-full overflow-hidden select-none flex flex-col justify-between',
        className
      )}
    >
      {/* Pointer-tracking drafting crosshairs (0 React re-renders) */}
      <div
        aria-hidden="true"
        className="fs-hero-crosshair-x absolute left-0 right-0 top-0 h-px bg-[#F4F2E8]/24 z-10"
      />
      <div
        aria-hidden="true"
        className="fs-hero-crosshair-y absolute top-0 bottom-0 left-0 w-px bg-[#F4F2E8]/24 z-10"
      />

      {/* Subtle architectural radar scanline beam */}
      <div
        aria-hidden="true"
        className="fs-hero-scan-beam pointer-events-none absolute inset-y-0 left-0 w-24 z-10 bg-gradient-to-r from-transparent via-[#F4F2E8]/8 to-[#F4F2E8]/24 border-r border-[#F4F2E8]/35"
      />

      {/* Top Interactive Control Chrome: Title + Category Filter */}
      <div className="relative z-20 flex flex-wrap items-center justify-between gap-2 px-4 pt-3.5 sm:px-6 sm:pt-4">
        <div className="inline-flex items-center gap-2 bg-[#042E66]/82 dark:bg-[#061529]/80 border border-[#F4F2E8]/24 px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.13em] text-[#F4F2E8]/92">
          <span>FIG. 01 — ISOMETRIC COST TOPOLOGY</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Rule category filter */}
          {onCategoryChange && (
            <div
              role="tablist"
              aria-label="Filter topology by AWS waste category"
              className="flex flex-wrap items-center border border-[#F4F2E8]/32 bg-[#042E66]/82 dark:bg-[#061529]/82"
            >
              {HERO_FILTER_CATEGORIES.map((cat, idx) => {
                const selected = activeCategory === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => {
                      setPinnedId(null);
                      onCategoryChange(cat);
                    }}
                    className={cn(
                      'px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.08em] transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[#F4F2E8]',
                      idx > 0 && 'border-l border-[#F4F2E8]/25',
                      selected
                        ? 'bg-[#F4F2E8] text-[#0755B5] font-semibold'
                        : 'text-[#F4F2E8]/80 hover:bg-[#F4F2E8]/14 hover:text-[#F4F2E8]'
                    )}
                  >
                    {cat}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Main Interactive Blueprint Visualization Surface */}
      <div className="relative z-10 flex-1 flex items-center justify-center px-2 sm:px-3 py-1 min-h-[290px] sm:min-h-[360px]">
        <svg
            key={`iso-${replayKey}`}
            viewBox="0 0 1120 460"
            preserveAspectRatio="xMidYMid meet"
            className="w-full h-full max-h-[430px] block"
          >
            <defs>
              {/* Soft cobalt ambient shadow under floating region slabs */}
              <linearGradient id="fs-iso-slab-top" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="rgba(244, 242, 232, 0.16)" />
                <stop offset="100%" stopColor="rgba(244, 242, 232, 0.05)" />
              </linearGradient>
              <linearGradient id="fs-tower-left" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#E4E0D0" />
                <stop offset="100%" stopColor="#BFC4D1" />
              </linearGradient>
              <linearGradient id="fs-tower-right" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#C4C7D2" />
                <stop offset="100%" stopColor="#8CA4C8" />
              </linearGradient>
              <linearGradient id="fs-tower-soft-top" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="rgba(244, 242, 232, 0.62)" />
                <stop offset="100%" stopColor="rgba(244, 242, 232, 0.34)" />
              </linearGradient>
              <linearGradient id="fs-tower-left-active" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#F4F2E8" />
                <stop offset="100%" stopColor="#D6E4F7" />
              </linearGradient>
              <linearGradient id="fs-tower-right-active" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#DCE8F9" />
                <stop offset="100%" stopColor="#9BC0EE" />
              </linearGradient>
            </defs>

            {/* Subtle background horizon drafting rings & axis ticks */}
            <g pointerEvents="none" opacity="0.22">
              <line x1="20" y1="296" x2="1100" y2="296" stroke="#F4F2E8" strokeDasharray="3 7" />
              <line x1="560" y1="16" x2="560" y2="444" stroke="#F4F2E8" strokeDasharray="3 7" />
            </g>

            {/* Animated Inter-Region Conduit Bridges + Traveling Ivory Packets */}
            <g pointerEvents="none">
              {/* Bridge 1: US-EAST-1 -> US-WEST-2 */}
              <path
                id="fs-bridge-1"
                d="M 358 318 L 395 318 L 395 284 L 434 284"
                fill="none"
                stroke="#F4F2E8"
                strokeOpacity="0.58"
                strokeWidth="1.8"
                className="fs-dep-link"
              />
              {/* Bridge 2: US-WEST-2 -> EU-WEST-1 */}
              <path
                id="fs-bridge-2"
                d="M 686 284 L 725 284 L 725 326 L 762 326"
                fill="none"
                stroke="#F4F2E8"
                strokeOpacity="0.58"
                strokeWidth="1.8"
                className="fs-dep-link"
              />
              {/* Long arc telemetry trace over top */}
              <path
                d="M 235 424 L 235 442 L 885 442 L 885 432"
                fill="none"
                stroke="#F4F2E8"
                strokeOpacity="0.26"
                strokeWidth="1.2"
                strokeDasharray="4 6"
              />
              {!reduceMotion && (
                <>
                  <rect width="6" height="6" fill="#F4F2E8" x="-3" y="-3">
                    <animateMotion dur="2.8s" repeatCount="indefinite" path="M 358 318 L 395 318 L 395 284 L 434 284" />
                  </rect>
                  <rect width="6" height="6" fill="#F4F2E8" x="-3" y="-3">
                    <animateMotion dur="3.1s" repeatCount="indefinite" begin="0.8s" path="M 686 284 L 725 284 L 725 326 L 762 326" />
                  </rect>
                </>
              )}
            </g>

            {/* Three Floating 3x3 Isometric AWS Region Islands */}
            {ISO_ISLANDS.map((island) => {
              const pTop = islandPoint(island, 0, 0);
              const pRight = islandPoint(island, 3, 0);
              const pBottom = islandPoint(island, 3, 3);
              const pLeft = islandPoint(island, 0, 3);
              const d = island.slabDepth;

              const slabTop = `M ${pTop.x} ${pTop.y} L ${pRight.x} ${pRight.y} L ${pBottom.x} ${pBottom.y} L ${pLeft.x} ${pLeft.y} Z`;
              const slabLeft = `M ${pLeft.x} ${pLeft.y} L ${pBottom.x} ${pBottom.y} L ${pBottom.x} ${pBottom.y + d} L ${pLeft.x} ${pLeft.y + d} Z`;
              const slabRight = `M ${pRight.x} ${pRight.y} L ${pBottom.x} ${pBottom.y} L ${pBottom.x} ${pBottom.y + d} L ${pRight.x} ${pRight.y + d} Z`;
              const shadowPath = `M ${pTop.x} ${pTop.y + d + 16} L ${pRight.x + 8} ${pRight.y + d + 16} L ${pBottom.x} ${pBottom.y + d + 20} L ${pLeft.x - 8} ${pLeft.y + d + 16} Z`;

              const regionTowers = ISO_TOWERS.filter((t) => t.region === island.region).sort(
                (a, b) => a.row + a.col - (b.row + b.col)
              );

              return (
                <g key={island.region}>
                  {/* Cast floating island shadow */}
                  <path d={shadowPath} fill="rgba(2, 18, 44, 0.34)" pointerEvents="none" />

                  {/* Extruded slab base */}
                  <path d={slabLeft} fill="rgba(4, 34, 78, 0.72)" stroke="rgba(244, 242, 232, 0.38)" strokeWidth="1.2" />
                  <path d={slabRight} fill="rgba(3, 25, 60, 0.85)" stroke="rgba(244, 242, 232, 0.30)" strokeWidth="1.2" />
                  <path d={slabTop} fill="url(#fs-iso-slab-top)" stroke="rgba(244, 242, 232, 0.62)" strokeWidth="1.4" />

                  {/* Crisp internal 3x3 isometric drafting grid */}
                  {[1, 2].map((line) => {
                    const a1 = islandPoint(island, line, 0);
                    const a2 = islandPoint(island, line, 3);
                    const b1 = islandPoint(island, 0, line);
                    const b2 = islandPoint(island, 3, line);
                    return (
                      <g key={line} pointerEvents="none" stroke="rgba(244, 242, 232, 0.24)" strokeWidth="1">
                        <line x1={a1.x} y1={a1.y} x2={a2.x} y2={a2.y} />
                        <line x1={b1.x} y1={b1.y} x2={b2.x} y2={b2.y} />
                      </g>
                    );
                  })}

                  {/* Region Plaque Label under front slab edge */}
                  <g pointerEvents="none">
                    <text
                      x={pBottom.x}
                      y={pBottom.y + d + 24}
                      textAnchor="middle"
                      fill="#F4F2E8"
                      fontSize="11"
                      fontWeight="600"
                      fontFamily="IBM Plex Mono, monospace"
                      letterSpacing="1.6"
                    >
                      {island.label}
                    </text>
                    <text
                      x={pBottom.x}
                      y={pBottom.y + d + 37}
                      textAnchor="middle"
                      fill="rgba(244, 242, 232, 0.56)"
                      fontSize="8.5"
                      fontFamily="IBM Plex Mono, monospace"
                      letterSpacing="1.1"
                    >
                      {island.sublabel}
                    </text>
                  </g>

                  {/* Painter-sorted 2.5D Cost Towers */}
                  {regionTowers.map((tower) => {
                    const b = blockMap.get(tower.blockId);
                    if (!b) return null;
                    const isSelected = activeBlock?.id === b.id;
                    const isMatch = isHighlighted(b);
                    const isSolid = b.tone === 'solid' || b.tone === 'glint';
                    const isRds = b.category === 'RDS';
                    const isEip = b.category === 'EIP';
                    const isHighImpact = b.amount >= 300;

                    const centerBase = islandPoint(island, tower.col + 0.5, tower.row + 0.5, 0);
                    const hw = ISO_TW * 0.72;
                    const hh = ISO_TH * 0.72;
                    const h = tower.height;
                    const topY = centerBase.y - h;

                    const liftY = isSelected ? -14 : activeCategory !== 'ALL' && isMatch ? -6 : 0;

                    const topFace = diamondPath(centerBase.x, topY, hw, hh);
                    const leftFace = `M ${centerBase.x - hw} ${topY} L ${centerBase.x} ${topY + hh} L ${centerBase.x} ${centerBase.y + hh} L ${centerBase.x - hw} ${centerBase.y} Z`;
                    const rightFace = `M ${centerBase.x + hw} ${topY} L ${centerBase.x} ${topY + hh} L ${centerBase.x} ${centerBase.y + hh} L ${centerBase.x + hw} ${centerBase.y} Z`;
                    const baseFootprint = diamondPath(centerBase.x, centerBase.y, hw * 1.06, hh * 1.06);

                    return (
                      <g
                        key={b.id}
                        data-active={visible ? 'true' : 'false'}
                        data-rule={b.rule}
                        data-category={b.category}
                        className="fs-iso-tower cursor-pointer"
                        style={{ animationDelay: `${b.delay * 0.85}ms` }}
                        onMouseEnter={() => setHoveredId(b.id)}
                        onClick={() => setPinnedId((prev) => (prev === b.id ? null : b.id))}
                      >
                        {/* Ground shadow / pulsing radar beacon on floor tile */}
                        <path
                          d={baseFootprint}
                          fill={isSelected ? 'rgba(244, 242, 232, 0.25)' : 'rgba(2, 18, 44, 0.28)'}
                          stroke={isSelected ? '#F4F2E8' : isEip && isMatch ? 'rgba(244, 242, 232, 0.72)' : 'none'}
                          strokeWidth="1.2"
                          className="transition-opacity duration-200"
                          style={{ opacity: isMatch ? 1 : 0.16 }}
                        />

                        {/* Elevated Extruded Tower */}
                        <g
                          className="fs-iso-tower-lift"
                          style={{
                            transform: `translate3d(0, ${liftY}px, 0)`,
                            opacity: isMatch ? 1 : 0.18,
                          }}
                        >
                          {/* Shaded Left Face */}
                          <path
                            d={leftFace}
                            fill={
                              isSelected
                                ? 'url(#fs-tower-left-active)'
                                : isSolid
                                ? 'url(#fs-tower-left)'
                                : 'rgba(244, 242, 232, 0.22)'
                            }
                            stroke={isSelected ? '#F4F2E8' : 'rgba(244, 242, 232, 0.55)'}
                            strokeWidth={isSelected ? '1.6' : '0.9'}
                          />
                          {/* Deeper Right Face */}
                          <path
                            d={rightFace}
                            fill={
                              isSelected
                                ? 'url(#fs-tower-right-active)'
                                : isSolid
                                ? 'url(#fs-tower-right)'
                                : 'rgba(244, 242, 232, 0.12)'
                            }
                            stroke={isSelected ? '#F4F2E8' : 'rgba(244, 242, 232, 0.48)'}
                            strokeWidth={isSelected ? '1.6' : '0.9'}
                          />
                          {/* Bright Architectural Roof */}
                          <path
                            d={topFace}
                            fill={
                              isSelected
                                ? '#FFFFFF'
                                : isSolid
                                ? '#F4F2E8'
                                : isEip
                                ? 'rgba(244, 242, 232, 0.22)'
                                : 'url(#fs-tower-soft-top)'
                            }
                            stroke={isSelected ? '#0755B5' : isSolid ? '#F4F2E8' : 'rgba(244, 242, 232, 0.78)'}
                            strokeWidth={isSelected ? '2' : '1.1'}
                          />

                          {/* Bespoke architectural bands on tall towers */}
                          {isRds && (
                            <g pointerEvents="none" stroke="rgba(7, 85, 181, 0.45)" strokeWidth="1.2">
                              {[0.25, 0.5, 0.75].map((pct) => {
                                const by = topY + h * pct;
                                return (
                                  <path
                                    key={pct}
                                    d={`M ${centerBase.x - hw} ${by} L ${centerBase.x} ${by + hh} L ${centerBase.x + hw} ${by}`}
                                    fill="none"
                                  />
                                );
                              })}
                            </g>
                          )}

                          {b.category === 'EBS' && h >= 44 && (
                            <g pointerEvents="none" stroke="rgba(7, 85, 181, 0.36)" strokeWidth="1.2">
                              <line x1={centerBase.x - hw * 0.7} y1={topY + h - 8} x2={centerBase.x - hw * 0.2} y2={topY + hh + 6} />
                              <line x1={centerBase.x - hw * 0.4} y1={topY + h + 2} x2={centerBase.x - hw * 0.05} y2={topY + hh + 14} />
                            </g>
                          )}

                          {b.category === 'EC2' && h >= 40 && (
                            <rect
                              x={centerBase.x - 4}
                              y={topY - 3}
                              width="8"
                              height="5"
                              fill="#0755B5"
                              pointerEvents="none"
                            />
                          )}

                          {/* Tiny crisp beacon ring on high-cost anomalies ($300+/mo) */}
                          {(isHighImpact || isSelected) && (
                            <g pointerEvents="none">
                              <circle
                                cx={centerBase.x}
                                cy={topY}
                                r={isSelected ? 5 : 3.5}
                                fill="#0755B5"
                                stroke="#F4F2E8"
                                strokeWidth="1.4"
                              />
                              {!reduceMotion && (isSelected || b.id === 'b-rds-2') && (
                                <circle
                                  cx={centerBase.x}
                                  cy={topY}
                                  r="6"
                                  fill="none"
                                  stroke="#F4F2E8"
                                  strokeWidth="1.2"
                                  className="fs-beacon-ring"
                                />
                              )}
                            </g>
                          )}
                        </g>
                      </g>
                    );
                  })}
                </g>
              );
            })}

            {/* Dynamic Floating Callout Card anchored to hovered/pinned OR top matching anomaly */}
            {activeIsoCallout && (
              <g pointerEvents="none">
                <line
                  x1={activeIsoCallout.roofX}
                  y1={activeIsoCallout.roofY}
                  x2={activeIsoCallout.cardX + (activeIsoCallout.cardX < activeIsoCallout.roofX ? activeIsoCallout.cardW : 0)}
                  y2={activeIsoCallout.cardY + 28}
                  stroke="#F4F2E8"
                  strokeWidth="1.25"
                  strokeDasharray="3 3"
                />
                <rect
                  x={activeIsoCallout.roofX - 3}
                  y={activeIsoCallout.roofY - 3}
                  width="6"
                  height="6"
                  fill="#F4F2E8"
                />
                <g transform={`translate(${activeIsoCallout.cardX}, ${activeIsoCallout.cardY})`}>
                  <rect
                    width={activeIsoCallout.cardW}
                    height="58"
                    fill="rgba(4, 34, 78, 0.94)"
                    stroke="#F4F2E8"
                    strokeWidth="1.25"
                  />
                  <rect x="0" y="0" width="4" height="58" fill="#F4F2E8" />
                  <text
                    x="13"
                    y="19"
                    fill="rgba(244, 242, 232, 0.72)"
                    fontSize="8.5"
                    fontFamily="IBM Plex Mono, monospace"
                    letterSpacing="0.9"
                  >
                    {activeIsoCallout.pinned
                      ? 'PINNED · '
                      : activeIsoCallout.isFilteredTop
                      ? `TOP ${activeCategory} · `
                      : activeIsoCallout.isAuto
                      ? 'TOP ANOMALY · '
                      : ''}
                    {activeIsoCallout.block.region.toUpperCase()}
                  </text>
                  <text
                    x="13"
                    y="35"
                    fill="#F4F2E8"
                    fontSize="11"
                    fontWeight="600"
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    {activeIsoCallout.block.rule}
                  </text>
                  <text
                    x="13"
                    y="49"
                    fill="#F4F2E8"
                    fontSize="9.5"
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    {activeIsoCallout.block.savings} · {activeIsoCallout.block.spec}
                  </text>
                </g>
              </g>
            )}
        </svg>
      </div>

      {/* Bottom Status & Live Inspection HUD Bar */}
      <div className="relative z-20 flex flex-wrap items-center justify-between gap-2 border-t border-[#F4F2E8]/22 bg-[#042E66]/78 dark:bg-[#061529]/78 px-4 py-2 sm:px-6 font-mono text-[11px] text-[#F4F2E8] tabular-nums">
        <div aria-live="polite" className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 min-w-0">
          {activeBlock ? (
            <>
              <span className="inline-block h-1.5 w-1.5 bg-[#F4F2E8]" aria-hidden="true" />
              <span className="font-semibold">{activeBlock.rule}</span>
              <span className="text-[#F4F2E8]/45">·</span>
              <span>{activeBlock.spec}</span>
              <span className="text-[#F4F2E8]/45 hidden sm:inline">·</span>
              <span className="hidden sm:inline text-[#F4F2E8]/85">{activeBlock.signal}</span>
              <span className="text-[#F4F2E8]/45">·</span>
              <span className="font-semibold">{activeBlock.savings}</span>
              {pinnedId && (
                <button
                  type="button"
                  onClick={() => setPinnedId(null)}
                  className="ml-1 border border-[#F4F2E8]/45 px-1.5 py-0.5 text-[9px] uppercase tracking-wider hover:bg-[#F4F2E8] hover:text-[#0755B5] cursor-pointer"
                >
                  Unpin
                </button>
              )}
            </>
          ) : (
            <span className="text-[#F4F2E8]/80">
              Tower height = est. monthly waste · Hover or click any node to inspect
            </span>
          )}
        </div>

        <span className="hidden md:inline text-[10px] uppercase tracking-[0.12em] text-[#F4F2E8]/62">
          {activeCategory === 'ALL' ? 'SCALE 1:250 · 3 REGIONS' : `${activeCategory} ISOLATED`}
        </span>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------
   Animated Deterministic Currency Counter (respects reduced motion)
   ------------------------------------------------------------------ */

const USD_FORMATTER = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function AnimatedCurrency({
  value,
  durationMs = 380,
  className,
}: {
  value: number;
  durationMs?: number;
  className?: string;
}) {
  const [displayValue, setDisplayValue] = React.useState(value);
  const previousRef = React.useRef(value);

  React.useEffect(() => {
    const startVal = previousRef.current;
    const endVal = value;
    if (startVal === endVal) return;

    if (prefersReducedMotion()) {
      previousRef.current = endVal;
      setDisplayValue(endVal);
      return;
    }

    let rafId = 0;
    const startTime = performance.now();

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      // Cubic ease-out for crisp financial settling
      const eased = 1 - Math.pow(1 - progress, 3);
      const current = startVal + (endVal - startVal) * eased;
      setDisplayValue(current);

      if (progress < 1) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        previousRef.current = endVal;
        setDisplayValue(endVal);
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      previousRef.current = endVal;
    };
  }, [value, durationMs]);

  return (
    <span className={cn('tabular-nums', className)}>
      {USD_FORMATTER.format(displayValue)}
    </span>
  );
}

/* ------------------------------------------------------------------
   Pixel Diagonal Arrow (signature nualt CTA accent)
   ------------------------------------------------------------------ */

export function PixelArrow({
  className,
  color = 'currentColor',
}: {
  className?: string;
  color?: string;
}) {
  // 7x7 dot-matrix northeast arrow
  const pixels: [number, number][] = [
    [2, 0], [3, 0], [4, 0], [5, 0], [6, 0],
    [6, 1], [5, 1],
    [4, 2], [6, 2],
    [3, 3], [6, 3],
    [2, 4], [6, 4],
    [1, 5],
    [0, 6],
  ];

  return (
    <svg
      viewBox="0 0 7 7"
      fill="none"
      aria-hidden="true"
      className={cn('h-4 w-4 shrink-0 fs-pixel-arrow-animate', className)}
    >
      {pixels.map(([x, y]) => (
        <rect key={`${x}-${y}`} x={x} y={y} width="0.88" height="0.88" fill={color} />
      ))}
    </svg>
  );
}

/* ------------------------------------------------------------------
   Interactive 2.5D Isometric Pipeline Stack (Cobalt Capabilities)
   ------------------------------------------------------------------ */

export interface IsometricLayerMeta {
  index: string;
  title: string;
  tag: string;
  metric: string;
}

const DEFAULT_LAYER_META: IsometricLayerMeta[] = [
  { index: '01', title: 'Cost Intelligence', tag: 'COST EXPLORER', metric: '7d / 30d / 90d delta' },
  { index: '02', title: 'Waste Detection Rules', tag: '6 SCANNERS', metric: 'Deterministic rule set' },
  { index: '03', title: 'CloudWatch Telemetry Proof', tag: '14-DAY WINDOW', metric: 'Null-safe evidence' },
  { index: '04', title: 'Deterministic Savings Math', tag: '730H BASIS', metric: 'Pure catalog formulas' },
  { index: '05', title: 'Bounded AI Explanations', tag: 'READ-ONLY BRIEF', metric: 'No dollar mutation' },
  { index: '06', title: 'Human-Gated Remediation', tag: 'ZERO AUTO-WRITES', metric: 'CLI & Terraform diff' },
];

function stackIsoPoint(cx: number, cy: number, u: number, v: number, z = 0) {
  return {
    x: cx + (u - v) * 28,
    y: cy + (u + v) * 11.5 - z,
  };
}

function renderMiniBox(
  cx: number,
  cy: number,
  u: number,
  v: number,
  hw: number,
  hh: number,
  height: number,
  topFill: string,
  leftFill: string,
  rightFill: string,
  stroke: string
) {
  const base = stackIsoPoint(cx, cy, u, v, 0);
  const topY = base.y - height;
  const top = `M ${base.x} ${topY - hh} L ${base.x + hw} ${topY} L ${base.x} ${topY + hh} L ${base.x - hw} ${topY} Z`;
  const left = `M ${base.x - hw} ${topY} L ${base.x} ${topY + hh} L ${base.x} ${base.y + hh} L ${base.x - hw} ${base.y} Z`;
  const right = `M ${base.x + hw} ${topY} L ${base.x} ${topY + hh} L ${base.x} ${base.y + hh} L ${base.x + hw} ${base.y} Z`;
  return (
    <g pointerEvents="none">
      <path d={left} fill={leftFill} stroke={stroke} strokeWidth="0.9" />
      <path d={right} fill={rightFill} stroke={stroke} strokeWidth="0.9" />
      <path d={top} fill={topFill} stroke={stroke} strokeWidth="1" />
    </g>
  );
}

function renderLayerMicroArchitecture(layerIndex: number, cx: number, cy: number, isActive: boolean) {
  const ink = isActive ? '#0755B5' : 'rgba(244,242,232,0.75)';
  const stroke = isActive ? 'rgba(7,85,181,0.55)' : 'rgba(244,242,232,0.45)';
  const topFill = isActive ? '#0A5CC0' : 'rgba(244,242,232,0.42)';
  const leftFill = isActive ? '#07499E' : 'rgba(244,242,232,0.22)';
  const rightFill = isActive ? '#043474' : 'rgba(244,242,232,0.12)';
  const ivoryTop = isActive ? '#FFFFFF' : 'rgba(244,242,232,0.52)';

  if (layerIndex === 0) {
    // 01 Cost Intelligence — stepped 3D isometric spend-variance bars
    const bars: [number, number, number][] = [
      [-1.3, 0.2, 16],
      [-0.5, -0.4, 28],
      [0.3, -0.1, 21],
      [1.1, 0.4, 34],
    ];
    return (
      <g pointerEvents="none">
        {bars.map(([u, v, h], idx) => (
          <React.Fragment key={idx}>
            {renderMiniBox(
              cx,
              cy,
              u,
              v,
              14,
              6,
              h,
              idx === 3 ? '#0755B5' : topFill,
              leftFill,
              rightFill,
              isActive ? '#F4F2E8' : stroke
            )}
          </React.Fragment>
        ))}
      </g>
    );
  }

  if (layerIndex === 1) {
    // 02 Waste Detection Rules — 2x3 matrix of extruded scanner modules
    const slots: [number, number, number][] = [
      [-1.1, -0.6, 10],
      [0, -0.6, 16],
      [1.1, -0.6, 8],
      [-1.1, 0.6, 13],
      [0, 0.6, 20],
      [1.1, 0.6, 12],
    ];
    return (
      <g pointerEvents="none">
        {slots.map(([u, v, h], idx) => (
          <React.Fragment key={idx}>
            {renderMiniBox(cx, cy, u, v, 13, 5.5, h, idx === 4 ? ivoryTop : topFill, leftFill, rightFill, isActive ? '#0755B5' : stroke)}
          </React.Fragment>
        ))}
      </g>
    );
  }

  if (layerIndex === 2) {
    // 03 CloudWatch Telemetry Proof — raised polyline with explicit null-gap dashed span
    const pts = [
      stackIsoPoint(cx, cy, -2.0, 0.3, 10),
      stackIsoPoint(cx, cy, -1.1, -0.1, 20),
      stackIsoPoint(cx, cy, -0.3, 0.1, 14),
    ];
    const ptsAfterGap = [
      stackIsoPoint(cx, cy, 0.6, -0.1, 22),
      stackIsoPoint(cx, cy, 1.5, 0.2, 15),
      stackIsoPoint(cx, cy, 2.2, 0.0, 28),
    ];
    return (
      <g pointerEvents="none">
        {/* Subtle vertical telemetry drop-pins */}
        {[...pts, ...ptsAfterGap].map((p, idx) => (
          <line key={idx} x1={p.x} y1={p.y} x2={p.x} y2={p.y + (idx === 5 ? 28 : 15)} stroke={ink} strokeOpacity="0.28" strokeWidth="1" />
        ))}
        <polyline
          points={pts.map((p) => `${p.x},${p.y}`).join(' ')}
          fill="none"
          stroke={ink}
          strokeWidth={isActive ? '2.4' : '1.4'}
        />
        {/* Null gap explicitly dashed */}
        <line
          x1={pts[2].x}
          y1={pts[2].y}
          x2={ptsAfterGap[0].x}
          y2={ptsAfterGap[0].y}
          stroke={ink}
          strokeWidth="1.5"
          strokeDasharray="3 4"
        />
        <polyline
          points={ptsAfterGap.map((p) => `${p.x},${p.y}`).join(' ')}
          fill="none"
          stroke={ink}
          strokeWidth={isActive ? '2.4' : '1.4'}
        />
        {[pts[1], ptsAfterGap[0], ptsAfterGap[2]].map((p, idx) => (
          <rect key={idx} x={p.x - 3} y={p.y - 3} width="6" height="6" fill={isActive ? '#0755B5' : '#F4F2E8'} stroke={isActive ? '#F4F2E8' : 'none'} strokeWidth="1" />
        ))}
      </g>
    );
  }

  if (layerIndex === 3) {
    // 04 Deterministic Savings Math — precision datum plate + stacked 730h cube
    return (
      <g pointerEvents="none">
        {renderMiniBox(cx, cy, -0.8, 0.2, 22, 9, 12, topFill, leftFill, rightFill, isActive ? '#F4F2E8' : stroke)}
        {renderMiniBox(cx, cy, 0.9, -0.1, 20, 8, 24, '#0755B5', '#064596', '#042D66', isActive ? '#F4F2E8' : stroke)}
        {isActive && (
          <text
            x={stackIsoPoint(cx, cy, 0.9, -0.1, 34).x}
            y={stackIsoPoint(cx, cy, 0.9, -0.1, 34).y}
            textAnchor="middle"
            fill="#0755B5"
            fontSize="9"
            fontWeight="700"
            fontFamily="IBM Plex Mono, monospace"
          >
            730H
          </text>
        )}
      </g>
    );
  }

  if (layerIndex === 4) {
    // 05 Bounded AI Explanations — twin plates separated by a strict read-only guardrail plane
    const gStart = stackIsoPoint(cx, cy, 0, -2.0, 2);
    const gEnd = stackIsoPoint(cx, cy, 0, 2.0, 2);
    return (
      <g pointerEvents="none">
        {renderMiniBox(cx, cy, -1.2, 0.1, 18, 7.5, 14, topFill, leftFill, rightFill, isActive ? '#F4F2E8' : stroke)}
        <line
          x1={gStart.x}
          y1={gStart.y}
          x2={gEnd.x}
          y2={gEnd.y}
          stroke={ink}
          strokeWidth={isActive ? '2' : '1.2'}
          strokeDasharray="4 3"
        />
        {renderMiniBox(cx, cy, 1.2, -0.1, 18, 7.5, 9, ivoryTop, leftFill, rightFill, isActive ? '#0755B5' : stroke)}
      </g>
    );
  }

  // 06 Human-Gated Remediation — raised approval tile with crisp checkmark
  const c = stackIsoPoint(cx, cy, 0, 0, 12);
  return (
    <g pointerEvents="none">
      {renderMiniBox(cx, cy, 0, 0, 30, 12, 12, isActive ? '#0755B5' : topFill, leftFill, rightFill, isActive ? '#F4F2E8' : stroke)}
      <path
        d={`M ${c.x - 10} ${c.y - 1} L ${c.x - 3} ${c.y + 5} L ${c.x + 11} ${c.y - 6}`}
        fill="none"
        stroke="#F4F2E8"
        strokeWidth={isActive ? '2.4' : '1.6'}
        strokeLinecap="square"
      />
    </g>
  );
}

export function IsometricStackVisual({
  activeIndex,
  total = 6,
  layersMeta,
  onSelectLayer,
  className,
}: {
  activeIndex: number;
  total?: number;
  layersMeta?: IsometricLayerMeta[];
  onSelectLayer?: (index: number) => void;
  className?: string;
}) {
  const metaList = layersMeta && layersMeta.length > 0 ? layersMeta : DEFAULT_LAYER_META;
  const reduceMotion = typeof window !== 'undefined' && prefersReducedMotion();

  const cx = 234;
  const hw = 148;
  const hh = 42; // sleek isometric diamond half-height (total face height = 84px)

  // Dynamically exploded vertical positions so the active layer ALWAYS floats
  // in an unobstructed inspection bay with ZERO border overlap from neighboring layers.
  const inactiveStep = 26;
  const gapAboveActive = 114; // > 42 (prev hh) + 7 (prev depth) + 42 (active hh) + clearance
  const gapBelowActive = 78;

  const rawY: number[] = [0];
  for (let i = 1; i < total; i++) {
    let delta = inactiveStep;
    if (i === activeIndex) {
      delta = gapAboveActive;
    } else if (i === activeIndex + 1) {
      delta = gapBelowActive;
    }
    rawY.push(rawY[i - 1] + delta);
  }

  // Center the entire stack cleanly inside the 470px viewBox height
  const totalHeight = rawY[total - 1] + hh * 2 + 16;
  const offsetY = Math.round((470 - totalHeight) / 2) + hh;
  const layerCenterY = rawY.map((y) => y + offsetY);

  // Paint inactive layers first (back-to-front per side), and ALWAYS paint the active
  // layer LAST so no previous layer border, corner, or wireframe can ever cross over it.
  const inactiveBelow = Array.from({ length: total }, (_, i) => i)
    .filter((i) => i > activeIndex)
    .sort((a, b) => b - a);
  const inactiveAbove = Array.from({ length: total }, (_, i) => i)
    .filter((i) => i < activeIndex)
    .sort((a, b) => b - a);
  const renderOrder = [...inactiveBelow, ...inactiveAbove, activeIndex];

  const activeSlabY = layerCenterY[activeIndex] ?? 220;
  const activeMeta = metaList[activeIndex] ?? metaList[0];

  // Spine coordinates for vertical animated data conduit (clear of slab corners)
  const spineTopY = layerCenterY[0] - hh - 8;
  const spineBottomY = layerCenterY[total - 1] + hh + 14;
  const conduitLeftX = 72;
  const conduitRightX = 396;

  // Dynamic floating callout anchor (right side inside 660-wide stage)
  const anchorX = cx + hw;
  const anchorY = activeSlabY;
  const calloutW = 232;
  const calloutH = 70;
  const calloutX = 412;
  const calloutY = Math.min(Math.max(activeSlabY - calloutH / 2, 24), 470 - calloutH - 24);

  return (
    <svg
      viewBox="0 0 660 470"
      fill="none"
      role="group"
      aria-label="Interactive 6-layer FinSight isometric architecture pipeline"
      className={cn('w-full h-auto block select-none', className)}
    >
      <defs>
        <linearGradient id="fs-stack-active-top" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#EAE5D3" />
        </linearGradient>
        <linearGradient id="fs-stack-active-left" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#E4DFCC" />
          <stop offset="100%" stopColor="#BCC5D6" />
        </linearGradient>
        <linearGradient id="fs-stack-active-right" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#CFD7E6" />
          <stop offset="100%" stopColor="#8AA3C9" />
        </linearGradient>
        <linearGradient id="fs-stack-glass-top" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="rgba(244, 242, 232, 0.16)" />
          <stop offset="100%" stopColor="rgba(244, 242, 232, 0.04)" />
        </linearGradient>
        <radialGradient id="fs-stack-glow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="rgba(244, 242, 232, 0.22)" />
          <stop offset="100%" stopColor="rgba(244, 242, 232, 0)" />
        </radialGradient>
      </defs>

      {/* Subtle architectural drafting horizon + elevation guide rail */}
      <g pointerEvents="none" opacity="0.28">
        <line x1={cx} y1="14" x2={cx} y2="452" stroke="#F4F2E8" strokeDasharray="3 7" />
        <line x1="20" y1="234" x2="644" y2="234" stroke="#F4F2E8" strokeDasharray="3 7" />
        <line x1="38" y1="36" x2="38" y2="434" stroke="#F4F2E8" strokeWidth="1" />
        {layerCenterY.map((y, layerIndex) => (
          <line
            key={layerIndex}
            x1="32"
            y1={y}
            x2="44"
            y2={y}
            stroke="#F4F2E8"
            strokeWidth={layerIndex === activeIndex ? '2' : '1'}
            className="fs-iso-layer"
          />
        ))}
      </g>

      {/* Radial studio highlight tracking the active layer vertical elevation */}
      <ellipse
        cx={cx}
        cy={activeSlabY}
        rx="206"
        ry="76"
        fill="url(#fs-stack-glow)"
        className="fs-iso-layer"
        pointerEvents="none"
      />

      {/* Cast ambient floor shadow below bottom layer */}
      <path
        d={`M ${cx} ${layerCenterY[total - 1] + hh + 6} L ${cx + 154} ${layerCenterY[total - 1] + hh + 24} L ${cx} ${layerCenterY[total - 1] + hh + 40} L ${cx - 154} ${layerCenterY[total - 1] + hh + 24} Z`}
        fill="rgba(2, 18, 44, 0.34)"
        pointerEvents="none"
        className="fs-iso-layer"
      />

      {/* Side vertical data-flow conduits connecting the entire 6-layer pipeline */}
      <g pointerEvents="none">
        <path
          id="fs-stack-conduit-l"
          d={`M ${conduitLeftX} ${spineTopY} L ${conduitLeftX} ${spineBottomY}`}
          stroke="rgba(244,242,232,0.32)"
          strokeWidth="1.2"
          className="fs-dep-link"
        />
        <path
          id="fs-stack-conduit-r"
          d={`M ${conduitRightX} ${spineTopY} L ${conduitRightX} ${spineBottomY}`}
          stroke="rgba(244,242,232,0.32)"
          strokeWidth="1.2"
          className="fs-dep-link"
        />
        {!reduceMotion && (
          <>
            <rect width="5" height="5" fill="#F4F2E8" x="-2.5" y="-2.5">
              <animateMotion
                dur="3.6s"
                repeatCount="indefinite"
                path={`M ${conduitLeftX} ${spineTopY} L ${conduitLeftX} ${spineBottomY}`}
              />
            </rect>
            <rect width="5" height="5" fill="#F4F2E8" x="-2.5" y="-2.5">
              <animateMotion
                dur="4.1s"
                repeatCount="indefinite"
                begin="1.2s"
                path={`M ${conduitRightX} ${spineTopY} L ${conduitRightX} ${spineBottomY}`}
              />
            </rect>
          </>
        )}
      </g>

      {/* Painter-sorted extruded layers: inactive stack first, active layer ALWAYS on top */}
      {renderOrder.map((layerIndex) => {
        const isActive = layerIndex === activeIndex;
        const isAboveActive = layerIndex < activeIndex;
        const slabCy = layerCenterY[layerIndex];
        const depth = isActive ? 18 : 7;

        // Use transform translate3d(0, slabCy, 0) on a static local origin (0,0) so CSS
        // transitions animate smoothly without jumping or causing border overlap artifacts.
        const localTop = `M ${cx} ${-hh} L ${cx + hw} 0 L ${cx} ${hh} L ${cx - hw} 0 Z`;
        const localLeft = `M ${cx - hw} 0 L ${cx} ${hh} L ${cx} ${hh + depth} L ${cx - hw} ${depth} Z`;
        const localRight = `M ${cx + hw} 0 L ${cx} ${hh} L ${cx} ${hh + depth} L ${cx + hw} ${depth} Z`;

        return (
          <g
            key={layerIndex}
            role="button"
            tabIndex={0}
            aria-label={`Inspect layer ${String(layerIndex + 1).padStart(2, '0')}: ${metaList[layerIndex]?.title ?? ''}`}
            aria-pressed={isActive}
            onClick={() => onSelectLayer?.(layerIndex)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onSelectLayer?.(layerIndex);
              }
            }}
            className="fs-iso-layer cursor-pointer focus:outline-none"
            style={{
              transform: `translate3d(0, ${slabCy}px, 0)`,
              opacity: isActive ? 1 : isAboveActive ? 0.34 : 0.56,
            }}
          >
            {/* Left Extruded Wall */}
            <path
              d={localLeft}
              fill={isActive ? 'url(#fs-stack-active-left)' : 'rgba(6, 38, 86, 0.55)'}
              stroke={isActive ? '#F4F2E8' : 'rgba(244,242,232,0.36)'}
              strokeWidth={isActive ? '1.5' : '0.9'}
            />
            {/* Right Extruded Wall */}
            <path
              d={localRight}
              fill={isActive ? 'url(#fs-stack-active-right)' : 'rgba(4, 27, 64, 0.65)'}
              stroke={isActive ? '#F4F2E8' : 'rgba(244,242,232,0.28)'}
              strokeWidth={isActive ? '1.5' : '0.9'}
            />
            {/* Top Architectural Slab */}
            <path
              d={localTop}
              fill={isActive ? 'url(#fs-stack-active-top)' : 'url(#fs-stack-glass-top)'}
              stroke={isActive ? '#FFFFFF' : 'rgba(244,242,232,0.52)'}
              strokeWidth={isActive ? '1.8' : '1'}
              strokeDasharray={isActive ? undefined : '5 4'}
            />

            {/* Crisp internal isometric grid flush to exact diamond edges */}
            {isActive && (
              <g pointerEvents="none" stroke="rgba(7,85,181,0.16)" strokeWidth="1">
                {[0.2, 0.4, 0.6, 0.8].map((f) => (
                  <React.Fragment key={f}>
                    <line
                      x1={cx + hw * f}
                      y1={-hh + hh * f}
                      x2={cx - hw + hw * f}
                      y2={hh * f}
                    />
                    <line
                      x1={cx - hw * f}
                      y1={-hh + hh * f}
                      x2={cx + hw - hw * f}
                      y2={hh * f}
                    />
                  </React.Fragment>
                ))}
              </g>
            )}

            {/* Bespoke 3D miniature diagram only bold on active; subtle whisper on inactive */}
            <g pointerEvents="none" style={{ opacity: isActive ? 1 : 0.48 }}>
              {renderLayerMicroArchitecture(layerIndex, cx, 0, isActive)}
            </g>

            {/* Left elevation index marker */}
            <text
              x="24"
              y={4}
              textAnchor="end"
              fill={isActive ? '#F4F2E8' : 'rgba(244,242,232,0.58)'}
              fontSize={isActive ? '11' : '9.5'}
              fontFamily="IBM Plex Mono, monospace"
              fontWeight={isActive ? '700' : '400'}
            >
              {String(layerIndex + 1).padStart(2, '0')}
            </text>

            {/* Active node corner beacon */}
            {isActive && (
              <g pointerEvents="none">
                <circle
                  cx={cx + hw}
                  cy={0}
                  r="4"
                  fill="#0755B5"
                  stroke="#F4F2E8"
                  strokeWidth="1.5"
                />
                {!reduceMotion && (
                  <circle
                    cx={cx + hw}
                    cy={0}
                    r="6"
                    fill="none"
                    stroke="#F4F2E8"
                    strokeWidth="1.2"
                    className="fs-beacon-ring"
                  />
                )}
              </g>
            )}
          </g>
        );
      })}

      {/* Floating Annotated Callout Card linked to the active layer */}
      {activeMeta && (
        <g pointerEvents="none">
          <line
            x1={anchorX}
            y1={anchorY}
            x2={calloutX}
            y2={calloutY + calloutH / 2}
            stroke="#F4F2E8"
            strokeWidth="1.25"
            strokeDasharray="3 3"
          />
          <rect x={anchorX - 3} y={anchorY - 3} width="6" height="6" fill="#F4F2E8" />
          <g transform={`translate(${calloutX}, ${calloutY})`}>
            <g key={activeIndex} className="fs-stack-callout">
              <rect
                width={calloutW}
                height={calloutH}
                fill="rgba(4, 34, 78, 0.94)"
                stroke="#F4F2E8"
                strokeWidth="1.25"
              />
              <rect x="0" y="0" width="4" height={calloutH} fill="#F4F2E8" />
              <text
                x="12"
                y="20"
                fill="rgba(244, 242, 232, 0.72)"
                fontSize="7.4"
                fontFamily="IBM Plex Mono, monospace"
                letterSpacing="0.35"
              >
                LAYER {activeMeta.index} · {activeMeta.tag}
              </text>
              <text
                x="12"
                y="38"
                fill="#F4F2E8"
                fontSize="11"
                fontWeight="600"
                fontFamily="DM Sans, sans-serif"
              >
                {activeMeta.title}
              </text>
              <text
                x="12"
                y="55"
                fill="rgba(244, 242, 232, 0.85)"
                fontSize="9.5"
                fontFamily="IBM Plex Mono, monospace"
              >
                {activeMeta.metric}
              </text>
            </g>
          </g>
        </g>
      )}
    </svg>
  );
}

/* ------------------------------------------------------------------
   Parametric Wave Curves (Flanking Ivory Workflow Section)
   ------------------------------------------------------------------ */

export function ParametricWaveSides({ side }: { side: 'left' | 'right' }) {
  const curves = Array.from({ length: 14 }, (_, i) => i);
  const flip = side === 'right' ? 'scale(-1, 1)' : undefined;

  return (
    <svg
      viewBox="0 0 180 560"
      preserveAspectRatio="none"
      fill="none"
      aria-hidden="true"
      className={cn(
        'pointer-events-none hidden xl:block absolute top-0 bottom-0 w-[140px] h-full opacity-55',
        side === 'left' ? 'left-0' : 'right-0'
      )}
    >
      <g transform={flip ? `translate(180,0) ${flip}` : undefined}>
        {curves.map((i) => {
          const offset = i * 9;
          return (
            <path
              key={i}
              d={`M ${-20 + offset * 0.4} 0 C ${90 + offset} 140, ${-10 + offset * 0.8} 280, ${100 + offset * 0.55} 420 C ${150 + offset * 0.3} 490, ${60 + offset * 0.5} 530, ${12 + offset * 0.6} 560`}
              stroke="currentColor"
              strokeWidth="0.9"
              strokeOpacity={0.18 + (i % 3) * 0.08}
            />
          );
        })}
      </g>
    </svg>
  );
}

/* ------------------------------------------------------------------
   2.5D Isometric Mini-Diorama Icons for 4-Step Workflow
   ------------------------------------------------------------------ */

export function WorkflowWireframeIcon({ step }: { step: 1 | 2 | 3 | 4 }) {
  return (
    <svg
      viewBox="0 0 88 72"
      fill="none"
      aria-hidden="true"
      className="h-[68px] w-[84px] shrink-0 transition-transform duration-300 ease-out group-hover:-translate-y-1.5"
    >
      {/* Shared cast isometric floor shadow */}
      <path d="M44 44 L76 56 L44 68 L12 56 Z" fill="currentColor" fillOpacity="0.1" />

      {step === 1 && (
        <g>
          {/* 01 Connect: STS Read-Only Vault Cube + Shield Node */}
          {/* Left & Right extruded plinth */}
          <path d="M16 40 L44 52 L44 58 L16 46 Z" fill="currentColor" fillOpacity="0.22" stroke="currentColor" strokeWidth="1" />
          <path d="M72 40 L44 52 L44 58 L72 46 Z" fill="currentColor" fillOpacity="0.34" stroke="currentColor" strokeWidth="1" />
          <path d="M44 28 L72 40 L44 52 L16 40 Z" fill="#FAF8F1" className="dark:fill-[#0F2C52]" stroke="currentColor" strokeWidth="1.2" />
          {/* Raised STS core prism */}
          <path d="M29 21 L44 28 L44 42 L29 35 Z" fill="currentColor" fillOpacity="0.72" stroke="currentColor" strokeWidth="1" />
          <path d="M59 21 L44 28 L44 42 L59 35 Z" fill="currentColor" stroke="currentColor" strokeWidth="1" />
          <path d="M44 14 L59 21 L44 28 L29 21 Z" fill="#F4F2E8" className="dark:fill-[#5BA3F5]" stroke="currentColor" strokeWidth="1.2" />
          <rect x="41.5" y="18.5" width="5" height="5" fill="currentColor" className="dark:fill-[#061529]" />
        </g>
      )}

      {step === 2 && (
        <g>
          {/* 02 Scan: Three Floating Layered Scanner Plates */}
          {/* Bottom plate */}
          <path d="M16 42 L44 53 L44 57 L16 46 Z" fill="currentColor" fillOpacity="0.2" stroke="currentColor" strokeWidth="0.9" />
          <path d="M72 42 L44 53 L44 57 L72 46 Z" fill="currentColor" fillOpacity="0.32" stroke="currentColor" strokeWidth="0.9" />
          <path d="M44 31 L72 42 L44 53 L16 42 Z" fill="currentColor" fillOpacity="0.08" stroke="currentColor" strokeWidth="1" strokeDasharray="3 2" />
          {/* Middle plate */}
          <path d="M16 30 L44 41 L44 45 L16 34 Z" fill="currentColor" fillOpacity="0.38" stroke="currentColor" strokeWidth="0.9" />
          <path d="M72 30 L44 41 L44 45 L72 34 Z" fill="currentColor" fillOpacity="0.52" stroke="currentColor" strokeWidth="0.9" />
          <path d="M44 19 L72 30 L44 41 L16 30 Z" fill="#FAF8F1" className="dark:fill-[#143563]" stroke="currentColor" strokeWidth="1.15" />
          {/* Top active scan plate */}
          <path d="M22 18 L44 27 L44 31 L22 22 Z" fill="currentColor" fillOpacity="0.72" />
          <path d="M66 18 L44 27 L44 31 L66 22 Z" fill="currentColor" />
          <path d="M44 9 L66 18 L44 27 L22 18 Z" fill="currentColor" fillOpacity="0.88" stroke="currentColor" strokeWidth="1.1" />
          <rect x="41" y="15.5" width="6" height="5" fill="#F4F2E8" />
        </g>
      )}

      {step === 3 && (
        <g>
          {/* 03 Investigate: Extruded Evidence Plinth + Telemetry Bars */}
          <path d="M16 40 L44 52 L44 58 L16 46 Z" fill="currentColor" fillOpacity="0.22" stroke="currentColor" strokeWidth="1" />
          <path d="M72 40 L44 52 L44 58 L72 46 Z" fill="currentColor" fillOpacity="0.36" stroke="currentColor" strokeWidth="1" />
          <path d="M44 28 L72 40 L44 52 L16 40 Z" fill="#FAF8F1" className="dark:fill-[#0F2C52]" stroke="currentColor" strokeWidth="1.2" />
          {/* 3 stepped isometric telemetry bars */}
          <path d="M27 31 L34 34 L34 42 L27 39 Z" fill="currentColor" fillOpacity="0.55" />
          <path d="M41 31 L34 34 L34 42 L41 39 Z" fill="currentColor" fillOpacity="0.8" />
          <path d="M34 28 L41 31 L34 34 L27 31 Z" fill="#F4F2E8" stroke="currentColor" strokeWidth="0.9" />

          <path d="M41 21 L49 24.5 L49 41.5 L41 38 Z" fill="currentColor" fillOpacity="0.72" />
          <path d="M57 21 L49 24.5 L49 41.5 L57 38 Z" fill="currentColor" />
          <path d="M49 17.5 L57 21 L49 24.5 L41 21 Z" fill="#F4F2E8" className="dark:fill-[#5BA3F5]" stroke="currentColor" strokeWidth="1" />
        </g>
      )}

      {step === 4 && (
        <g>
          {/* 04 Optimize: Solid Human-Gated Approval Tile + Checkmark */}
          <path d="M16 38 L44 50 L44 58 L16 46 Z" fill="currentColor" fillOpacity="0.72" stroke="currentColor" strokeWidth="1" />
          <path d="M72 38 L44 50 L44 58 L72 46 Z" fill="currentColor" stroke="currentColor" strokeWidth="1" />
          <path d="M44 26 L72 38 L44 50 L16 38 Z" fill="#F4F2E8" className="dark:fill-[#1A4B88]" stroke="currentColor" strokeWidth="1.25" />
          {/* Raised center approval prism */}
          <path d="M27 25 L44 32 L44 40 L27 33 Z" fill="currentColor" fillOpacity="0.78" />
          <path d="M61 25 L44 32 L44 40 L61 33 Z" fill="currentColor" />
          <path d="M44 18 L61 25 L44 32 L27 25 Z" fill="currentColor" stroke="#F4F2E8" strokeWidth="1" />
          <path d="M37 25 L42.5 29 L51.5 21.5" fill="none" stroke="#F4F2E8" strokeWidth="2.2" strokeLinecap="square" />
        </g>
      )}
    </svg>
  );
}

/* ------------------------------------------------------------------
   Ivory macOS Blueprint Typing Code Window (Contact / Final CTA)
   ------------------------------------------------------------------ */

const DEFAULT_SNIPPET = `// read-only STS AssumeRole — FinSight contract
export const policy = {
  mode: "READ_ONLY",
  mutatesAws: false,
  pricingBasisHours: 730,
  telemetryWindowDays: 14,
  allowedActions: [
    "ce:GetCostAndUsage",
    "cloudwatch:GetMetricData",
    "ec2:DescribeInstances",
    "ec2:DescribeVolumes",
    "rds:DescribeDBInstances",
  ],
  remediation: "HUMAN_APPROVED_ONLY",
} as const;`;

export function TypingCodeWindow({
  filename = 'finsight-readonly-policy.ts',
  code = DEFAULT_SNIPPET,
  className,
}: {
  filename?: string;
  code?: string;
  className?: string;
}) {
  const { ref, visible } = useInViewOnce<HTMLDivElement>(false, '0px 0px -60px 0px');
  const [typedCount, setTypedCount] = React.useState<number>(() =>
    typeof window !== 'undefined' && prefersReducedMotion() ? code.length : 0
  );

  React.useEffect(() => {
    if (!visible) return;
    if (prefersReducedMotion()) {
      setTypedCount(code.length);
      return;
    }
    if (typedCount >= code.length) return;

    const timer = window.setTimeout(() => {
      setTypedCount((prev) => Math.min(code.length, prev + 3));
    }, 18);

    return () => window.clearTimeout(timer);
  }, [visible, typedCount, code.length]);

  const displayed = code.slice(0, typedCount);

  return (
    <div
      ref={ref}
      data-visible={visible ? 'true' : 'false'}
      className={cn(
        'fs-window-appear w-full border border-[#F4F2E8]/45 bg-[#F4F2E8] text-[#073A7A] shadow-2xl shadow-[#021C42]/30 overflow-hidden',
        className
      )}
    >
      {/* Window chrome bar aligned to sharp 0px architectural blueprint geometry */}
      <div className="flex items-center justify-between border-b border-[#0755B5]/24 bg-[#EAE6D7] px-4 py-2.5">
        <div className="flex items-center gap-1.5" aria-hidden="true">
          <span className="h-2.5 w-2.5 bg-[#0755B5]" />
          <span className="h-2.5 w-2.5 border border-[#0755B5] bg-transparent" />
          <span className="h-2.5 w-2.5 bg-[#5E92D1]" />
        </div>
        <span className="font-mono text-[11px] font-medium text-[#0755B5] tracking-tight">
          {filename}
        </span>
        <span className="font-mono text-[10px] uppercase tracking-wider text-[#0755B5]/75">
          READ-ONLY
        </span>
      </div>

      {/* Live typing monospace surface */}
      <pre className="p-5 sm:p-6 font-mono text-[12px] sm:text-[13px] leading-[1.7] text-[#0B2548] overflow-x-auto min-h-[270px]">
        <code>
          {displayed}
          <span className="fs-caret ml-0.5" aria-hidden="true" />
        </code>
      </pre>
    </div>
  );
}

/* ------------------------------------------------------------------
   Checkerboard Mosaic Transition Banner (Ivory -> Cobalt Footer)
   ------------------------------------------------------------------ */

const MOSAIC_ROWS: number[][] = [
  [0, 1, 0, 1, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0],
  [1, 0, 1, 0, 1, 0, 1, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0],
  [0, 1, 1, 1, 0, 1, 1, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0],
  [1, 0, 1, 1, 1, 0, 1, 1, 1, 0, 1, 1, 0, 0, 1, 0, 0, 0],
];

export function BlueprintMosaic({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn('w-full bg-[#0755B5] dark:bg-[#0A3E82] overflow-hidden select-none', className)}
    >
      <div className="mx-auto grid max-w-[1600px] grid-cols-[repeat(18,minmax(0,1fr))] gap-0">
        {MOSAIC_ROWS.flatMap((row, r) =>
          row.map((cell, c) => (
            <div
              key={`${r}-${c}`}
              className="aspect-square w-full"
              style={{
                backgroundColor:
                  cell === 1
                    ? 'rgba(244, 242, 232, 0.96)'
                    : 'transparent',
              }}
            />
          ))
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------
   Oversized Horizontal-Stripe Cutout Footer Wordmark
   ------------------------------------------------------------------ */

export function StripedWordmark({ className }: { className?: string }) {
  const { ref, visible } = useInViewOnce<HTMLDivElement>(false, '0px 0px -10px 0px');
  const reduceMotion = typeof window !== 'undefined' && prefersReducedMotion();

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (reduceMotion) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - rect.left) / Math.max(rect.width, 1);
    const py = (e.clientY - rect.top) / Math.max(rect.height, 1);
    e.currentTarget.style.setProperty('--wsx', `${(px * 100).toFixed(2)}%`);
    e.currentTarget.style.setProperty('--wsy', `${(py * 100).toFixed(2)}%`);
    e.currentTarget.style.setProperty('--wx', `${((px - 0.5) * 2).toFixed(3)}`);
    e.currentTarget.style.setProperty('--wy', `${((py - 0.5) * 2).toFixed(3)}`);
    e.currentTarget.style.setProperty('--ws-opacity', '1');
  };

  const handlePointerLeave = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.style.setProperty('--wx', '0');
    e.currentTarget.style.setProperty('--wy', '0');
    e.currentTarget.style.setProperty('--ws-opacity', '0');
  };

  // Shared typography metrics for exact alignment across all extrusion layers
  const wordX = 600;
  const wordY = 212;
  const wordProps = {
    x: wordX,
    y: wordY,
    textAnchor: 'middle' as const,
    fontFamily: 'DM Sans, sans-serif',
    fontWeight: 700,
    fontSize: 192,
    letterSpacing: -8,
  };

  return (
    <div
      ref={ref}
      data-visible={visible ? 'true' : 'false'}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      aria-hidden="true"
      className={cn(
        'w-full fs-wordmark-stage fs-wordmark-rise select-none',
        className
      )}
    >
      {/* Background drafting grid layer fading into the blueprint horizon */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 fs-grid-pattern opacity-40"
      />

      <svg
        viewBox="0 0 1200 284"
        className="relative z-10 w-full h-auto block"
        preserveAspectRatio="xMidYMax meet"
      >
        <defs>
          {/* Architectural horizontal scanline fill gradient */}
          <linearGradient id="fs-wm-stripe-grad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="52%" stopColor="#F4F2E8" />
            <stop offset="100%" stopColor="#C4D9F4" />
          </linearGradient>

          <pattern
            id="fs-wordmark-stripes"
            width="12"
            height="12"
            patternUnits="userSpaceOnUse"
          >
            <rect width="12" height="7.6" fill="url(#fs-wm-stripe-grad)" />
            <rect y="7.6" width="12" height="4.4" fill="transparent" />
          </pattern>

          {/* Moving luminous scan band clipped strictly to the wordmark glyphs */}
          <linearGradient id="fs-wm-sheen" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0" />
            <stop offset="40%" stopColor="#FFFFFF" stopOpacity="0" />
            <stop offset="48%" stopColor="#FFFFFF" stopOpacity="0.45" />
            <stop offset="52%" stopColor="#F4F2E8" stopOpacity="0.82" />
            <stop offset="60%" stopColor="#FFFFFF" stopOpacity="0" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
          </linearGradient>

          <clipPath id="fs-wm-glyph-clip">
            <text {...wordProps}>Fin&#123;Sight&#125;</text>
          </clipPath>
        </defs>

        {/* Subtle architectural elevation rules (cap-height, x-height, baseline, descender) */}
        <g pointerEvents="none" opacity="0.4">
          <line x1="28" y1="62" x2="1172" y2="62" stroke="#F4F2E8" strokeWidth="1" strokeDasharray="3 6" />
          <line x1="28" y1="138" x2="1172" y2="138" stroke="#F4F2E8" strokeWidth="1" strokeDasharray="2 8" opacity="0.55" />
          <line x1="28" y1="212" x2="1172" y2="212" stroke="#F4F2E8" strokeWidth="1" />
          <line x1="28" y1="256" x2="1172" y2="256" stroke="#F4F2E8" strokeWidth="1" strokeDasharray="3 6" opacity="0.45" />

          {/* Left & right vertical elevation caliper ticks */}
          <line x1="42" y1="52" x2="42" y2="222" stroke="#F4F2E8" strokeWidth="1" />
          <line x1="36" y1="62" x2="48" y2="62" stroke="#F4F2E8" strokeWidth="1.2" />
          <line x1="36" y1="212" x2="48" y2="212" stroke="#F4F2E8" strokeWidth="1.2" />

          <line x1="1158" y1="52" x2="1158" y2="222" stroke="#F4F2E8" strokeWidth="1" />
          <line x1="1152" y1="62" x2="1164" y2="62" stroke="#F4F2E8" strokeWidth="1.2" />
          <line x1="1152" y1="212" x2="1164" y2="212" stroke="#F4F2E8" strokeWidth="1.2" />

          {/* Technical elevation labels clearly above the cap-height and below the baseline */}
          <text x="58" y="42" fill="#F4F2E8" fontSize="9.5" fontFamily="IBM Plex Mono, monospace" letterSpacing="1.4">
            FIG. 04 · ELEVATION / CAP 192
          </text>
          <text x="1142" y="42" textAnchor="end" fill="#F4F2E8" fontSize="9.5" fontFamily="IBM Plex Mono, monospace" letterSpacing="1.4">
            READ-ONLY · AWS FINOPS
          </text>
          <text x="58" y="236" fill="#F4F2E8" fontSize="9" fontFamily="IBM Plex Mono, monospace" letterSpacing="1.2" opacity="0.82">
            BASELINE 0.0
          </text>
          <text x="1142" y="236" textAnchor="end" fill="#F4F2E8" fontSize="9" fontFamily="IBM Plex Mono, monospace" letterSpacing="1.2" opacity="0.82">
            PROJECTION 1:1
          </text>

          {/* Corner architectural registration crosshairs */}
          <path d="M22 36 H34 M28 30 V42" stroke="#F4F2E8" strokeWidth="1" />
          <path d="M1166 36 H1178 M1172 30 V42" stroke="#F4F2E8" strokeWidth="1" />
        </g>

        {/* Subtle flanking isometric micro-prisms anchoring the monumental wordmark */}
        <g pointerEvents="none" opacity="0.5">
          {/* Left isometric prism */}
          <g transform="translate(88, 138)">
            <path d="M0 -24 L22 -12 L22 12 L0 24 L-22 12 L-22 -12 Z" fill="rgba(4,28,64,0.45)" stroke="#F4F2E8" strokeWidth="1.1" />
            <path d="M-22 -12 L0 0 L22 -12 M0 0 V24" stroke="#F4F2E8" strokeWidth="1" opacity="0.75" />
            <rect x="-3" y="-3" width="6" height="6" fill="#F4F2E8" />
          </g>
          {/* Right isometric prism */}
          <g transform="translate(1112, 138)">
            <path d="M0 -24 L22 -12 L22 12 L0 24 L-22 12 L-22 -12 Z" fill="rgba(4,28,64,0.45)" stroke="#F4F2E8" strokeWidth="1.1" />
            <path d="M-22 -12 L0 0 L22 -12 M0 0 V24" stroke="#F4F2E8" strokeWidth="1" opacity="0.75" />
            <rect x="-3" y="-3" width="6" height="6" fill="#F4F2E8" />
          </g>
        </g>

        {/* Layer 1: Deep projected CAD wireframe ghost offset */}
        <g className="fs-wm-depth-3" pointerEvents="none">
          <text
            {...wordProps}
            transform="translate(16, 16)"
            fill="none"
            stroke="#F4F2E8"
            strokeOpacity="0.18"
            strokeWidth="1"
            strokeDasharray="4 4"
          >
            Fin&#123;Sight&#125;
          </text>
        </g>

        {/* Layer 2: Sculptural solid extrusion shadow steps */}
        <g className="fs-wm-depth-2" pointerEvents="none">
          <text
            {...wordProps}
            transform="translate(10, 10)"
            fill="rgba(3, 24, 56, 0.42)"
            stroke="rgba(244, 242, 232, 0.2)"
            strokeWidth="0.9"
          >
            Fin&#123;Sight&#125;
          </text>
        </g>

        <g className="fs-wm-depth-1" pointerEvents="none">
          <text
            {...wordProps}
            transform="translate(5, 5)"
            fill="rgba(12, 66, 140, 0.58)"
            stroke="rgba(244, 242, 232, 0.34)"
            strokeWidth="1"
          >
            Fin&#123;Sight&#125;
          </text>
        </g>

        {/* Layer 3: Primary Fin{Sight} horizontal-stripe cutout + crisp blueprint hairline */}
        <g className="fs-wm-front">
          <text
            {...wordProps}
            fill="url(#fs-wordmark-stripes)"
            stroke="rgba(244, 242, 232, 0.72)"
            strokeWidth="1.25"
          >
            Fin&#123;Sight&#125;
          </text>

          {/* Animated drafting light sweep clipped cleanly to the wordmark glyphs */}
          {!reduceMotion && (
            <g clipPath="url(#fs-wm-glyph-clip)" pointerEvents="none">
              <g transform="skewX(-18)">
                <rect
                  x="0"
                  y="0"
                  width="1200"
                  height="284"
                  fill="url(#fs-wm-sheen)"
                  className="fs-wordmark-scan"
                />
              </g>
            </g>
          )}
        </g>
      </svg>
    </div>
  );
}

/* ------------------------------------------------------------------
   Animated Blueprint Route-X Traveling Signal Strip
   ------------------------------------------------------------------ */

export function BlueprintRouteStrip({
  inverse = false,
  className,
}: {
  inverse?: boolean;
  className?: string;
}) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'fs-route-x h-[2px] w-full overflow-hidden',
        inverse ? 'bg-[#F4F2E8]/20' : 'bg-[#0755B5]/15 dark:bg-[#8FBAED]/18',
        className
      )}
    >
      <div
        className={cn(
          'fs-route-x-beam h-full w-1/3',
          inverse
            ? 'bg-gradient-to-r from-transparent via-[#F4F2E8] to-transparent'
            : 'bg-gradient-to-r from-transparent via-[#0755B5] to-transparent dark:via-[#5BA3F5]'
        )}
      />
    </div>
  );
}

/* ------------------------------------------------------------------
   2.5D Isometric Architecture Thumbnails (Technical Brief Cards)
   ------------------------------------------------------------------ */

export function BlueprintMazeGraphic({
  variant = 1,
  className,
}: {
  variant?: 1 | 2 | 3;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 360 156"
      fill="none"
      aria-hidden="true"
      className={cn('w-full h-full block transition-transform duration-300 ease-out group-hover:-translate-y-1', className)}
    >
      <defs>
        <pattern
          id={`fs-brief-grid-${variant}`}
          width="24"
          height="24"
          patternUnits="userSpaceOnUse"
        >
          <path
            d="M 24 0 L 0 0 0 24"
            fill="none"
            stroke="currentColor"
            strokeOpacity="0.1"
            strokeWidth="1"
          />
        </pattern>
      </defs>
      <rect width="360" height="156" fill={`url(#fs-brief-grid-${variant})`} />

      {variant === 1 && (
        /* DOC.01 — Read-Only STS AssumeRole: Two Isolated Slabs + Guarded Read Bridge */
        <g>
          {/* Cast shadows */}
          <path d="M98 112 L152 134 L98 150 L44 134 Z" fill="currentColor" fillOpacity="0.09" />
          <path d="M262 104 L316 126 L262 142 L208 126 Z" fill="currentColor" fillOpacity="0.09" />

          {/* Left slab: AWS Account */}
          <path d="M44 96 L98 118 L98 128 L44 106 Z" fill="currentColor" fillOpacity="0.22" stroke="currentColor" strokeWidth="1" />
          <path d="M152 96 L98 118 L98 128 L152 106 Z" fill="currentColor" fillOpacity="0.34" stroke="currentColor" strokeWidth="1" />
          <path d="M98 74 L152 96 L98 118 L44 96 Z" fill="#FAF8F1" className="dark:fill-[#0F2C52]" stroke="currentColor" strokeWidth="1.2" />
          {/* Left raised node */}
          <path d="M76 58 L98 67 L98 94 L76 85 Z" fill="currentColor" fillOpacity="0.72" />
          <path d="M120 58 L98 67 L98 94 L120 85 Z" fill="currentColor" />
          <path d="M98 49 L120 58 L98 67 L76 58 Z" fill="#F4F2E8" className="dark:fill-[#5BA3F5]" stroke="currentColor" strokeWidth="1.2" />

          {/* Guarded orthogonal read-only bridge */}
          <path d="M152 96 L180 96 L180 88 L208 88" stroke="currentColor" strokeWidth="1.6" className="fs-dep-link" />
          <line x1="180" y1="36" x2="180" y2="128" stroke="currentColor" strokeOpacity="0.48" strokeWidth="1.2" strokeDasharray="3 4" />
          <rect x="176" y="84" width="8" height="8" fill="currentColor" />

          {/* Right slab: Read-Only FinSight Boundary */}
          <path d="M208 88 L262 110 L262 120 L208 98 Z" fill="currentColor" fillOpacity="0.62" stroke="currentColor" strokeWidth="1" />
          <path d="M316 88 L262 110 L262 120 L316 98 Z" fill="currentColor" fillOpacity="0.88" stroke="currentColor" strokeWidth="1" />
          <path d="M262 66 L316 88 L262 110 L208 88 Z" fill="#FAF8F1" className="dark:fill-[#163D72]" stroke="currentColor" strokeWidth="1.2" />
          {/* Right compact shield tile */}
          <path d="M244 68 L262 76 L262 88 L244 80 Z" fill="currentColor" fillOpacity="0.72" />
          <path d="M280 68 L262 76 L262 88 L280 80 Z" fill="currentColor" />
          <path d="M262 60 L280 68 L262 76 L244 68 Z" fill="currentColor" stroke="#F4F2E8" strokeWidth="1" />
          <path d="M256 68 L260.5 71 L268 64.5" stroke="#F4F2E8" strokeWidth="1.8" strokeLinecap="square" />
        </g>
      )}

      {variant === 2 && (
        /* DOC.02 — Historical Snapshots & Cost Schema: Stacked Isometric Ledger Plates */
        <g>
          <path d="M180 116 L252 138 L180 152 L108 138 Z" fill="currentColor" fillOpacity="0.1" />
          {/* Bottom snapshot slab */}
          <path d="M108 98 L180 120 L180 130 L108 108 Z" fill="currentColor" fillOpacity="0.2" stroke="currentColor" strokeWidth="1" />
          <path d="M252 98 L180 120 L180 130 L252 108 Z" fill="currentColor" fillOpacity="0.34" stroke="currentColor" strokeWidth="1" />
          <path d="M180 76 L252 98 L180 120 L108 98 Z" fill="#FAF8F1" className="dark:fill-[#0F2C52]" stroke="currentColor" strokeWidth="1.1" strokeDasharray="4 3" />

          {/* Middle snapshot slab */}
          <path d="M108 74 L180 96 L180 106 L108 84 Z" fill="currentColor" fillOpacity="0.45" stroke="currentColor" strokeWidth="1" />
          <path d="M252 74 L180 96 L180 106 L252 84 Z" fill="currentColor" fillOpacity="0.62" stroke="currentColor" strokeWidth="1" />
          <path d="M180 52 L252 74 L180 96 L108 74 Z" fill="#FAF8F1" className="dark:fill-[#143766]" stroke="currentColor" strokeWidth="1.2" />

          {/* Top active ledger slab */}
          <path d="M114 48 L180 68 L180 78 L114 58 Z" fill="currentColor" fillOpacity="0.72" stroke="currentColor" strokeWidth="1" />
          <path d="M246 48 L180 68 L180 78 L246 58 Z" fill="currentColor" stroke="currentColor" strokeWidth="1" />
          <path d="M180 28 L246 48 L180 68 L114 48 Z" fill="currentColor" fillOpacity="0.92" stroke="#F4F2E8" strokeWidth="1.2" />

          {/* Vertical drift rail pins */}
          <line x1="92" y1="36" x2="92" y2="122" stroke="currentColor" strokeOpacity="0.45" strokeDasharray="3 3" />
          <rect x="89" y="46" width="6" height="6" fill="currentColor" />
          <rect x="89" y="72" width="6" height="6" fill="currentColor" fillOpacity="0.6" />
          <rect x="89" y="96" width="6" height="6" fill="currentColor" fillOpacity="0.35" />

          <line x1="268" y1="36" x2="268" y2="122" stroke="currentColor" strokeOpacity="0.45" strokeDasharray="3 3" />
          <rect x="265" y="46" width="6" height="6" fill="currentColor" />
          <line x1="158" y1="48" x2="202" y2="48" stroke="#F4F2E8" strokeWidth="1.6" />
          <line x1="168" y1="40" x2="192" y2="40" stroke="#F4F2E8" strokeOpacity="0.65" strokeWidth="1.4" />
        </g>
      )}

      {variant === 3 && (
        /* DOC.03 — FastAPI Contract & Fail-Closed Mode: Central Router Prism Splitting Live vs Demo */
        <g>
          {/* Left source node (Demo) */}
          <path d="M52 84 L82 96 L82 106 L52 94 Z" fill="currentColor" fillOpacity="0.24" stroke="currentColor" strokeWidth="1" />
          <path d="M112 84 L82 96 L82 106 L112 94 Z" fill="currentColor" fillOpacity="0.36" stroke="currentColor" strokeWidth="1" />
          <path d="M82 72 L112 84 L82 96 L52 84 Z" fill="#FAF8F1" className="dark:fill-[#0F2C52]" stroke="currentColor" strokeWidth="1.15" />

          {/* Central API Gate Prism */}
          <path d="M148 56 L180 69 L180 112 L148 99 Z" fill="currentColor" fillOpacity="0.72" stroke="currentColor" strokeWidth="1" />
          <path d="M212 56 L180 69 L180 112 L212 99 Z" fill="currentColor" stroke="currentColor" strokeWidth="1" />
          <path d="M180 43 L212 56 L180 69 L148 56 Z" fill="#F4F2E8" className="dark:fill-[#5BA3F5]" stroke="currentColor" strokeWidth="1.25" />

          {/* Right live endpoint node */}
          <path d="M248 64 L278 76 L278 96 L248 84 Z" fill="currentColor" fillOpacity="0.58" stroke="currentColor" strokeWidth="1" />
          <path d="M308 64 L278 76 L278 96 L308 84 Z" fill="currentColor" stroke="currentColor" strokeWidth="1" />
          <path d="M278 52 L308 64 L278 76 L248 64 Z" fill="#FAF8F1" className="dark:fill-[#1A4B88]" stroke="currentColor" strokeWidth="1.2" />

          {/* Routing connector traces */}
          <path d="M112 84 L132 84 L132 78 L148 78" stroke="currentColor" strokeWidth="1.5" className="fs-dep-link" />
          <path d="M212 72 L232 72 L232 64 L248 64" stroke="currentColor" strokeWidth="1.5" className="fs-dep-link" />
          <rect x="176" y="53" width="8" height="6" fill="currentColor" className="dark:fill-[#061529]" />
        </g>
      )}
    </svg>
  );
}

/* ------------------------------------------------------------------
   2.5D Isometric Savings Delta Diagram (Deterministic Pricing Ledger)
   ------------------------------------------------------------------ */

export function SavingsBreakdownIso({
  currentMonthly,
  targetMonthly,
  monthlySavings,
  className,
}: {
  currentMonthly: number;
  targetMonthly: number;
  monthlySavings: number;
  className?: string;
}) {
  const maxVal = Math.max(currentMonthly, 1);
  const currentH = 92;
  const targetH = targetMonthly > 0 ? Math.max(14, Math.round((targetMonthly / maxVal) * currentH)) : 4;
  const savedPct = Math.round((monthlySavings / maxVal) * 100);

  const fmt = (n: number) =>
    n.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 });

  // Column anchor base centers
  const baseY = 128;
  const drawCol = (cx: number, h: number, topFill: string, leftFill: string, rightFill: string, stroke: string) => {
    const hw = 42;
    const hh = 16;
    const ty = baseY - h;
    return (
      <g>
        <path
          d={`M ${cx - hw} ${ty} L ${cx} ${ty + hh} L ${cx} ${baseY + hh} L ${cx - hw} ${baseY} Z`}
          fill={leftFill}
          stroke={stroke}
          strokeWidth="1.1"
          className="fs-iso-layer"
        />
        <path
          d={`M ${cx + hw} ${ty} L ${cx} ${ty + hh} L ${cx} ${baseY + hh} L ${cx + hw} ${baseY} Z`}
          fill={rightFill}
          stroke={stroke}
          strokeWidth="1.1"
          className="fs-iso-layer"
        />
        <path
          d={`M ${cx} ${ty - hh} L ${cx + hw} ${ty} L ${cx} ${ty + hh} L ${cx - hw} ${ty} Z`}
          fill={topFill}
          stroke={stroke}
          strokeWidth="1.2"
          className="fs-iso-layer"
        />
      </g>
    );
  };

  return (
    <div className={cn('border-b border-dashed border-[#0755B5]/35 bg-[#E2ECF8]/38 px-4 py-3 sm:px-6', className)}>
      <svg
        viewBox="0 0 600 170"
        fill="none"
        role="img"
        aria-label={`Monthly cost comparison: current ${fmt(currentMonthly)}, target ${fmt(targetMonthly)}, estimated savings ${fmt(monthlySavings)} (${savedPct}%)`}
        className="w-full h-auto max-h-[168px] block select-none"
      >
        <defs>
          <pattern id="fs-pricing-iso-grid" width="24" height="24" patternUnits="userSpaceOnUse">
            <path d="M 24 0 L 0 0 0 24" fill="none" stroke="rgba(7,85,181,0.08)" strokeWidth="1" />
          </pattern>
        </defs>
        <rect width="600" height="170" fill="url(#fs-pricing-iso-grid)" />

        {/* Baseline datum rule */}
        <line x1="36" y1={baseY + 18} x2="564" y2={baseY + 18} stroke="rgba(7,85,181,0.28)" strokeDasharray="4 4" />

        {/* Column 1: Current On-Demand */}
        <path d={`M 120 ${baseY - 12} L 168 ${baseY + 14} L 120 ${baseY + 32} L 72 ${baseY + 14} Z`} fill="rgba(7,85,181,0.1)" />
        {drawCol(120, currentH, '#0755B5', '#0B499A', '#063473', '#F4F2E8')}
        <text x="120" y={baseY - currentH - 23} textAnchor="middle" fill="#0755B5" fontSize="11" fontWeight="700" fontFamily="IBM Plex Mono, monospace">
          {fmt(currentMonthly)}
        </text>
        <text x="120" y="160" textAnchor="middle" fill="#0B2548" fontSize="9.5" fontFamily="IBM Plex Mono, monospace" letterSpacing="0.8">
          CURRENT / MO
        </text>

        {/* Flow Arrow 1 -> 2 */}
        <path d="M 184 96 L 236 96" stroke="#0755B5" strokeWidth="1.4" strokeDasharray="3 3" />
        <polygon points="236,92 244,96 236,100" fill="#0755B5" />

        {/* Column 2: Target After Optimization */}
        <path d={`M 300 ${baseY - 12} L 348 ${baseY + 14} L 300 ${baseY + 32} L 252 ${baseY + 14} Z`} fill="rgba(7,85,181,0.08)" />
        {drawCol(
          300,
          targetH,
          targetMonthly > 0 ? '#8FB8EE' : '#EAE6D7',
          targetMonthly > 0 ? '#5E92D1' : '#D4CFBE',
          targetMonthly > 0 ? '#3E72B5' : '#BEB9A6',
          '#0755B5'
        )}
        <text x="300" y={baseY - targetH - 23} textAnchor="middle" fill="#0755B5" fontSize="11" fontWeight="700" fontFamily="IBM Plex Mono, monospace">
          {fmt(targetMonthly)}
        </text>
        <text x="300" y="160" textAnchor="middle" fill="#0B2548" fontSize="9.5" fontFamily="IBM Plex Mono, monospace" letterSpacing="0.8">
          TARGET / MO
        </text>

        {/* Flow Arrow 2 -> 3 */}
        <path d="M 364 96 L 416 96" stroke="#0E6B53" strokeWidth="1.4" strokeDasharray="3 3" />
        <polygon points="416,92 424,96 416,100" fill="#0E6B53" />

        {/* Column 3: Reclaimed Delta (Savings Volume) */}
        <path d={`M 480 ${baseY - 12} L 528 ${baseY + 14} L 480 ${baseY + 32} L 432 ${baseY + 14} Z`} fill="rgba(14,107,83,0.12)" />
        {drawCol(
          480,
          Math.max(18, Math.round((monthlySavings / maxVal) * currentH)),
          '#F4F2E8',
          '#CFE8DF',
          '#8BC7B2',
          '#0E6B53'
        )}
        <text
          x="480"
          y={baseY - Math.max(18, Math.round((monthlySavings / maxVal) * currentH)) - 23}
          textAnchor="middle"
          fill="#0E6B53"
          fontSize="11"
          fontWeight="700"
          fontFamily="IBM Plex Mono, monospace"
        >
          −{fmt(monthlySavings)} ({savedPct}%)
        </text>
        <text x="480" y="160" textAnchor="middle" fill="#0E6B53" fontSize="9.5" fontWeight="600" fontFamily="IBM Plex Mono, monospace" letterSpacing="0.8">
          EST. SAVINGS
        </text>
      </svg>
    </div>
  );
}

/* ------------------------------------------------------------------
   Interactive Blueprint Audit Curtain (Proof FIG. 03 Workstation)
   ------------------------------------------------------------------ */

interface BlueprintSpecCard {
  label: string;
  value: string;
  note: string;
}

const OVERVIEW_BLUEPRINT_SPECS: BlueprintSpecCard[] = [
  {
    label: 'PRICING BASIS',
    value: '730H / MO',
    note: 'AWS On-Demand list rates',
  },
  {
    label: 'EST. SAVINGS',
    value: '$3,271.34',
    note: 'Explicitly Not Realized',
  },
  {
    label: 'GAP POLICY',
    value: 'NULL ≠ $0',
    note: '14D raw CloudWatch points',
  },
  {
    label: 'WRITE ACCESS',
    value: '00 WRITES',
    note: 'Read-only IAM posture',
  },
];

const FINDINGS_BLUEPRINT_SPECS: BlueprintSpecCard[] = [
  {
    label: 'TAXONOMY',
    value: 'VPC / EIP',
    note: 'eip_unassociated rule',
  },
  {
    label: 'UNIT FORMULA',
    value: '730 × $0.005',
    note: '$3.65 / mo per idle EIP',
  },
  {
    label: 'MATCHED SUM',
    value: '$7.30 / MO',
    note: '3 unassociated EIP rows',
  },
  {
    label: 'LIFECYCLE',
    value: 'HUMAN-GATED',
    note: 'Open → Approved → Resolved',
  },
];

export function WorkstationSpecimenStage({
  activeView,
  src,
  alt,
  onExpand,
}: {
  activeView: 'overview' | 'findings';
  src: string;
  alt: string;
  onExpand: () => void;
}) {
  const [splitPct, setSplitPct] = React.useState(60);
  const [isDragging, setIsDragging] = React.useState(false);
  const stageRef = React.useRef<HTMLDivElement>(null);

  const specs = activeView === 'overview' ? OVERVIEW_BLUEPRINT_SPECS : FINDINGS_BLUEPRINT_SPECS;

  const updateFromClientX = (clientX: number) => {
    if (!stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setSplitPct(Math.max(0, Math.min(100, pct)));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
    updateFromClientX(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    updateFromClientX(e.clientX);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setIsDragging(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setSplitPct((p) => Math.max(0, p - 8));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      setSplitPct((p) => Math.min(100, p + 8));
    } else if (e.key === 'Home') {
      e.preventDefault();
      setSplitPct(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setSplitPct(100);
    }
  };

  const presets: { label: string; value: number }[] = [
    { label: 'Audit Layer', value: 0 },
    { label: 'Split', value: 60 },
    { label: 'Live UI', value: 100 },
  ];

  const activePreset =
    splitPct <= 5 ? 0 : splitPct >= 95 ? 100 : Math.abs(splitPct - 60) <= 8 ? 60 : -1;

  return (
    <div className="fs-specimen-stage flex-1 flex flex-col justify-between gap-4 p-4 sm:p-6">
      {/* Main curtain comparison frame */}
      <div
        ref={stageRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onDoubleClick={onExpand}
        className="fs-specimen-plate relative w-full overflow-hidden border border-[#0755B5]/35 dark:border-[#8FBAED]/35 bg-[#0755B5] dark:bg-[#061D3B] select-none touch-none cursor-ew-resize"
      >
        {/* Underlayer: Authentic Cobalt Cyanotype Blueprint + Right-Edge Audit Ledger */}
        <div aria-hidden="true" className="relative w-full">
          <img
            src={src}
            alt=""
            width={1440}
            height={900}
            decoding="async"
            draggable={false}
            className="w-full h-auto block fs-blueprint-xray-img"
          />

          {/* Blueprint drafting grid overlay */}
          <div className="pointer-events-none absolute inset-0 fs-grid-pattern opacity-40" />

          {/* Crisp top/bottom technical blueprint bars */}
          <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between gap-3 bg-[#042350]/86 dark:bg-[#04142B]/90 border-b border-[#F4F2E8]/30 px-3.5 py-2 text-[#F4F2E8]">
            <span className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-[#F4F2E8]">
              BLUEPRINT AUDIT · {activeView === 'overview' ? 'OVERVIEW' : 'FINDINGS LEDGER'}
            </span>
            <span className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-[#F4F2E8]/85">
              {activeView === 'overview' ? 'READ-ONLY IAM' : 'DETERMINISTIC SCHEMA'}
            </span>
          </div>

          {/* Right-anchored vertical audit proof column — fully visible at default 60% split */}
          <div className="pointer-events-none absolute right-3 sm:right-4 top-1/2 -translate-y-1/2 w-[32%] min-w-[168px] max-w-[238px] border border-[#F4F2E8]/45 bg-[#042350]/88 dark:bg-[#04142B]/92 divide-y divide-dashed divide-[#F4F2E8]/30 text-[#F4F2E8] shadow-[0_12px_28px_rgba(2,14,34,0.38)]">
            {specs.map((spec) => (
              <div key={spec.label} className="px-3 py-2.5 sm:px-3.5 sm:py-3">
                <p className="font-mono text-[8.5px] uppercase tracking-[0.14em] text-[#F4F2E8]/72">
                  {spec.label}
                </p>
                <p className="mt-0.5 font-pixel text-[15px] sm:text-[18px] leading-tight text-[#FFFFFF]">
                  {spec.value}
                </p>
                <p className="mt-0.5 font-mono text-[9.5px] leading-tight text-[#F4F2E8]/82">
                  {spec.note}
                </p>
              </div>
            ))}
          </div>

          <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between gap-3 bg-[#042350]/86 dark:bg-[#04142B]/90 border-t border-[#F4F2E8]/30 px-3.5 py-2 font-mono text-[9.5px] uppercase tracking-[0.12em] text-[#F4F2E8]/90">
            <span>
              {activeView === 'overview'
                ? 'FORMULA: Σ (730H × RATE) − TARGET'
                : 'ROW AUDIT: 730 × $0.005 = $3.65 / MO'}
            </span>
            <span className="hidden sm:inline">DOUBLE-CLICK TO EXPAND</span>
          </div>
        </div>

        {/* Upper Layer: Pristine Real FinSight Workstation Screenshot */}
        <div
          className={cn(
            'pointer-events-none absolute inset-0 bg-white',
            isDragging ? 'fs-curtain-dragging' : 'fs-curtain-smooth'
          )}
          style={{ clipPath: `inset(0 ${100 - splitPct}% 0 0)` }}
        >
          <img
            src={src}
            alt={alt}
            width={1440}
            height={900}
            fetchPriority="high"
            decoding="async"
            draggable={false}
            className="w-full h-full object-cover object-left-top block"
          />
        </div>

        {/* Vertical Wipe Divider Line + Accessible Drag Handle */}
        <div
          role="slider"
          tabIndex={0}
          aria-label="Reveal blueprint audit layer behind workstation screenshot"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(splitPct)}
          onKeyDown={handleKeyDown}
          style={{ left: `${splitPct}%` }}
          className={cn(
            'absolute inset-y-0 z-20 -translate-x-1/2 flex flex-col items-center justify-center focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F4F2E8]',
            isDragging ? 'fs-curtain-dragging' : 'transition-[left] duration-[380ms] ease-[cubic-bezier(0.22,1,0.36,1)]'
          )}
        >
          <span aria-hidden="true" className="w-[2px] flex-1 bg-[#F4F2E8] shadow-[0_0_0_1px_rgba(7,85,181,0.75)]" />
          <span
            aria-hidden="true"
            className="flex h-9 w-7 items-center justify-center border border-[#F4F2E8] bg-[#0755B5] text-[#F4F2E8] font-mono text-[11px] font-bold shadow-[0_6px_18px_rgba(4,24,54,0.45)]"
          >
            ‹›
          </span>
          <span aria-hidden="true" className="w-[2px] flex-1 bg-[#F4F2E8] shadow-[0_0_0_1px_rgba(7,85,181,0.75)]" />
        </div>
      </div>

      {/* Quiet bottom preset strip */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-mono text-[10px] uppercase tracking-[0.11em] text-[#0755B5]/80 dark:text-[#8FBAED]/85">
          Drag divider to compare live UI &amp; deterministic audit layer
        </span>

        <div
          role="group"
          aria-label="Blueprint curtain position presets"
          className="inline-flex border border-[#0755B5]/30 dark:border-[#8FBAED]/30 bg-[#FAF8F1] dark:bg-[#0B213E]"
        >
          {presets.map((preset, idx) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => setSplitPct(preset.value)}
              aria-pressed={activePreset === preset.value}
              className={cn(
                'px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.08em] transition-colors cursor-pointer whitespace-nowrap',
                idx > 0 && 'border-l border-[#0755B5]/25 dark:border-[#8FBAED]/25',
                activePreset === preset.value
                  ? 'bg-[#0755B5] text-[#F4F2E8] dark:bg-[#F4F2E8] dark:text-[#061529]'
                  : 'text-[#0755B5] hover:bg-[#0755B5]/10 dark:text-[#CBD9EC] dark:hover:bg-[#F4F2E8]/10'
              )}
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}


