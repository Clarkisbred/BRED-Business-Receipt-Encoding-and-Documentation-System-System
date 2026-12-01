interface ModuleMetricChartPoint {
  label: string;
  value: number;
}

interface ModuleMetricChartProps {
  ariaLabel: string;
  points: ModuleMetricChartPoint[];
  formatValue?: (value: number) => string;
}

export function ModuleMetricChart({
  ariaLabel,
  points,
  formatValue = String,
}: ModuleMetricChartProps) {
  const chartMax = Math.max(...points.map((point) => Math.abs(point.value)), 1);

  return (
    <div className="module-metric-chart" role="img" aria-label={ariaLabel}>
      {points.map((point) => {
        const positive = point.value >= 0;
        return (
          <span
            className="module-metric-chart-item"
            key={point.label}
            title={`${point.label}: ${formatValue(point.value)}`}
          >
            <span
              className={`module-metric-chart-bar ${positive ? 'is-positive' : 'is-negative'}`}
              style={{ height: `${Math.max(8, (Math.abs(point.value) / chartMax) * 100)}%` }}
            />
            <small>{point.label}</small>
          </span>
        );
      })}
    </div>
  );
}
