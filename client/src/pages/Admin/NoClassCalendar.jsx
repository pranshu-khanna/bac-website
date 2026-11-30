import { useEffect, useMemo, useState } from "react";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function monthStart(iso) {
  const match = /^(\d{4})-(\d{2})-\d{2}$/.exec(iso || "");
  if (!match) return null;
  return new Date(Number(match[1]), Number(match[2]) - 1, 1);
}

function isoDate(year, monthIndex, day) {
  return `${year}-${String(monthIndex + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * Compact month calendar. Click a day to toggle it as a day class is not scheduled.
 */
export default function NoClassCalendar({ value = [], onChange, anchorDate = "" }) {
  const selected = useMemo(() => new Set(value), [value]);
  const [cursor, setCursor] = useState(() => {
    const now = new Date();
    return (
      monthStart(value[0]) ||
      monthStart(anchorDate) ||
      new Date(now.getFullYear(), now.getMonth(), 1)
    );
  });

  useEffect(() => {
    const next = monthStart(anchorDate);
    if (next) setCursor(next);
  }, [anchorDate]);

  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  const label = cursor.toLocaleDateString(undefined, { month: "long", year: "numeric" });
  const leading = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells = [
    ...Array.from({ length: leading }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];
  const now = new Date();
  const todayIso = isoDate(now.getFullYear(), now.getMonth(), now.getDate());

  const toggle = (iso) => {
    const next = selected.has(iso)
      ? value.filter((day) => day !== iso)
      : [...value, iso].sort();
    onChange(next);
  };

  return (
    <div className="enr-adm-nocal">
      <div className="enr-adm-nocal-head">
        <span className="enr-adm-nocal-title">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <rect x="3.5" y="5" width="17" height="15" rx="2.5" fill="none" stroke="currentColor" strokeWidth="1.7" />
            <path d="M3.5 9.5h17M8 3.5v3.5M16 3.5v3.5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
          </svg>
          Calendar
        </span>
        <button
          type="button"
          className="enr-adm-nocal-more"
          aria-label="Clear selected days"
          disabled={!value.length}
          onClick={() => onChange([])}
        >
          ···
        </button>
      </div>

      <div className="enr-adm-nocal-month">
        <strong>{label}</strong>
        <div className="enr-adm-nocal-nav">
          <button
            type="button"
            aria-label="Previous month"
            onClick={() => setCursor(new Date(year, month - 1, 1))}
          >
            ‹
          </button>
          <button
            type="button"
            aria-label="This month"
            onClick={() => setCursor(new Date(now.getFullYear(), now.getMonth(), 1))}
          >
            <i />
          </button>
          <button
            type="button"
            aria-label="Next month"
            onClick={() => setCursor(new Date(year, month + 1, 1))}
          >
            ›
          </button>
        </div>
      </div>

      <div className="enr-adm-nocal-grid" role="grid" aria-label={label}>
        {WEEKDAYS.map((day) => (
          <span key={day} className="enr-adm-nocal-dow" role="columnheader">
            {day}
          </span>
        ))}
        {cells.map((day, index) => {
          if (!day) return <span key={`pad-${index}`} />;
          const iso = isoDate(year, month, day);
          const on = selected.has(iso);
          const isToday = iso === todayIso;
          return (
            <button
              key={iso}
              type="button"
              role="gridcell"
              aria-pressed={on}
              className={`${on ? "is-off" : ""} ${isToday && !on ? "is-today" : ""}`.trim()}
              onClick={() => toggle(iso)}
            >
              {day}
            </button>
          );
        })}
      </div>
      {value.length ? (
        <p className="enr-adm-nocal-count">
          {value.length} no-class {value.length === 1 ? "day" : "days"}
        </p>
      ) : null}
    </div>
  );
}
