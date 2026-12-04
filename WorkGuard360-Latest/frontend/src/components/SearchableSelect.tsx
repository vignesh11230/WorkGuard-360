import { useEffect, useId, useMemo, useRef, useState } from "react";
import "./SearchableSelect.css";

export type SelectOption = { value: string; label: string };
type Props = {
  options: SelectOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel: string;
  disabled?: boolean;
};

export default function SearchableSelect({ options, value, onChange, placeholder = "Select an option", ariaLabel, disabled = false }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const selected = options.find((option) => option.value === value);
  const filtered = useMemo(() => options.filter((option) => option.label.toLowerCase().includes(query.trim().toLowerCase())), [options, query]);

  useEffect(() => {
    function closeOutside(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, []);

  function choose(option: SelectOption) {
    onChange(option.value);
    setOpen(false);
    setQuery("");
    setActive(0);
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") { setOpen(false); setQuery(""); return; }
    if (event.key === "ArrowDown") { event.preventDefault(); setOpen(true); setActive((index) => Math.min(index + 1, filtered.length - 1)); }
    if (event.key === "ArrowUp") { event.preventDefault(); setActive((index) => Math.max(0, index - 1)); }
    if (event.key === "Enter" && open && filtered[active]) { event.preventDefault(); choose(filtered[active]); }
  }

  return (
    <div className="wg-select" ref={root}>
      <button type="button" className="wg-select-trigger" aria-label={ariaLabel} aria-expanded={open} aria-controls={listId} disabled={disabled} onClick={() => { setOpen((current) => !current); setQuery(""); setActive(0); requestAnimationFrame(() => input.current?.focus()); }}>
        <span>{selected?.label ?? placeholder}</span><span aria-hidden="true">⌄</span>
      </button>
      {open && <div className="wg-select-popover" id={listId}>
        <input ref={input} className="wg-select-search" value={query} placeholder="Search..." aria-label={`Search ${ariaLabel}`} onChange={(event) => { setQuery(event.target.value); setActive(0); }} onKeyDown={handleKeyDown} />
        <div className="wg-select-options" role="listbox" aria-label={ariaLabel}>
          {filtered.length ? filtered.map((option, index) => <button key={option.value} type="button" role="option" aria-selected={option.value === value} className={`wg-select-option ${index === active ? "wg-select-option-active" : ""}`} onMouseEnter={() => setActive(index)} onClick={() => choose(option)}>{option.label}{option.value === value && <span aria-hidden="true">✓</span>}</button>) : <div className="wg-select-no-results">No matching options</div>}
        </div>
      </div>}
    </div>
  );
}
