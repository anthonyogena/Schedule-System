import {
  Children,
  Fragment,
  forwardRef,
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type ReactNode,
  type SelectHTMLAttributes,
} from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import { cn } from '../../lib/cn';

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
  group?: string;
}

export interface SelectProps
  extends Omit<
    SelectHTMLAttributes<HTMLSelectElement>,
    'value' | 'defaultValue' | 'children'
  > {
  options?: SelectOption[];
  placeholder?: string;
  searchable?: boolean;
  onValueChange?: (value: string) => void;
  value?: string | number | readonly string[];
  defaultValue?: string | number | readonly string[];
  children?: ReactNode;
}

function textFromNode(node: ReactNode): string {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textFromNode).join('');
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return textFromNode(node.props.children);
  }
  return '';
}

function collectOptions(
  nodes: ReactNode,
  group?: string,
  acc: SelectOption[] = []
): SelectOption[] {
  Children.forEach(nodes, (child) => {
    if (!isValidElement(child)) return;

    if (child.type === Fragment) {
      const fragProps = child.props as { children?: ReactNode };
      collectOptions(fragProps.children, group, acc);
      return;
    }

    if (typeof child.type === 'string' && child.type === 'optgroup') {
      const grpProps = child.props as { label?: string; children?: ReactNode };
      collectOptions(grpProps.children, grpProps.label, acc);
      return;
    }

    if (
      (typeof child.type === 'string' && child.type === 'option') ||
      child.type === SelectItem
    ) {
      const optProps = child.props as {
        value?: string | number;
        disabled?: boolean;
        children?: ReactNode;
      };
      const label = textFromNode(optProps.children);
      const value =
        optProps.value !== undefined ? String(optProps.value) : label;
      acc.push({
        value,
        label,
        disabled: Boolean(optProps.disabled),
        group,
      });
      return;
    }

    const inner = (child.props as { children?: ReactNode } | null)?.children;
    if (inner) collectOptions(inner, group, acc);
  });
  return acc;
}

function normalizeValue(
  raw: string | number | readonly string[] | undefined
): string {
  if (raw === undefined || raw === null) return '';
  if (Array.isArray(raw)) return raw[0] != null ? String(raw[0]) : '';
  return String(raw);
}

