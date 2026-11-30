/** Descriptive statistics shared by aggregation and plot-summary layers. */
export interface DescriptiveStatistics {
  count: number
  /** First finite value in input order (not sorted). Null when count is 0. */
  first: number | null
  /** Second finite value in input order (not sorted). Null when count < 2. */
  second: number | null
  /** Last finite value in input order (not sorted). Null when count is 0. */
  last: number | null
  min: number | null
  max: number | null
  mean: number | null
  median: number | null
  std: number | null
  sem: number | null
  cv: number | null
}

export interface QuartileStatistics {
  q1: number | null
  q3: number | null
  iqr: number | null
}

function quantile(sorted: readonly number[], probability: number): number | null {
  if (!sorted.length) return null
  const position = (sorted.length - 1) * probability
  const lower = Math.floor(position)
  const fraction = position - lower
  return sorted[lower]! + ((sorted[lower + 1] ?? sorted[lower]!) - sorted[lower]!) * fraction
}

/** Calculate linear-interpolated Q1, Q3, and IQR over finite values. */
export function quartileStatistics(values: readonly number[]): QuartileStatistics {
  const finite = values.filter(Number.isFinite).sort((a, b) => a - b)
  const q1 = quantile(finite, 0.25)
  const q3 = quantile(finite, 0.75)
  return { q1, q3, iqr: q1 === null || q3 === null ? null : q3 - q1 }
}

/**
 * Calculate pandas-compatible sample statistics over finite values.
 *
 * `first` / `second` / `last` preserve input order among finite values.
 * Median (and min/max via sorted ends) use a sorted copy; do not sort the
 * positional picks.
 */
export function descriptiveStatistics(
  values: readonly number[],
  cvEpsilon = 1e-10,
): DescriptiveStatistics {
  const ordered = values.filter(Number.isFinite)
  const count = ordered.length
  const first = count > 0 ? ordered[0]! : null
  const second = count > 1 ? ordered[1]! : null
  const last = count > 0 ? ordered[count - 1]! : null
  if (count === 0) {
    return {
      count, first, second, last,
      min: null, max: null, mean: null, median: null, std: null, sem: null, cv: null,
    }
  }
  const sorted = [...ordered].sort((a, b) => a - b)
  const sum = ordered.reduce((total, value) => total + value, 0)
  const mean = sum / count
  const middle = Math.floor(count / 2)
  const median =
    count % 2 === 0 ? (sorted[middle - 1]! + sorted[middle]!) / 2 : sorted[middle]!
  let std: number | null = null
  let sem: number | null = null
  let cv: number | null = null
  if (count > 1) {
    const variance = ordered.reduce((total, value) => total + (value - mean) ** 2, 0) / (count - 1)
    std = Math.sqrt(variance)
    sem = std / Math.sqrt(count)
    if (Math.abs(mean) >= cvEpsilon) cv = std / mean
  }
  return {
    count, first, second, last,
    min: sorted[0]!, max: sorted[count - 1]!, mean, median, std, sem, cv,
  }
}
