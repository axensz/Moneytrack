import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  CategoryPieChart,
  buildPieSlices,
  sliceColor,
  OTHER_CATEGORIES_LABEL,
} from '../../components/views/stats/components/CategoryPieChart';

describe('buildPieSlices', () => {
  it('muestra individualmente las categorías con al menos 3 % y agrupa el resto como "Otras categorías"', () => {
    const slices = buildPieSlices([
      { name: 'Compras', value: 500 },
      { name: 'Otros', value: 300 },
      { name: 'Comida', value: 100 },
      { name: 'Café', value: 10 },
      { name: 'Taxi', value: 10 },
    ]);
    expect(slices.map((s) => s.name)).toEqual(['Compras', 'Otros', 'Comida', OTHER_CATEGORIES_LABEL]);
    expect(slices[3].value).toBe(20);
  });

  it('no mezcla la categoría real "Otros" con el agrupado', () => {
    const slices = buildPieSlices([{ name: 'Otros', value: 100 }]);
    expect(slices).toEqual([{ name: 'Otros', value: 100 }]);
  });

  it('limita a 6 porciones individuales', () => {
    const data = Array.from({ length: 9 }, (_, i) => ({ name: `C${i}`, value: 100 - i }));
    const slices = buildPieSlices(data);
    expect(slices).toHaveLength(7);
    expect(slices[6]).toEqual({ name: OTHER_CATEGORIES_LABEL, value: 100 - 6 + 100 - 7 + 100 - 8 });
  });

  it('una sola categoría pequeña restante conserva su nombre', () => {
    const slices = buildPieSlices([{ name: 'A', value: 990 }, { name: 'B', value: 10 }]);
    expect(slices.map((s) => s.name)).toEqual(['A', 'B']);
  });
});

describe('sliceColor', () => {
  it('no repite colores entre porciones, incluida la 7.ª con nombre real', () => {
    const data = Array.from({ length: 7 }, (_, i) => ({ name: `C${i}`, value: 100 }));
    const slices = [...buildPieSlices(data)];
    const colors = slices.map((s, i) => sliceColor(s, i));
    expect(new Set(colors).size).toBe(colors.length);
  });
});

describe('CategoryPieChart leyenda', () => {
  it('lista montos y "Otras categorías" distinto de "Otros"', () => {
    render(
      <CategoryPieChart
        formatCurrency={(v) => `$${v}`}
        data={[
          { name: 'Otros', value: 500 },
          { name: 'A', value: 400 },
          { name: 'B', value: 5 },
          { name: 'C', value: 5 },
        ]}
      />
    );
    expect(screen.getAllByText(OTHER_CATEGORIES_LABEL).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Otros').length).toBeGreaterThan(0);
    expect(screen.getAllByText('$10').length).toBeGreaterThan(0);
  });
});
