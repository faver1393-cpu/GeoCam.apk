import React, {useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {Check, ChevronsUpDown, Search, X} from 'lucide-react';

export interface IosSelectOption {
  value: string;
  label: string;
  subtitle?: string;
  disabled?: boolean;
  dotColor?: string;
  icon?: React.ReactNode;
}

interface IosSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: IosSelectOption[];
  placeholder?: string;
  ariaLabel?: string;
  disabled?: boolean;
  variant?: 'light' | 'dark' | 'tinted' | 'compact';
  searchable?: boolean;
  searchPlaceholder?: string;
  menuTitle?: string;
  leadingIcon?: React.ReactNode;
  className?: string;
  menuAlign?: 'left' | 'right';
}

export const IosSelect: React.FC<IosSelectProps> = ({
  value,
  onChange,
  options,
  placeholder = 'Seleccionar...',
  ariaLabel,
  disabled = false,
  variant = 'light',
  searchable = false,
  searchPlaceholder = 'Buscar...',
  menuTitle,
  leadingIcon,
  className = '',
  menuAlign = 'left',
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [coords, setCoords] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
    openUpward: boolean;
  }>({top: 0, left: 0, width: 220, maxHeight: 280, openUpward: false});

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) || null,
    [options, value],
  );

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        (opt.subtitle && opt.subtitle.toLowerCase().includes(q)),
    );
  }, [options, query]);

  const computePosition = () => {
    const btn = triggerRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 12;
    const desiredWidth = Math.min(vw - margin * 2, Math.max(rect.width, 210));
    let left = menuAlign === 'right' ? rect.right - desiredWidth : rect.left;
    if (left + desiredWidth > vw - margin) {
      left = vw - margin - desiredWidth;
    }
    if (left < margin) left = margin;

    const spaceBelow = vh - rect.bottom - margin - 8;
    const spaceAbove = rect.top - margin - 8;
    const openUpward = spaceBelow < 210 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(150, Math.min(340, openUpward ? spaceAbove : spaceBelow));
    const top = openUpward ? rect.top - 6 : rect.bottom + 6;

    setCoords({top, left, width: desiredWidth, maxHeight, openUpward});
  };

  useLayoutEffect(() => {
    if (!open) return;
    computePosition();
  }, [open, options.length]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    const onResizeOrScroll = () => computePosition();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener('resize', onResizeOrScroll);
    window.addEventListener('scroll', onResizeOrScroll, true);
    window.addEventListener('keydown', onKeyDown);
    if (searchable) {
      window.setTimeout(() => searchInputRef.current?.focus(), 60);
    }
    return () => {
      window.removeEventListener('resize', onResizeOrScroll);
      window.removeEventListener('scroll', onResizeOrScroll, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, searchable]);

  const isDark = variant === 'dark';

  const triggerVariantClass =
    variant === 'dark'
      ? 'ios-glass-dark text-white rounded-full px-3 py-1.5 text-xs font-semibold min-h-[36px]'
      : variant === 'tinted'
      ? 'gc-btn-soft rounded-[13px] px-3 py-2 text-xs font-semibold min-h-[38px]'
      : variant === 'compact'
      ? 'bg-[#F2F2F7] hover:bg-[#E5E5EA] text-slate-900 border border-black/[0.06] rounded-[12px] px-3 py-1.5 text-xs font-semibold min-h-[34px]'
      : 'bg-white hover:bg-[#F9F9FB] text-slate-900 border border-black/[0.1] rounded-[13px] px-3.5 py-2.5 text-sm font-medium shadow-[0_1px_2px_rgba(15,23,42,0.04)] min-h-[42px]';

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel || placeholder}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          if (!disabled) setOpen((v) => !v);
        }}
        className={`inline-flex items-center justify-between gap-2 text-left cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${triggerVariantClass} ${className}`}
      >
        <span className="inline-flex items-center gap-2 min-w-0 flex-1">
          {leadingIcon && <span className="shrink-0 opacity-85">{leadingIcon}</span>}
          {selectedOption?.dotColor && (
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0 border border-black/10"
              style={{backgroundColor: selectedOption.dotColor}}
            />
          )}
          <span
            className={`truncate ${
              selectedOption
                ? ''
                : isDark
                ? 'text-white/60'
                : 'text-slate-400 font-normal'
            }`}
          >
            {selectedOption ? selectedOption.label : placeholder}
          </span>
        </span>
        <ChevronsUpDown
          className={`w-3.5 h-3.5 shrink-0 transition-transform ${
            isDark ? 'text-white/70' : 'text-slate-400'
          }`}
        />
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[120]"
            onClick={(e) => {
              e.stopPropagation();
              setOpen(false);
            }}
          >
            {/* Subtle iOS scrim so the floating UIMenu pops crisply */}
            <div className="fixed inset-0 bg-black/[0.08]" aria-hidden="true" />
            <div
              ref={menuRef}
              role="listbox"
              aria-label={ariaLabel || menuTitle || placeholder}
              onClick={(e) => e.stopPropagation()}
              style={{
                position: 'fixed',
                top: coords.openUpward ? undefined : coords.top,
                bottom: coords.openUpward ? window.innerHeight - coords.top : undefined,
                left: coords.left,
                width: coords.width,
                maxHeight: coords.maxHeight,
                transformOrigin: coords.openUpward ? 'bottom center' : 'top center',
              }}
              className={`flex flex-col overflow-hidden ${
                isDark ? 'ios-menu-surface-dark text-white' : 'ios-menu-surface text-slate-900'
              }`}
            >
              {menuTitle && (
                <div
                  className={`px-3.5 py-2 text-[11px] font-semibold border-b ${
                    isDark
                      ? 'text-white/55 border-white/[0.09]'
                      : 'text-slate-500 border-black/[0.06]'
                  }`}
                >
                  {menuTitle}
                </div>
              )}

              {searchable && (
                <div
                  className={`p-2 border-b ${
                    isDark ? 'border-white/[0.09]' : 'border-black/[0.06]'
                  }`}
                >
                  <div className="relative">
                    <Search
                      className={`w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 ${
                        isDark ? 'text-white/45' : 'text-slate-400'
                      }`}
                    />
                    <input
                      ref={searchInputRef}
                      type="text"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder={searchPlaceholder}
                      className={`w-full rounded-[10px] pl-8 pr-7 py-1.5 text-xs outline-none ${
                        isDark
                          ? 'bg-white/10 text-white placeholder:text-white/45'
                          : 'bg-[#767680]/[0.12] text-slate-900 placeholder:text-slate-500'
                      }`}
                    />
                    {query && (
                      <button
                        type="button"
                        onClick={() => setQuery('')}
                        aria-label="Limpiar búsqueda"
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded-full opacity-60 hover:opacity-100 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
              )}

              <div className="overflow-y-auto overscroll-contain py-1">
                {filteredOptions.length === 0 ? (
                  <p
                    className={`px-4 py-4 text-center text-xs ${
                      isDark ? 'text-white/50' : 'text-slate-400'
                    }`}
                  >
                    Sin coincidencias
                  </p>
                ) : (
                  filteredOptions.map((opt, idx) => {
                    const isSelected = opt.value === value;
                    const isLast = idx === filteredOptions.length - 1;
                    return (
                      <button
                        key={`${opt.value}-${idx}`}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        disabled={opt.disabled}
                        onClick={() => {
                          if (opt.disabled) return;
                          onChange(opt.value);
                          setOpen(false);
                        }}
                        className={`w-full flex items-center gap-2.5 px-3.5 py-2.5 text-left transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                          isDark
                            ? isSelected
                              ? 'bg-white/[0.12] text-white'
                              : 'hover:bg-white/[0.08] active:bg-white/[0.14] text-white/90'
                            : isSelected
                            ? 'bg-black/[0.04] text-slate-950'
                            : 'hover:bg-black/[0.04] active:bg-black/[0.07] text-slate-800'
                        }`}
                        style={
                          !isLast
                            ? {
                                borderBottom: isDark
                                  ? '0.5px solid rgba(255,255,255,0.09)'
                                  : '0.5px solid rgba(60,60,67,0.09)',
                              }
                            : undefined
                        }
                      >
                        <span className="w-4 h-4 flex items-center justify-center shrink-0">
                          {isSelected && (
                            <Check
                              className="w-4 h-4 stroke-[2.5]"
                              style={{color: isDark ? '#FFFFFF' : 'var(--gc-primary)'}}
                            />
                          )}
                        </span>
                        {opt.dotColor && (
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0 border border-black/10"
                            style={{backgroundColor: opt.dotColor}}
                          />
                        )}
                        {opt.icon && <span className="shrink-0">{opt.icon}</span>}
                        <span className="min-w-0 flex-1">
                          <span
                            className={`block text-[13px] leading-snug truncate ${
                              isSelected ? 'font-semibold' : 'font-medium'
                            }`}
                          >
                            {opt.label}
                          </span>
                          {opt.subtitle && (
                            <span
                              className={`block text-[11px] leading-tight truncate mt-0.5 ${
                                isDark ? 'text-white/55' : 'text-slate-500'
                              }`}
                            >
                              {opt.subtitle}
                            </span>
                          )}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
};

interface IosSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  ariaLabel?: string;
  disabled?: boolean;
}

export const IosSwitch: React.FC<IosSwitchProps> = ({
  checked,
  onChange,
  ariaLabel,
  disabled = false,
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={ariaLabel}
    disabled={disabled}
    onClick={() => !disabled && onChange(!checked)}
    className="ios-switch disabled:opacity-50"
    style={{
      backgroundColor: checked ? 'var(--gc-primary)' : 'rgba(120, 120, 128, 0.28)',
    }}
  >
    <span
      className="ios-switch-knob"
      style={{
        transform: checked ? 'translateX(20px)' : 'translateX(0px)',
      }}
    />
  </button>
);