export const Select = forwardRef<HTMLButtonElement, SelectProps>(
  (
    {
      className,
      options,
      placeholder,
      searchable,
      children,
      value,
      defaultValue,
      onChange,
      onValueChange,
      name,
      id,
      disabled = false,
      required,
      'aria-label': ariaLabel,
      'aria-labelledby': ariaLabelledBy,
      'aria-describedby': ariaDescribedBy,
      'aria-invalid': ariaInvalid,
      'aria-required': ariaRequired,
      title,
    },
    forwardedRef
  ) => {
    const isControlled = value !== undefined;
    const [uncontrolledValue, setUncontrolledValue] = useState(() =>
      normalizeValue(defaultValue)
    );
    const currentValue = isControlled
      ? normalizeValue(value)
      : uncontrolledValue;

    const items = useMemo(() => {
      const parsed: SelectOption[] = [];
      if (placeholder) {
        parsed.push({ value: '', label: placeholder, disabled: true });
      }
      if (options) {
        for (const opt of options) {
          parsed.push({
            value: String(opt.value),
            label: opt.label,
            disabled: opt.disabled,
            group: opt.group,
          });
        }
      }
      if (children) {
        collectOptions(children, undefined, parsed);
      }
      return parsed;
    }, [options, placeholder, children]);

    const [open, setOpen] = useState(false);
    const [activeIndex, setActiveIndex] = useState(-1);
    const [searchQuery, setSearchQuery] = useState('');
    const [restoreFocusTick, setRestoreFocusTick] = useState(0);
    const [portalContainer, setPortalContainer] = useState<Element | null>(null);
    const [menuStyle, setMenuStyle] = useState<{
      top: number;
      left: number;
      minWidth: number;
      maxHeight: number;
    } | null>(null);

    const triggerBoxRef = useRef<HTMLDivElement | null>(null);
    const triggerRef = useRef<HTMLButtonElement | null>(null);
    const menuRef = useRef<HTMLDivElement | null>(null);
    const searchInputRef = useRef<HTMLInputElement | null>(null);
    const listboxId = useId();

    const isSearchable = searchable ?? items.length >= 10;

    const filteredItems = useMemo(() => {
      const query = searchQuery.trim().toLowerCase();
      if (!isSearchable || !query) return items;
      return items.filter(
        (opt) => !opt.disabled && opt.label.toLowerCase().includes(query)
      );
    }, [items, isSearchable, searchQuery]);

    const setTriggerNode = (node: HTMLButtonElement | null) => {
      triggerRef.current = node;
      if (typeof forwardedRef === 'function') {
        forwardedRef(node);
      } else if (forwardedRef) {
        forwardedRef.current = node;
      }
    };

    const selectedOption = useMemo(
      () => items.find((opt) => opt.value === currentValue),
      [items, currentValue]
    );
    const displayLabel =
      selectedOption?.label ?? placeholder ?? items[0]?.label ?? 'Select…';
    const isPlaceholderShown =
      !selectedOption || (selectedOption.disabled && selectedOption.value === '');

    const computePosition = useCallback(() => {
      const trigger = triggerBoxRef.current ?? triggerRef.current;
      if (!trigger || typeof window === 'undefined') return;
      const rect = trigger.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const gap = 6;
      const preferredMax = 184;
      const spaceBelow = vh - rect.bottom - gap - 8;
      const spaceAbove = rect.top - gap - 8;
      const openUpward = spaceBelow < 180 && spaceAbove > spaceBelow;
      const maxHeight = Math.max(
        120,
        Math.min(preferredMax, openUpward ? spaceAbove : spaceBelow)
      );
      const estimatedHeight = Math.min(maxHeight, items.length * 36 + 12);
      const top = openUpward
        ? Math.max(8, rect.top - gap - estimatedHeight)
        : rect.bottom + gap;
      const minWidth = Math.min(Math.max(rect.width, 160), vw - 16);
      const left = Math.max(8, Math.min(rect.left, vw - minWidth - 8));
      setMenuStyle({ top, left, minWidth, maxHeight });
    }, [items.length]);

    const openMenu = () => {
      if (disabled || items.length === 0) return;
      setPortalContainer(
        (triggerBoxRef.current ?? triggerRef.current)?.closest('dialog') ??
          document.body
      );
      setSearchQuery('');
      computePosition();
      const selectedIdx = items.findIndex(
        (opt) => opt.value === currentValue && !opt.disabled
      );
      const firstEnabled = items.findIndex((opt) => !opt.disabled);
      setActiveIndex(selectedIdx >= 0 ? selectedIdx : firstEnabled);
      setOpen(true);
    };

    const closeMenu = useCallback((restoreFocus = false) => {
      setOpen(false);
      setSearchQuery('');
      if (restoreFocus) setRestoreFocusTick((tick) => tick + 1);
    }, []);

    const selectOption = useCallback(
      (opt: SelectOption) => {
        if (opt.disabled) return;
        if (!isControlled) {
          setUncontrolledValue(opt.value);
        }
        onValueChange?.(opt.value);
        if (onChange) {
          const syntheticEvent = {
            target: { value: opt.value, name: name ?? '' },
            currentTarget: { value: opt.value, name: name ?? '' },
          } as unknown as ChangeEvent<HTMLSelectElement>;
          onChange(syntheticEvent);
        }
        closeMenu(true);
      },
      [isControlled, onValueChange, onChange, name, closeMenu]
    );

    useEffect(() => {
      if (!open) return;

      const handleOutsidePointer = (event: MouseEvent | TouchEvent) => {
        const target = event.target as Node | null;
        if (
          target &&
          (triggerBoxRef.current?.contains(target) ||
            triggerRef.current?.contains(target) ||
            menuRef.current?.contains(target))
        ) {
          return;
        }
        setOpen(false);
        setSearchQuery('');
      };

      const handleScroll = (event: Event) => {
        const target = event.target as Node | null;
        if (target && menuRef.current?.contains(target)) return;
        setOpen(false);
        setSearchQuery('');
      };

      const handleResize = () => computePosition();

      document.addEventListener('mousedown', handleOutsidePointer, true);
      document.addEventListener('touchstart', handleOutsidePointer, true);
      window.addEventListener('scroll', handleScroll, true);
      window.addEventListener('resize', handleResize);
      return () => {
        document.removeEventListener('mousedown', handleOutsidePointer, true);
        document.removeEventListener('touchstart', handleOutsidePointer, true);
        window.removeEventListener('scroll', handleScroll, true);
        window.removeEventListener('resize', handleResize);
      };
    }, [open, computePosition]);

    useLayoutEffect(() => {
      const anchor = triggerBoxRef.current ?? triggerRef.current;
      if (!open || !menuRef.current || !anchor) return;
      const menuWidth = menuRef.current.getBoundingClientRect().width;
      const rect = anchor.getBoundingClientRect();
      const vw = window.innerWidth;
      const clampedLeft = Math.max(8, Math.min(rect.left, vw - menuWidth - 8));
      menuRef.current.style.left = `${clampedLeft}px`;
    }, [open, menuStyle?.minWidth, items.length]);

    useEffect(() => {
      if (restoreFocusTick === 0) return;
      triggerRef.current?.focus();
    }, [restoreFocusTick]);

    useEffect(() => {
      if (!open || !isSearchable) return;
      const frame = requestAnimationFrame(() => {
        searchInputRef.current?.focus();
      });
      return () => cancelAnimationFrame(frame);
    }, [open, isSearchable]);

    useEffect(() => {
      if (!open || activeIndex < 0 || !menuRef.current) return;
      const activeEl = menuRef.current.querySelector<HTMLElement>(
        `[data-option-index="${activeIndex}"]`
      );
      activeEl?.scrollIntoView({ block: 'nearest' });
    }, [open, activeIndex]);

    const moveActive = (delta: number) => {
      if (filteredItems.length === 0) return;
      let idx = activeIndex;
      for (let step = 0; step < filteredItems.length; step++) {
        idx = (idx + delta + filteredItems.length) % filteredItems.length;
        if (!filteredItems[idx].disabled) {
          setActiveIndex(idx);
          return;
        }
      }
    };

    const handleSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeMenu(true);
        return;
      }
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        moveActive(1);
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        moveActive(-1);
        return;
      }
      if (event.key === 'Enter') {
        event.preventDefault();
        const target =
          (activeIndex >= 0 ? filteredItems[activeIndex] : undefined) ??
          filteredItems.find((opt) => !opt.disabled);
        if (target && !target.disabled) {
          selectOption(target);
        }
        return;
      }
      if (event.key === 'Tab') {
        closeMenu(false);
      }
    };

    const handleTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
      if (disabled) return;
      if (event.key === 'Escape' && open) {
        event.preventDefault();
        event.stopPropagation();
        closeMenu(true);
        return;
      }
      if (
        event.key === 'ArrowDown' ||
        event.key === 'ArrowUp' ||
        event.key === 'Enter' ||
        event.key === ' '
      ) {
        event.preventDefault();
        if (!open) {
          openMenu();
          return;
        }
        if (event.key === 'ArrowDown') {
          moveActive(1);
        } else if (event.key === 'ArrowUp') {
          moveActive(-1);
        } else if (activeIndex >= 0 && filteredItems[activeIndex]) {
          selectOption(filteredItems[activeIndex]);
        }
        return;
      }
      if (open && event.key === 'Home') {
        event.preventDefault();
        const first = filteredItems.findIndex((opt) => !opt.disabled);
        if (first >= 0) setActiveIndex(first);
        return;
      }
      if (open && event.key === 'End') {
        event.preventDefault();
        for (let i = filteredItems.length - 1; i >= 0; i--) {
          if (!filteredItems[i].disabled) {
            setActiveIndex(i);
            break;
          }
        }
        return;
      }
      if (event.key === 'Tab' && open) {
        closeMenu(false);
        return;
      }
      if (event.key.length === 1 && !event.ctrlKey && !event.metaKey) {
        const ch = event.key.toLowerCase();
        const match = items.findIndex(
          (opt, idx) =>
            idx > activeIndex &&
            !opt.disabled &&
            opt.label.toLowerCase().startsWith(ch)
        );
        const wrapped =
          match >= 0
            ? match
            : items.findIndex(
                (opt) => !opt.disabled && opt.label.toLowerCase().startsWith(ch)
              );
        if (wrapped >= 0) {
          if (!open) openMenu();
          setActiveIndex(wrapped);
        }
      }
    };

    const hasExplicitHeight = /(?:^|\s)h-(?:\d+|auto|fit|full)\b/.test(
      className ?? ''
    );
    const hasExplicitRadius = /(?:^|\s)rounded-/.test(className ?? '');

    return (
      <div ref={triggerBoxRef} className='relative w-full'>
        {name && <input type='hidden' name={name} value={currentValue} />}
        {open && isSearchable ? (
          <div
            className={cn(
              'flex w-full items-center justify-between gap-2 border border-apple-green-400 bg-surface px-3.5 text-left text-body text-text-primary ring-2 ring-apple-green-100',
              !hasExplicitHeight && 'h-11',
              !hasExplicitRadius && 'rounded-control',
              className
            )}
          >
            <input
              ref={searchInputRef}
              id={id}
              type='text'
              role='combobox'
              aria-haspopup='listbox'
              aria-expanded={true}
              aria-controls={listboxId}
              aria-label={ariaLabel}
              aria-labelledby={ariaLabelledBy}
              aria-describedby={ariaDescribedBy}
              aria-invalid={ariaInvalid}
              aria-required={ariaRequired ?? (required ? true : undefined)}
              value={searchQuery}
              placeholder={displayLabel || placeholder || 'Select…'}
              onChange={(event) => {
                const next = event.target.value;
                setSearchQuery(next);
                const q = next.trim().toLowerCase();
                const nextList = q
                  ? items.filter(
                      (opt) =>
                        !opt.disabled && opt.label.toLowerCase().includes(q)
                    )
                  : items;
                setActiveIndex(nextList.findIndex((opt) => !opt.disabled));
              }}
              onKeyDown={handleSearchKeyDown}
              className='min-w-0 flex-1 bg-transparent text-body text-text-primary placeholder:text-text-tertiary focus:outline-none'
            />
            <button
              type='button'
              tabIndex={-1}
              aria-label='Close options'
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => closeMenu(true)}
              className='shrink-0 text-apple-green-700'
            >
              <ChevronDown
                size={16}
                className='rotate-180 transition-transform duration-150'
                aria-hidden='true'
              />
            </button>
          </div>
        ) : (
          <button
            ref={setTriggerNode}
            id={id}
            type='button'
            role='combobox'
            aria-haspopup='listbox'
            aria-expanded={open}
            aria-controls={open ? listboxId : undefined}
            aria-label={ariaLabel}
            aria-labelledby={ariaLabelledBy}
            aria-describedby={ariaDescribedBy}
            aria-invalid={ariaInvalid}
            aria-required={ariaRequired ?? (required ? true : undefined)}
            disabled={disabled}
            title={title ?? displayLabel}
            onClick={() => (open ? closeMenu(false) : openMenu())}
            onKeyDown={handleTriggerKeyDown}
            className={cn(
              'flex w-full items-center justify-between gap-2 border border-border-control bg-surface px-3.5 text-left text-body text-text-primary transition-colors hover:border-text-tertiary focus:outline-none focus:ring-2 focus:ring-apple-green-400 focus:border-transparent aria-invalid:border-danger disabled:cursor-not-allowed disabled:bg-surface-secondary disabled:text-text-disabled',
              !hasExplicitHeight && 'h-11',
              !hasExplicitRadius && 'rounded-control',
              open && 'border-apple-green-400 ring-2 ring-apple-green-100',
              className
            )}
          >
            <span
              className={cn(
                'min-w-0 flex-1 truncate',
                isPlaceholderShown && 'text-text-tertiary'
              )}
            >
              {displayLabel}
            </span>
            <ChevronDown
              size={16}
              className={cn(
                'shrink-0 text-text-tertiary transition-transform duration-150',
                open && 'rotate-180 text-apple-green-700'
              )}
              aria-hidden='true'
            />
          </button>
        )}

        {open &&
          menuStyle &&
          portalContainer &&
          createPortal(
            <div
              ref={menuRef}
              id={listboxId}
              role='listbox'
              aria-label={ariaLabel}
              onClick={(event) => event.stopPropagation()}
              style={{
                position: 'fixed',
                top: menuStyle.top,
                left: menuStyle.left,
                minWidth: menuStyle.minWidth,
                width: 'max-content',
                maxWidth: 'min(24rem, calc(100vw - 16px))',
                maxHeight: menuStyle.maxHeight,
              }}
              className='z-[120] overflow-y-auto rounded-xl border border-border bg-surface p-1 shadow-overlay'
            >
              {filteredItems.length === 0 ? (
                <p className='px-3 py-2 text-center text-caption text-text-tertiary'>
                  No matching options
                </p>
              ) : (
                filteredItems.map((opt, idx) => {
                  const prevGroup =
                    idx > 0 ? filteredItems[idx - 1].group : undefined;
                  const showGroupHeader = opt.group && opt.group !== prevGroup;
                  const isSelected =
                    opt.value === currentValue &&
                    !(opt.disabled && opt.value === '');
                  const isActive = idx === activeIndex;

                  return (
                    <Fragment key={`${opt.value}-${idx}`}>
                      {showGroupHeader && (
                        <div className='px-3 pb-1 pt-2 text-caption font-semibold uppercase tracking-wide text-text-tertiary'>
                          {opt.group}
                        </div>
                      )}
                      <button
                        type='button'
                        role='option'
                        aria-selected={isSelected}
                        disabled={opt.disabled}
                        data-option-index={idx}
                        onMouseEnter={() => {
                          if (!opt.disabled) setActiveIndex(idx);
                        }}
                        onClick={() => selectOption(opt)}
                        className={cn(
                          'flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-body-sm transition-colors',
                          opt.disabled
                            ? 'cursor-not-allowed text-text-disabled'
                            : isSelected
                              ? 'bg-apple-green-50 font-medium text-apple-green-800'
                              : isActive
                                ? 'bg-surface-secondary text-text-primary'
                                : 'text-text-primary hover:bg-surface-secondary'
                        )}
                      >
                        <span className='min-w-0 flex-1 truncate'>
                          {opt.label}
                        </span>
                        {isSelected && (
                          <Check
                            size={15}
                            className='shrink-0 text-apple-green-700'
                            aria-hidden='true'
                          />
                        )}
                      </button>
                    </Fragment>
                  );
                })
              )}
            </div>,
            portalContainer
          )}
      </div>
    );
  }
);
Select.displayName = 'Select';

interface SelectTriggerProps {
  children: ReactNode;
}

export const SelectTrigger = forwardRef<HTMLDivElement, SelectTriggerProps>(
  (props, ref) => {
    return <div ref={ref} {...props} />;
  }
);
SelectTrigger.displayName = 'SelectTrigger';

interface SelectValueProps {
  placeholder?: string;
}

export function SelectValue({ placeholder }: SelectValueProps) {
  return <span className='text-text-tertiary'>{placeholder ?? ''}</span>;
}

export function SelectContent({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

interface SelectItemProps {
  value: string;
  children: ReactNode;
}

export function SelectItem({ value, children }: SelectItemProps) {
  return <option value={value}>{children}</option>;
}
