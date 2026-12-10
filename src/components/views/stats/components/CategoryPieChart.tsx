'use client';

import React, { useMemo } from 'react';
import { PieChart as PieChartIcon } from 'lucide-react';
import {
  PieChart,
  Pie,
  Cell,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import { useChartTooltip } from './shared/ChartTooltip';
import { ChartCard } from './shared/ChartCard';
import {
  CHART_COLORS,
  PIE_CONFIG,
  CHART_HEIGHTS,
} from '../config/chartConfig';

interface CategoryDataPoint {
  name: string;
  value: number;
}

interface CategoryPieChartProps {
  data: CategoryDataPoint[];
  formatCurrency: (amount: number) => string;
}

// Se muestran por separado las categorías con al menos 3 % del total (hasta 6).
// El resto se agrupa en "Otras categorías", nombre distinto de la categoría real
// "Otros". Slices y leyenda comparten este conjunto y los mismos colores.
export const MIN_SLICE_SHARE = 0.03;
export const MAX_PIE_SLICES = 6;
export const OTHER_CATEGORIES_LABEL = 'Otras categorías';

export function buildPieSlices(data: CategoryDataPoint[]): CategoryDataPoint[] {
  const sorted = data.filter((d) => d.value > 0).sort((a, b) => b.value - a.value);
  const total = sorted.reduce((sum, item) => sum + item.value, 0);
  if (total <= 0) return sorted;
  const main: CategoryDataPoint[] = [];
  for (const item of sorted) {
    if (main.length < MAX_PIE_SLICES && item.value / total >= MIN_SLICE_SHARE) main.push(item);
  }
  const rest = sorted.filter((item) => !main.includes(item));
  if (rest.length === 0) return main;
  // Una sola categoría restante se muestra con su nombre real.
  if (rest.length === 1) return [...main, rest[0]];
  const restValue = rest.reduce((sum, item) => sum + item.value, 0);
  return [...main, { name: OTHER_CATEGORIES_LABEL, value: restValue }];
}

export const sliceColor = (item: CategoryDataPoint, index: number) =>
  item.name === OTHER_CATEGORIES_LABEL || index >= CHART_COLORS.length - 1
    ? CHART_COLORS[CHART_COLORS.length - 1]
    : CHART_COLORS[index % (CHART_COLORS.length - 1)];

/**
 * Gráfico de Distribución por Categoría
 * Donut chart con leyenda de las categorías principales + "Otras categorías"
 */
export const CategoryPieChart: React.FC<CategoryPieChartProps> = ({
  data,
  formatCurrency,
}) => {
  const CustomTooltip = useChartTooltip(formatCurrency);
  const hasData = data.length > 0;
  const chartData = useMemo(() => buildPieSlices(data), [data]);
  const total = chartData.reduce((sum, item) => sum + item.value, 0);
  const chartLabel = `Distribución de gastos por categoría. Total ${formatCurrency(total)} en ${chartData.length} grupos.`;

  return (
    <ChartCard title="Gastos por Categoría" subtitle="Historial completo" icon={PieChartIcon}>
      {hasData ? (
        <>
          <div className="flex justify-center" role="img" aria-label={chartLabel}>
            <ResponsiveContainer
              width="100%"
              height={CHART_HEIGHTS.small}
              className="max-w-[300px] mx-auto"
            >
              <PieChart>
                <Pie
                  data={chartData as Array<{ name: string; value: number; [key: string]: unknown }>}
                  cx="50%"
                  cy="50%"
                  innerRadius={PIE_CONFIG.innerRadius}
                  outerRadius={PIE_CONFIG.outerRadius}
                  paddingAngle={PIE_CONFIG.paddingAngle}
                  dataKey="value"
                >
                  {chartData.map((item, index) => (
                    <Cell
                      key={`cell-${item.name}`}
                      fill={sliceColor(item, index)}
                    />
                  ))}
                </Pie>
                <Tooltip content={<CustomTooltip />} />
              </PieChart>
            </ResponsiveContainer>
          </div>

          {/* Leyenda: mismo conjunto (principales + "Otras categorías") y mismos colores que las porciones */}
          <ul className="mt-4 space-y-2">
            {chartData.map((item, index) => (
              <li key={item.name} className="flex items-center justify-between text-sm">
                <div className="flex items-center gap-2">
                  <span
                    className="w-3 h-3 rounded-full flex-shrink-0"
                    style={{ backgroundColor: sliceColor(item, index) }}
                    aria-hidden="true"
                  />
                  <span className="text-muted-foreground">{item.name}</span>
                </div>
                <span className="font-medium font-mono tabular-nums text-foreground">
                  {formatCurrency(item.value)}
                </span>
              </li>
            ))}
          </ul>

          {/* Tabla accesible con las cifras exactas */}
          <table className="sr-only">
            <caption>Gastos por categoría</caption>
            <thead>
              <tr>
                <th scope="col">Categoría</th>
                <th scope="col">Monto</th>
              </tr>
            </thead>
            <tbody>
              {chartData.map((item) => (
                <tr key={item.name}>
                  <th scope="row">{item.name}</th>
                  <td>{formatCurrency(item.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : (
        <EmptyState />
      )}
    </ChartCard>
  );
};

const EmptyState: React.FC = () => (
  <div className="text-center py-12 text-muted-foreground">
    <PieChartIcon size={48} className="mx-auto mb-3 opacity-30" aria-hidden="true" />
    <p className="text-sm">No hay datos de gastos</p>
  </div>
);
