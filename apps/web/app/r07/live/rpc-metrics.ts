type Summary = { count: number; errors: Record<string, number>; samples: number[] };

export function rpcMetrics(enabled: () => boolean, label: string) {
  const entries = new Map<string, Summary>();
  let total = 0;
  return (operation: string, started: number, error?: string) => {
    if (!enabled()) return;
    const stats = entries.get(operation) ?? { count: 0, errors: {}, samples: [] };
    stats.count++;
    if (error) stats.errors[error] = (stats.errors[error] ?? 0) + 1;
    else {
      stats.samples.push(Math.round(performance.now() - started));
      if (stats.samples.length > 100) stats.samples.shift();
    }
    entries.set(operation, stats);
    if (label === "terminal-phases" || ++total % 40 === 0) {
      console.info(label, Object.fromEntries([...entries].map(([name, row]) => {
        const sorted = [...row.samples].sort((a, b) => a - b);
        const percentile = (p: number) => sorted.length >= 20 ? sorted[Math.ceil(sorted.length * p) - 1] : undefined;
        return [name, { count: row.count, errors: row.errors, sampleCount: sorted.length,
          lastMs: row.samples.at(-1), p50Ms: percentile(0.5), p95Ms: percentile(0.95) }];
      })));
    }
  };
}
