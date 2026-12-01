import { Children, isValidElement, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';

interface OptionProps {
  value?: string | number;
  children?: ReactNode;
}

interface SelectChangeEvent {
  target: { value: string };
}

interface ModuleSelectProps {
  children: ReactNode;
  value: string;
  onChange: (event: SelectChangeEvent) => void;
  id?: string;
  name?: string;
  placeholder?: string;
  required?: boolean | undefined;
  disabled?: boolean;
  'aria-label'?: string;
  'aria-required'?: boolean | 'true' | 'false';
}

function optionText(value: ReactNode): string {
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  if (Array.isArray(value)) return value.map(optionText).join('');
  return '';
}

export function ModuleSelect({
  children,
  value,
  onChange,
  id,
  name,
  placeholder,
  required,
  disabled,
  'aria-label': ariaLabel,
  'aria-required': ariaRequired,
}: ModuleSelectProps) {
  const generatedId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(-1);
  const [invalid, setInvalid] = useState(false);
  const controlId = id ?? `module-select-${generatedId}`;
  const listId = `${controlId}-options`;
  const options = Children.toArray(children).flatMap((child) => {
    if (!isValidElement<OptionProps>(child) || child.type !== 'option') return [];
    const label = child.props.children;
    const text = optionText(label);
    return [{
      value: child.props.value === undefined ? text : String(child.props.value),
      label,
      text,
    }];
  });
  const selectedOption = options.find((option) => option.value === value);
  const visibleOptions = options.filter((option) => option.text.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));

  function chooseOption(nextValue: string) {
    onChange({ target: { value: nextValue } });
    setQuery('');
    setOpen(false);
    setActiveIndex(-1);
    setInvalid(false);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setOpen(true);
      setActiveIndex((current) => {
        if (visibleOptions.length === 0) return -1;
        if (current < 0) return event.key === 'ArrowDown' ? 0 : visibleOptions.length - 1;
        return event.key === 'ArrowDown'
          ? (current + 1) % visibleOptions.length
          : (current - 1 + visibleOptions.length) % visibleOptions.length;
      });
    } else if (event.key === 'Home' && open && visibleOptions.length > 0) {
      event.preventDefault();
      setActiveIndex(0);
    } else if (event.key === 'End' && open && visibleOptions.length > 0) {
      event.preventDefault();
      setActiveIndex(visibleOptions.length - 1);
    } else if (event.key === 'Enter' && open) {
      event.preventDefault();
      const option = visibleOptions[activeIndex];
      if (option) chooseOption(option.value);
    } else if (event.key === 'Escape' && open) {
      event.preventDefault();
      setQuery('');
      setOpen(false);
      setActiveIndex(-1);
    }
  }

  return (
    <div
      className={`receipt-category-control module-select-control${open ? ' is-open' : ''}${invalid ? ' is-invalid' : ''}`}
      onBlur={(event) => {
        if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) {
          setQuery('');
          setOpen(false);
          setActiveIndex(-1);
        }
      }}
    >
      <input
        ref={inputRef}
        id={controlId}
        role="combobox"
        aria-label={ariaLabel}
        aria-invalid={invalid || undefined}
        aria-required={required || ariaRequired === true || ariaRequired === 'true' || undefined}
        aria-autocomplete="list"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open && activeIndex >= 0 ? `${listId}-option-${activeIndex}` : undefined}
        value={open && query ? query : selectedOption?.text ?? value}
        placeholder={placeholder}
        onFocus={() => {
          setQuery('');
          setOpen(true);
          setActiveIndex(-1);
          inputRef.current?.select();
        }}
        onChange={(event) => {
          const nextQuery = event.target.value;
          const exactOption = options.find((option) => option.value === nextQuery
            || option.text.toLocaleLowerCase() === nextQuery.trim().toLocaleLowerCase());
          if (exactOption) {
            chooseOption(exactOption.value);
            return;
          }
          setQuery(nextQuery);
          setOpen(true);
          setActiveIndex(-1);
          setInvalid(false);
        }}
        onKeyDown={handleKeyDown}
        disabled={disabled}
        autoComplete="off"
      />
      <button
        className="receipt-category-toggle"
        type="button"
        aria-label={open ? 'Hide options' : 'Show options'}
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => {
          const nextOpen = !open;
          setOpen(nextOpen);
          setQuery('');
          setActiveIndex(-1);
          if (nextOpen) inputRef.current?.focus();
        }}
        disabled={disabled}
      >
        <ChevronDown aria-hidden="true" size={16} />
      </button>
      {open && (
        <div className="receipt-category-options" id={listId} role="listbox">
          {visibleOptions.length > 0 ? visibleOptions.map((option, index) => (
            <button
              className={`receipt-category-option${value === option.value ? ' is-selected' : ''}${activeIndex === index ? ' is-active' : ''}`}
              id={`${listId}-option-${index}`}
              type="button"
              role="option"
              aria-selected={value === option.value}
              key={`${option.value}-${index}`}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => chooseOption(option.value)}
            >
              {option.label}
            </button>
          )) : (
            <p className="receipt-category-empty">No matching options.</p>
          )}
        </div>
      )}
      <select
        className="module-select-native"
        aria-hidden="true"
        tabIndex={-1}
        id={`${controlId}-native`}
        name={name}
        value={value}
        required={required}
        disabled={disabled}
        onInvalid={(event) => {
          event.preventDefault();
          setInvalid(true);
          inputRef.current?.focus();
        }}
        onChange={() => undefined}
      >
        <option value="" />
        {value && <option value={value}>{selectedOption?.text ?? value}</option>}
      </select>
    </div>
  );
}
