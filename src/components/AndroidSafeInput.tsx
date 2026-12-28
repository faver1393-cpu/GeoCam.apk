import React, {useEffect, useRef} from 'react';

export interface AndroidSafeInputProps
  extends Omit<
    React.InputHTMLAttributes<HTMLInputElement>,
    'value' | 'defaultValue' | 'onChange'
  > {
  value: string;
  onValueChange: (nextValue: string) => void;
  /**
   * Debounce delay (ms) before notifying parent while typing.
   * Set to 0 for lightweight local-state forms; use 140–200ms for heavy parent states.
   * Always flushes synchronously on blur, Enter, and unmount.
   */
  debounceMs?: number;
  /** Optional normalization applied when committing (and on blur) without fighting Android IME mid-keystroke. */
  transformOnCommit?: (raw: string) => string;
}

/**
 * Android WebView / Samsung Keyboard / Gboard IME-safe text input.
 *
 * Why this exists:
 * Standard React controlled `<input value={state} />` re-assigns `el.value` on parent re-renders.
 * On Android WebView (especially Samsung Keyboard & Gboard with active IME composing spans),
 * React rewriting `el.value` mid-composition or after a heavy parent re-render desynchronizes
 * Android's `InputConnection`, causing Backspace to lag or ignore taps until "Select All" is used.
 *
 * This component keeps the DOM `<input>` 100% uncontrolled while the user types/deletes,
 * commits changes smoothly (debounced or immediate) without ever touching `el.value`,
 * and still syncs external programmatic changes (autofill, voice dictation, reset, token buttons).
 */
export const AndroidSafeInput: React.FC<AndroidSafeInputProps> = ({
  value,
  onValueChange,
  debounceMs = 150,
  transformOnCommit,
  type = 'text',
  autoComplete,
  autoCorrect,
  spellCheck,
  onBlur,
  onKeyDown,
  onCompositionStart,
  onCompositionEnd,
  ...rest
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const timerRef = useRef<number | null>(null);
  const lastCommittedRef = useRef<string>(value);
  const onValueChangeRef = useRef(onValueChange);
  onValueChangeRef.current = onValueChange;
  const transformRef = useRef(transformOnCommit);
  transformRef.current = transformOnCommit;

  const clearTimer = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const commitNow = (rawVal: string, syncDomIfTransformed = false) => {
    clearTimer();
    const finalVal = transformRef.current ? transformRef.current(rawVal) : rawVal;
    if (syncDomIfTransformed && inputRef.current && inputRef.current.value !== finalVal) {
      inputRef.current.value = finalVal;
    }
    if (finalVal !== lastCommittedRef.current) {
      lastCommittedRef.current = finalVal;
      onValueChangeRef.current(finalVal);
    }
  };

  // Sync ONLY when parent changes `value` from outside (e.g. Google autofill, token insert, reset)
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    if (value !== lastCommittedRef.current) {
      lastCommittedRef.current = value;
      if (el.value !== value) {
        el.value = value;
      }
    }
  }, [value]);

  // Flush pending debounced edit if component unmounts (e.g., user hits Back / closes modal)
  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
        const el = inputRef.current;
        if (el) {
          const finalVal = transformRef.current ? transformRef.current(el.value) : el.value;
          if (finalVal !== lastCommittedRef.current) {
            lastCommittedRef.current = finalVal;
            onValueChangeRef.current(finalVal);
          }
        }
      }
    };
  }, []);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawVal = e.currentTarget.value;
    if (debounceMs <= 0) {
      commitNow(rawVal, false);
      return;
    }
    clearTimer();
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      const currentRaw = inputRef.current ? inputRef.current.value : rawVal;
      commitNow(currentRaw, false);
    }, debounceMs);
  };

  const handleBlur = (e: React.FocusEvent<HTMLInputElement>) => {
    commitNow(e.currentTarget.value, true);
    onBlur?.(e);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      commitNow(e.currentTarget.value, true);
    }
    onKeyDown?.(e);
  };

  const isStructuredType = type === 'email' || type === 'tel' || type === 'url';

  return (
    <input
      ref={inputRef}
      type={type}
      defaultValue={value}
      autoComplete={autoComplete ?? 'off'}
      autoCorrect={autoCorrect ?? (isStructuredType ? 'off' : undefined)}
      spellCheck={spellCheck ?? false}
      onChange={handleChange}
      onBlur={handleBlur}
      onKeyDown={handleKeyDown}
      onCompositionStart={onCompositionStart}
      onCompositionEnd={(e) => {
        // Ensure final composed character is queued cleanly after IME finishes
        handleChange(e as unknown as React.ChangeEvent<HTMLInputElement>);
        onCompositionEnd?.(e);
      }}
      {...rest}
    />
  );
};

export interface AndroidSafeTextareaProps
  extends Omit<
    React.TextareaHTMLAttributes<HTMLTextAreaElement>,
    'value' | 'defaultValue' | 'onChange'
  > {
  value: string;
  onValueChange: (nextValue: string) => void;
  debounceMs?: number;
}

export const AndroidSafeTextarea: React.FC<AndroidSafeTextareaProps> = ({
  value,
  onValueChange,
  debounceMs = 150,
  spellCheck,
  onBlur,
  onCompositionStart,
  onCompositionEnd,
  ...rest
}) => {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const timerRef = useRef<number | null>(null);
  const lastCommittedRef = useRef<string>(value);
  const onValueChangeRef = useRef(onValueChange);
  onValueChangeRef.current = onValueChange;

  const clearTimer = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const commitNow = (rawVal: string) => {
    clearTimer();
    if (rawVal !== lastCommittedRef.current) {
      lastCommittedRef.current = rawVal;
      onValueChangeRef.current(rawVal);
    }
  };

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    if (value !== lastCommittedRef.current) {
      lastCommittedRef.current = value;
      if (el.value !== value) {
        el.value = value;
      }
    }
  }, [value]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
        const el = textareaRef.current;
        if (el && el.value !== lastCommittedRef.current) {
          lastCommittedRef.current = el.value;
          onValueChangeRef.current(el.value);
        }
      }
    };
  }, []);

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const rawVal = e.currentTarget.value;
    if (debounceMs <= 0) {
      commitNow(rawVal);
      return;
    }
    clearTimer();
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      commitNow(textareaRef.current ? textareaRef.current.value : rawVal);
    }, debounceMs);
  };

  const handleBlur = (e: React.FocusEvent<HTMLTextAreaElement>) => {
    commitNow(e.currentTarget.value);
    onBlur?.(e);
  };

  return (
    <textarea
      ref={textareaRef}
      defaultValue={value}
      spellCheck={spellCheck ?? false}
      onChange={handleChange}
      onBlur={handleBlur}
      onCompositionStart={onCompositionStart}
      onCompositionEnd={(e) => {
        handleChange(e as unknown as React.ChangeEvent<HTMLTextAreaElement>);
        onCompositionEnd?.(e);
      }}
      {...rest}
    />
  );
};
