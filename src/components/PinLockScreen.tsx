import React, { useCallback, useEffect, useState } from 'react';
import { Delete, Lock, ShieldCheck } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { cn } from '../lib/utils';
import { BrandLogo } from './BrandLogo';
import { Button } from './ui';

export const PinLockScreen: React.FC = () => {
  const { settings, unlock } = useApp();
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);

  const handleSubmit = useCallback(
    async (candidate: string = pin) => {
      if (!candidate || verifying) return;
      setVerifying(true);
      setError(null);
      try {
        const ok = await unlock(candidate);
        if (!ok) {
          setError('Incorrect PIN. Please try again.');
          setPin('');
        }
      } finally {
        setVerifying(false);
      }
    },
    [pin, unlock, verifying],
  );

  const appendDigit = useCallback(
    (digit: string) => {
      if (verifying) return;
      setError(null);
      setPin((prev) => (prev.length >= 8 ? prev : prev + digit));
    },
    [verifying],
  );

  const backspace = useCallback(() => {
    if (verifying) return;
    setError(null);
    setPin((prev) => prev.slice(0, -1));
  }, [verifying]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        appendDigit(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        backspace();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        void handleSubmit(pin);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [appendDigit, backspace, handleSubmit, pin]);

  const keypadDigits = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

  return (
    <div className="fixed inset-0 z-[80] bg-canvas text-ink flex items-center justify-center p-6">
      <div className="w-full max-w-xs rounded-2xl bg-surface border border-hairline shadow-popover p-6 text-center space-y-5">
        <div className="flex flex-col items-center gap-2">
          <BrandLogo size={42} className="mx-auto shadow-subtle rounded-xl" />
          <span className="inline-flex items-center gap-1 text-[11px] font-medium uppercase tracking-wider text-muted">
            <Lock className="w-3 h-3" />
            Selo
          </span>
        </div>

        <div>
          <h1 className="text-base font-semibold text-ink tracking-tight">
            Workspace Locked
          </h1>
          <p className="text-xs text-muted mt-1">
            Enter passcode to unlock {settings.userName ? `${settings.userName}'s` : 'your'} workspace
          </p>
        </div>

        {/* PIN Dots Display */}
        <div className="flex items-center justify-center gap-2 min-h-[28px]">
          {Array.from({ length: Math.max(4, pin.length) }).map((_, i) => (
            <span
              key={i}
              className={cn(
                'w-3 h-3 rounded-full border transition-all',
                i < pin.length
                  ? 'bg-accent border-accent scale-105'
                  : 'bg-sidebar border-hairline',
              )}
            />
          ))}
        </div>

        {error && (
          <p className="text-xs text-red-600 dark:text-red-400">{error}</p>
        )}

        {/* Tactile Keypad */}
        <div className="grid grid-cols-3 gap-2">
          {keypadDigits.map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => appendDigit(d)}
              className="h-11 rounded-xl border border-hairline bg-sidebar/50 hover:bg-sidebar text-sm font-medium text-ink tabular-nums transition-colors active:scale-95"
            >
              {d}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setPin('');
              setError(null);
            }}
            className="h-11 rounded-xl border border-hairline bg-sidebar/30 hover:bg-sidebar text-xs font-medium text-muted hover:text-ink transition-colors"
          >
            Clear
          </button>
          <button
            type="button"
            onClick={() => appendDigit('0')}
            className="h-11 rounded-xl border border-hairline bg-sidebar/50 hover:bg-sidebar text-sm font-medium text-ink tabular-nums transition-colors active:scale-95"
          >
            0
          </button>
          <button
            type="button"
            onClick={backspace}
            aria-label="Backspace"
            className="h-11 rounded-xl border border-hairline bg-sidebar/30 hover:bg-sidebar flex items-center justify-center text-muted hover:text-ink transition-colors"
          >
            <Delete className="w-4 h-4" />
          </button>
        </div>

        <Button
          variant="primary"
          className="w-full"
          loading={verifying}
          disabled={pin.length < 4}
          leftIcon={<ShieldCheck className="w-4 h-4" />}
          onClick={() => void handleSubmit(pin)}
        >
          Unlock Workspace
        </Button>
      </div>
    </div>
  );
};
