import React, { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';

export const AERIS_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

export const AERIS_SPRING = {
  type: 'spring' as const,
  stiffness: 340,
  damping: 24,
  mass: 0.85,
};

export const AERIS_SNAPPY_SPRING = {
  type: 'spring' as const,
  stiffness: 460,
  damping: 28,
};

export function PageReveal({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const prefersReduced = useReducedMotion();
  return (
    <motion.div
      initial={prefersReduced ? false : { opacity: 0, y: 12, scale: 0.99 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={prefersReduced ? undefined : { opacity: 0, y: -8 }}
      transition={prefersReduced ? { duration: 0 } : AERIS_SPRING}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function StaggerSection({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const prefersReduced = useReducedMotion();
  return (
    <motion.div
      initial={prefersReduced ? false : 'hidden'}
      animate="visible"
      variants={{
        hidden: {},
        visible: {
          transition: {
            staggerChildren: 0.045,
          },
        },
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function StaggerItem({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const prefersReduced = useReducedMotion();
  return (
    <motion.div
      variants={
        prefersReduced
          ? undefined
          : {
              hidden: { opacity: 0, y: 12 },
              visible: {
                opacity: 1,
                y: 0,
                transition: AERIS_SPRING,
              },
            }
      }
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function HoverLift({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const prefersReduced = useReducedMotion();
  return (
    <motion.div
      whileHover={prefersReduced ? undefined : { y: -2 }}
      whileTap={prefersReduced ? undefined : { scale: 0.99 }}
      transition={AERIS_SNAPPY_SPRING}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function LivePulse({
  color = '#10B981',
  className,
}: {
  color?: string;
  className?: string;
}) {
  const prefersReduced = useReducedMotion();
  return (
    <span
      className={`relative inline-flex h-2.5 w-2.5 shrink-0 items-center justify-center ${className ?? ''}`}
      aria-hidden="true"
    >
      {!prefersReduced && (
        <motion.span
          animate={{ scale: [1, 2.1, 1], opacity: [0.6, 0, 0.6] }}
          transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
          className="absolute inset-0 rounded-full"
          style={{ backgroundColor: color }}
        />
      )}
      <span
        className="relative h-2 w-2 rounded-full"
        style={{ backgroundColor: color }}
      />
    </span>
  );
}

/**
 * Smoothly animates real numeric telemetry transitions using requestAnimationFrame.
 * Immediately snaps when prefers-reduced-motion is enabled.
 */
export function AnimatedNumber({
  value,
  decimals = 0,
  fallback = '—',
}: {
  value: number | null | undefined;
  decimals?: number;
  fallback?: string;
}) {
  const prefersReduced = useReducedMotion();
  const [display, setDisplay] = useState<number | null>(
    value !== null && value !== undefined && Number.isFinite(value) ? value : null
  );

  useEffect(() => {
    if (value === null || value === undefined || !Number.isFinite(value)) {
      setDisplay(null);
      return;
    }
    if (prefersReduced || display === null) {
      setDisplay(value);
      return;
    }

    const start = display;
    const end = value;
    if (Math.abs(end - start) < 0.001) return;

    const duration = 420;
    const startTime = performance.now();
    let rafId = 0;

    function step(now: number) {
      const t = Math.min(1, (now - startTime) / duration);
      // Cubic ease-out
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(start + (end - start) * eased);
      if (t < 1) {
        rafId = requestAnimationFrame(step);
      }
    }

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, prefersReduced]);

  if (display === null) return <>{fallback}</>;
  return <span className="tabular-nums">{display.toFixed(decimals)}</span>;
}
