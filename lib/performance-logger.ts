// ============================================================
// Performance Logger
// Lightweight instrumentation for dev-time profiling.
// Logs: page load timings, API request latency, cache hit/miss.
// Production-safe: no-op unless localStorage flag is set.
// ============================================================

const LOG_ENABLED_KEY = 'learniny_perf_log';

// Timers stored by label
const timers = new Map<string, number>();

function isEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return localStorage.getItem(LOG_ENABLED_KEY) === '1';
  } catch {
    return false;
  }
}

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function elapsed(startMs: number): string {
  const ms = now() - startMs;
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}

// ============================================================
// Public API
// ============================================================

/** Enable performance logging for this session. */
export function enablePerfLog(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(LOG_ENABLED_KEY, '1');
  } catch {
    // ignore
  }
}

/** Disable performance logging. */
export function disablePerfLog(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(LOG_ENABLED_KEY);
  } catch {
    // ignore
  }
}

/**
 * Start a named timer.
 * Returns a stop function that logs the elapsed time.
 *
 * Usage:
 *   const stop = perfStart('loadBootstrap');
 *   await doWork();
 *   stop(); // logs: [Perf] loadBootstrap: 234ms
 */
export function perfStart(label: string): () => void {
  const startMs = now();
  timers.set(label, startMs);

  return () => {
    timers.delete(label);
    if (isEnabled()) {
      console.log(
        `%c[Perf] %c${label} %c${elapsed(startMs)}`,
        'color: #00FF9D; font-weight: bold;',
        'color: #aaa;',
        'color: #00E5FF;',
      );
    }
  };
}

/**
 * Measure an async operation and log its duration.
 *
 * Usage:
 *   const data = await perfMeasure('fetchBootstrap', () => fetch('/api/bootstrap').then(r => r.json()));
 */
export async function perfMeasure<T>(label: string, fn: () => Promise<T>): Promise<T> {
  const startMs = now();
  try {
    const result = await fn();
    if (isEnabled()) {
      console.log(
        `%c[Perf] %c${label} %c${elapsed(startMs)}`,
        'color: #00FF9D; font-weight: bold;',
        'color: #aaa;',
        'color: #00E5FF;',
      );
    }
    return result;
  } catch (err) {
    if (isEnabled()) {
      console.log(
        `%c[Perf] %c${label} %cFAILED after ${elapsed(startMs)}`,
        'color: #FF3366; font-weight: bold;',
        'color: #aaa;',
        'color: #FF3366;',
      );
    }
    throw err;
  }
}

/**
 * Log a one-shot event with value.
 *
 * Usage:
 *   perfLog('cacheHit', { key: 'bootstrap', age: 1200 });
 */
export function perfLog(label: string, detail?: Record<string, unknown>): void {
  if (!isEnabled()) return;
  console.log(
    `%c[Perf] %c${label}`,
    'color: #C9A15D; font-weight: bold;',
    'color: #aaa;',
    detail ?? '',
  );
}

/**
 * Log page load navigation timing (if available).
 * Call once on app mount.
 */
export function logPageLoadTiming(): void {
  if (!isEnabled() || typeof window === 'undefined') return;
  const nav = performance?.getEntriesByType?.('navigation')?.[0] as PerformanceNavigationTiming | undefined;
  if (!nav) return;

  console.log(
    `%c[Perf] %cPage Load %cDNS:${nav.domainLookupEnd - nav.domainLookupStart}ms TCP:${nav.connectEnd - nav.connectStart}ms TTFB:${nav.responseStart - nav.requestStart}ms DOM:${nav.domContentLoadedEventEnd - nav.fetchStart}ms`,
    'color: #00FF9D; font-weight: bold;',
    'color: #aaa;',
    'color: #C9A15D;',
  );
}
