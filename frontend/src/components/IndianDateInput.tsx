import { useEffect, useRef, useState } from "react";
import type {
  ChangeEvent,
  InputHTMLAttributes
} from "react";
import "./IndianDateInput.css";

type Props = InputHTMLAttributes<HTMLInputElement>;

function display(value: string) {
  return value.replace(
    /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}:\d{2}).*)?$/,
    (_, y, m, d, t) =>
      `${d}/${m}/${y}${t ? ` ${t}` : ""}`
  );
}

function parse(text: string, withTime: boolean) {
  const match =
    /^(\d{2})\/(\d{2})\/(\d{4})(?: (\d{2}):(\d{2}))?$/.exec(text);

  if (!match) return null;

  const [, d, m, y, h, min] = match;
  const iso = `${y}-${m}-${d}`;
  const date = new Date(`${iso}T00:00:00Z`);

  if (
    +y < 1 ||
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== iso
  ) return null;

  if (withTime) {
    return h && min && +h < 24 && +min < 60
      ? `${iso}T${h}:${min}`
      : null;
  }

  return h ? null : iso;
}

export default function IndianDateInput(props: Props) {
  if (
    props.type !== "date" &&
    props.type !== "datetime-local"
  ) {
    return <input {...props} />;
  }

  return <DateField {...props} />;
}

function DateField({
  type,
  value,
  onChange,
  min,
  max,
  required,
  disabled,
  readOnly,
  name,
  className,
  id,
  ...rest
}: Props) {
  const iso = String(value ?? "");
  const withTime = type === "datetime-local";

  const [draft, setDraft] = useState(display(iso));

  const picker = useRef<HTMLInputElement>(null);
  const field = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setDraft(display(iso));
    field.current?.setCustomValidity("");
  }, [iso]);

  const emit = (next: string) => {
    const target = {
      value: next,
      name: name ?? "",
      type,
      id: id ?? ""
    };

    onChange?.({
      target,
      currentTarget: target
    } as unknown as ChangeEvent<HTMLInputElement>);
  };

  const valid = (next: string) =>
    (!min || next >= String(min)) &&
    (!max || next <= String(max));

  return (
    <span className="wg-indian-date">
      <input
        {...rest}
        ref={field}
        id={id}
        className={className}
        type="text"
        value={draft}
        placeholder={
          withTime
            ? "dd/mm/yyyy hh:mm"
            : "dd/mm/yyyy"
        }
        required={required}
        disabled={disabled}
        readOnly={readOnly}
        autoComplete="off"
        maxLength={withTime ? 16 : 10}
        onChange={e => {
          const text = e.target.value;
          setDraft(text);

          const next = parse(text, withTime);
          const ok =
            !text || (next !== null && valid(next));

          e.target.setCustomValidity(
            ok ? "" : "Enter a valid date in DD/MM/YYYY format."
          );

          if (!text) {
            emit("");
          } else if (next && valid(next)) {
            emit(next);
          }
        }}
        onBlur={e => {
          if (e.target.validationMessage && draft) {
            setDraft(display(iso));
            e.target.setCustomValidity("");
          }

          rest.onBlur?.(e);
        }}
      />

      <input
        ref={picker}
        className="wg-indian-date-native"
        type={type}
        value={iso}
        min={min}
        max={max}
        disabled={disabled || readOnly}
        tabIndex={-1}
        aria-label="Choose date from calendar"
        onChange={e => {
          const next = e.target.value;

          if (!next || valid(next)) {
            setDraft(display(next));
            field.current?.setCustomValidity("");
            emit(next);
          }
        }}
      />

      <button
        type="button"
        className="wg-indian-date-button"
        disabled={disabled || readOnly}
        aria-label="Open calendar"
        onClick={() => {
          try {
            picker.current?.showPicker();
          } catch {
            picker.current?.focus();
          }
        }}
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          aria-hidden="true"
        >
          <rect
            x="3"
            y="5"
            width="18"
            height="16"
            rx="2"
          />
          <path d="M16 3v4M8 3v4M3 10h18" />
        </svg>
      </button>
    </span>
  );
}