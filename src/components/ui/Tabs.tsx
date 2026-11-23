import React from 'react';
import { cn } from '../../lib/utils';

export interface TabItem {
  id: string;
  label: string;
  icon?: React.ReactNode;
  badge?: string | number;
  disabled?: boolean;
}

export interface TabsProps {
  items: TabItem[];
  value: string;
  onChange: (id: string) => void;
  variant?: 'underline' | 'pill';
  size?: 'sm' | 'md';
  className?: string;
}

export const Tabs: React.FC<TabsProps> = ({
  items,
  value,
  onChange,
  variant = 'underline',
  size = 'md',
  className,
}) => {
  return (
    <div
      role="tablist"
      className={cn(
        'flex items-center gap-1 overflow-x-auto overflow-y-hidden',
        variant === 'underline'
          ? 'border-b border-hairline gap-4'
          : 'p-1 rounded-lg bg-sidebar border border-hairline w-fit',
        className,
      )}
    >
      {items.map((item) => {
        const active = item.id === value;
        return (
          <button
            key={item.id}
            role="tab"
            type="button"
            aria-selected={active}
            disabled={item.disabled}
            onClick={() => onChange(item.id)}
            className={cn(
              'inline-flex items-center gap-1.5 font-medium whitespace-nowrap transition-colors focus-visible:outline-none disabled:opacity-40 disabled:pointer-events-none',
              size === 'sm' ? 'text-xs' : 'text-sm',
              variant === 'underline'
                ? cn(
                    'pb-2.5 pt-1 border-b-2',
                    active
                      ? 'border-accent text-ink'
                      : 'border-transparent text-muted hover:text-ink',
                  )
                : cn(
                    'px-2.5 py-1 rounded-md',
                    active
                      ? 'bg-surface text-ink shadow-subtle'
                      : 'text-muted hover:text-ink',
                  ),
            )}
          >
            {item.icon && <span className="shrink-0 flex items-center">{item.icon}</span>}
            <span>{item.label}</span>
            {item.badge !== undefined && (
              <span
                className={cn(
                  'px-1.5 py-0.5 text-[10px] rounded-full tabular-nums leading-none',
                  active
                    ? 'bg-accent-soft text-accent'
                    : 'bg-hairline/70 text-muted',
                )}
              >
                {item.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
};
