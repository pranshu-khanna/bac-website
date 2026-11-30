import { useEffect, useRef, useState } from "react";

export const GRADE_OPTIONS = ["K", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"];

/** Keep only known grades, in K–12 order. */
export function selectedGrades(value) {
  const raw = Array.isArray(value)
    ? value.map((g) => String(g).trim())
    : String(value || "")
        .split(/[,;/]+/)
        .map((g) => g.trim());
  const set = new Set(raw);
  return GRADE_OPTIONS.filter((g) => set.has(g));
}

/**
 * Multi-select dropdown for grades K through 12.
 */
export default function GradeMultiSelect({ value = [], onChange }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const selected = selectedGrades(value);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const toggle = (grade) => {
    const next = selected.includes(grade)
      ? selected.filter((g) => g !== grade)
      : GRADE_OPTIONS.filter((g) => selected.includes(g) || g === grade);
    onChange(next);
  };

  return (
    <div className="enr-adm-multi" ref={rootRef}>
      {selected.length > 0 ? (
        <ul className="enr-adm-multi-chips">
          {selected.map((grade) => (
            <li key={grade} className="enr-adm-multi-chip">
              <span>{grade}</span>
              <button type="button" aria-label={`Remove grade ${grade}`} onClick={() => toggle(grade)}>
                ×
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      <button
        type="button"
        className="enr-adm-multi-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((isOpen) => !isOpen)}
      >
        {selected.length ? `${selected.length} selected` : "Select grades"}
        <span aria-hidden="true">▾</span>
      </button>

      {open ? (
        <div className="enr-adm-multi-menu" role="listbox" aria-multiselectable="true">
          <ul>
            {GRADE_OPTIONS.map((grade) => (
              <li key={grade}>
                <label>
                  <input
                    type="checkbox"
                    checked={selected.includes(grade)}
                    onChange={() => toggle(grade)}
                  />
                  <span>{grade}</span>
                </label>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
