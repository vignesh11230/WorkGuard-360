import { useEffect, useRef, useState } from "react";
import "./AttendanceTimePicker.css";

const pad = (n: number) => String(n).padStart(2, "0");
function display(value: string) {
  if (!value) return "Select time";
  const [h, m] = value.split(":").map(Number);
  return `${pad(h % 12 || 12)}:${pad(m)} ${h >= 12 ? "PM" : "AM"}`;
}
export default function AttendanceTimePicker({ value, onChange, label, disabled }: { value: string; onChange: (value: string) => void; label: string; disabled?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [hour, setHour] = useState(9);
  const [minute, setMinute] = useState(0);
  const [period, setPeriod] = useState("AM");
  const [mode, setMode] = useState<"hour" | "minute">("hour");
  useEffect(() => {
    if (open && !disabled) dialog.current?.showModal();
    else dialog.current?.close();
  }, [open, disabled]);
  function launch() {
    const [h, m] = (value || (label === "Check-in" ? "09:00" : "18:00")).split(":").map(Number);
    setHour(h % 12 || 12); setMinute(m); setPeriod(h >= 12 ? "PM" : "AM"); setMode("hour"); setOpen(true);
  }
  function close() { setOpen(false); trigger.current?.focus(); }
  const angle = mode === "hour" ? hour * 30 : minute * 6;
  return <>
    <button ref={trigger} type="button" className="wg-time-trigger" disabled={disabled} onClick={launch} aria-label={`${label}: ${display(value)}`} aria-haspopup="dialog"><span>{display(value)}</span><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/></svg></button>
    <dialog ref={dialog} className="wg-time-dialog" aria-label={`Select ${label.toLowerCase()} time`} onClose={close} onCancel={close} onClick={e => { if(e.target === e.currentTarget) close(); }}>
      <div className="wg-time-inner">
        <header><strong>Select {label.toLowerCase()} time</strong><button type="button" onClick={close} aria-label="Close">×</button></header>
        <div className="wg-time-digits"><button type="button" aria-pressed={mode === "hour"} onClick={() => setMode("hour")}>{pad(hour)}</button><b>:</b><button type="button" aria-pressed={mode === "minute"} onClick={() => setMode("minute")}>{pad(minute)}</button><div className="wg-time-period">{["AM", "PM"].map(p => <button type="button" key={p} aria-pressed={period === p} onClick={() => setPeriod(p)}>{p}</button>)}</div></div>
        <div className="wg-time-dial" aria-label={mode === "hour" ? "Choose hour" : "Choose minute"}>
          <div className="wg-time-hand" style={{transform: `rotate(${angle}deg)`}} />
          {Array.from({length:12}, (_,i) => {const n = mode === "hour" ? i || 12 : i*5; const selected = mode === "hour" ? hour === n : minute === n; return <button type="button" key={i} className="wg-time-number" aria-pressed={selected} style={{left:`${50+39*Math.sin(i*Math.PI/6)}%`,top:`${50-39*Math.cos(i*Math.PI/6)}%`}} onClick={() => {if(mode === "hour") {setHour(n);setMode("minute");} else setMinute(n);}}>{mode === "hour" ? n : pad(n)}</button>;})}
        </div>
        <div className="wg-time-fine">{mode === "hour" ? "Choose hour" : <><button type="button" aria-label="Previous minute" onClick={() => setMinute(m => (m+59)%60)}>−</button><span>Minute {pad(minute)}</span><button type="button" aria-label="Next minute" onClick={() => setMinute(m => (m+1)%60)}>+</button></>}</div>
        <footer><button type="button" onClick={() => {onChange("");close();}}>Clear</button><button type="button" onClick={close}>Cancel</button><button type="button" className="wg-time-set" onClick={() => {onChange(`${pad(hour%12+(period === "PM" ? 12 : 0))}:${pad(minute)}`);close();}}>Set time</button></footer>
      </div>
    </dialog>
  </>;
}