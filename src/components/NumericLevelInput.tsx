import React, { useEffect, useState } from 'react';

interface NumericLevelInputProps {
  value: number;
  min: number;
  max: number;
  onCommit: (next: number) => void;
  className?: string;
  ariaLabel?: string;
}

/**
 * Mobile-friendly numeric level input:
 * - Opens numeric keypad via inputMode="numeric" without browser type="number" quirks
 * - Allows fully deleting all digits while typing (no premature mid-keystroke clamping)
 * - Live-updates parent whenever typed value is within [min, max]; clamps cleanly on blur/Enter
 */
export const NumericLevelInput: React.FC<NumericLevelInputProps> = ({
  value,
  min,
  max,
  onCommit,
  className = '',
  ariaLabel,
}) => {
  const [draft, setDraft] = useState<string>(String(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setDraft(String(value));
    }
  }, [value, focused]);

  const commitDraft = (raw: string) => {
    const cleaned = raw.replace(/[^0-9]/g, '');
    if (cleaned === '') {
      const fallback = Math.max(min, Math.min(max, value));
      setDraft(String(fallback));
      onCommit(fallback);
      return;
    }
    const parsed = Math.max(min, Math.min(max, parseInt(cleaned, 10)));
    setDraft(String(parsed));
    onCommit(parsed);
  };

  return (
    <input
      type="text"
      inputMode="numeric"
      pattern="[0-9]*"
      aria-label={ariaLabel}
      value={draft}
      onFocus={(e) => {
        setFocused(true);
        e.currentTarget.select();
      }}
      onChange={(e) => {
        const digitsOnly = e.target.value.replace(/[^0-9]/g, '').slice(0, 3);
        setDraft(digitsOnly);
        if (digitsOnly !== '') {
          const n = parseInt(digitsOnly, 10);
          if (n >= min && n <= max) {
            onCommit(n);
          }
        }
      }}
      onBlur={() => {
        setFocused(false);
        commitDraft(draft);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.currentTarget.blur();
        }
      }}
      className={className}
    />
  );
};
