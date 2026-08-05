import React from 'react';

interface Props {
  className?: string;
  height?: number | string;
  width?: number | string;
  rounded?: string;
}

/** Shimmer skeleton for loading states */
export const Skeleton: React.FC<Props> = ({
  className = '',
  height = 16,
  width = '100%',
  rounded = '6px',
}) => (
  <div
    className={className}
    style={{
      height,
      width,
      borderRadius: rounded,
      background: 'linear-gradient(90deg, rgba(255,255,255,0.04) 25%, rgba(255,255,255,0.08) 50%, rgba(255,255,255,0.04) 75%)',
      backgroundSize: '200% 100%',
      animation: 'shimmer 1.5s ease-in-out infinite',
    }}
  />
);

/** A card-shaped skeleton block */
export const CardSkeleton: React.FC<{ rows?: number }> = ({ rows = 3 }) => (
  <div
    className="p-3 rounded-xl space-y-2.5"
    style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)' }}
  >
    <Skeleton height={14} width="60%" />
    {Array.from({ length: rows - 1 }).map((_, i) => (
      <Skeleton key={i} height={11} width={i === rows - 2 ? '40%' : '85%'} />
    ))}
  </div>
);

/** Panel-level loading state */
export const PanelSkeleton: React.FC = () => (
  <div className="p-3 space-y-2.5">
    {/* Header */}
    <div className="flex items-center justify-between mb-4">
      <Skeleton height={14} width={120} />
      <Skeleton height={22} width={50} rounded="100px" />
    </div>
    <CardSkeleton rows={3} />
    <CardSkeleton rows={4} />
    <CardSkeleton rows={2} />
  </div>
);
