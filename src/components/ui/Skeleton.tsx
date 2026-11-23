import React from 'react';
import { cn } from '../../lib/utils';

export interface SkeletonProps {
  className?: string;
  lines?: number;
  circle?: boolean;
}

export const Skeleton: React.FC<SkeletonProps> = ({
  className,
  lines = 1,
  circle = false,
}) => {
  if (circle) {
    return (
      <div
        className={cn(
          'animate-pulse rounded-full bg-hairline/70',
          className || 'w-8 h-8',
        )}
      />
    );
  }

  if (lines > 1) {
    return (
      <div className="space-y-2">
        {Array.from({ length: lines }).map((_, idx) => (
          <div
            key={idx}
            className={cn(
              'animate-pulse rounded-md bg-hairline/70 h-3.5',
              idx === lines - 1 ? 'w-3/4' : 'w-full',
              className,
            )}
          />
        ))}
      </div>
    );
  }

  return (
    <div
      className={cn(
        'animate-pulse rounded-md bg-hairline/70 h-4 w-full',
        className,
      )}
    />
  );
};

export const SkeletonCard: React.FC<{ className?: string; rows?: number }> = ({
  className,
  rows = 3,
}) => (
  <div
    className={cn(
      'rounded-xl bg-surface border border-hairline p-4 space-y-3',
      className,
    )}
  >
    <Skeleton className="h-4 w-1/3" />
    <Skeleton lines={rows} />
  </div>
);
