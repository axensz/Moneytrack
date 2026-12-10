import React from 'react';
import { ShimmerSkeleton } from '@/components/unlumen-ui/shimmer-skeleton';

/**
 * Esqueleto sereno de columna única alineado al encabezado, pestañas y resumen mensual.
 */
export const PlanSkeleton: React.FC = () => (
  <div className="space-y-5" role="status" aria-busy="true" aria-label="Cargando plan financiero">
    <div className="flex items-center justify-between gap-2" aria-hidden="true">
      <div className="flex items-center gap-2.5">
        <ShimmerSkeleton className="h-8 w-8" rounded="lg" />
        <ShimmerSkeleton className="h-5 w-40" />
      </div>
      <ShimmerSkeleton className="h-9 w-28" rounded="lg" />
    </div>
    <ShimmerSkeleton className="h-10 w-72" rounded="lg" aria-hidden="true" />
    <div className="card space-y-4" aria-hidden="true">
      <ShimmerSkeleton className="h-14 w-56" rounded="lg" />
      <ShimmerSkeleton className="h-2 w-full" rounded="full" />
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
        {[0, 1, 2].map(i => <ShimmerSkeleton key={i} className="h-12" rounded="lg" />)}
      </div>
    </div>
  </div>
);
