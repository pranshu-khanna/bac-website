import { useCallback, useRef, useState } from "react";

const MIN_COL_WIDTH = 56;
const STORAGE_PREFIX = "enr-adm-cols:";

function readSaved(storageKey, count) {
  try {
    const raw = window.localStorage.getItem(STORAGE_PREFIX + storageKey);
    const parsed = raw ? JSON.parse(raw) : null;
    if (
      Array.isArray(parsed) &&
      parsed.length === count &&
      parsed.every((n) => Number.isFinite(n) && n >= MIN_COL_WIDTH)
    ) {
      return parsed;
    }
  } catch {
    /* ignore */
  }
  return null;
}

function save(storageKey, widths) {
  try {
    window.localStorage.setItem(STORAGE_PREFIX + storageKey, JSON.stringify(widths));
  } catch {
    /* ignore */
  }
}

/**
 * Manually resizable table columns.
 *
 * const cols = useResizableColumns("archived", [40, 320, 120, ...]);
 * <div className="enr-adm-table-wrap" ref={cols.wrapRef}>
 *   <table className="enr-adm-table enr-adm-table--resizable" style={cols.tableStyle}>
 *     <ColGroup widths={cols.widths} />
 *     <th>Name<ColResizer cols={cols} index={1} /></th>
 *
 * Widths are saved per table in localStorage. Double-click a handle to reset that column.
 */
export function useResizableColumns(storageKey, defaults) {
  const defaultsRef = useRef(defaults);
  const [widths, setWidths] = useState(
    () => readSaved(storageKey, defaults.length) || defaults
  );
  const widthsRef = useRef(widths);
  widthsRef.current = widths;
  const fitted = useRef(false);

  // On first render without saved widths, stretch the defaults to fill the container.
  const wrapRef = useCallback(
    (node) => {
      if (!node || fitted.current) return;
      fitted.current = true;
      if (readSaved(storageKey, defaultsRef.current.length)) return;
      const total = defaultsRef.current.reduce((a, b) => a + b, 0);
      const avail = node.clientWidth;
      if (avail > total) {
        const scale = avail / total;
        const next = defaultsRef.current.map((w) => Math.floor(w * scale));
        setWidths(next);
      }
    },
    [storageKey]
  );

  const setWidth = useCallback(
    (index, width, persist) => {
      const next = widthsRef.current.slice();
      next[index] = Math.max(MIN_COL_WIDTH, Math.round(width));
      widthsRef.current = next;
      setWidths(next);
      if (persist) save(storageKey, next);
    },
    [storageKey]
  );

  const startResize = useCallback(
    (index, event) => {
      event.preventDefault();
      event.stopPropagation();
      const target = event.currentTarget;
      const startX = event.clientX;
      const startWidth = widthsRef.current[index];
      try {
        target.setPointerCapture(event.pointerId);
      } catch {
        /* ignore */
      }
      document.body.classList.add("enr-adm-col-resizing");
      target.classList.add("is-active");

      const onMove = (e) => setWidth(index, startWidth + (e.clientX - startX), false);
      const onUp = () => {
        document.body.classList.remove("enr-adm-col-resizing");
        target.classList.remove("is-active");
        target.removeEventListener("pointermove", onMove);
        target.removeEventListener("pointerup", onUp);
        target.removeEventListener("pointercancel", onUp);
        save(storageKey, widthsRef.current);
      };
      target.addEventListener("pointermove", onMove);
      target.addEventListener("pointerup", onUp);
      target.addEventListener("pointercancel", onUp);
    },
    [setWidth, storageKey]
  );

  const resetColumn = useCallback(
    (index) => setWidth(index, defaultsRef.current[index], true),
    [setWidth]
  );

  const nudge = useCallback(
    (index, delta) => setWidth(index, widthsRef.current[index] + delta, true),
    [setWidth]
  );

  const total = widths.reduce((a, b) => a + b, 0);

  return {
    widths,
    wrapRef,
    startResize,
    resetColumn,
    nudge,
    tableStyle: { width: total, minWidth: total, tableLayout: "fixed" },
  };
}

export function ColGroup({ widths }) {
  return (
    <colgroup>
      {widths.map((w, i) => (
        <col key={i} style={{ width: w }} />
      ))}
    </colgroup>
  );
}

export function ColResizer({ cols, index, label = "column" }) {
  return (
    <span
      className="enr-adm-col-resizer"
      role="separator"
      aria-orientation="vertical"
      aria-label={`Resize ${label} column`}
      tabIndex={0}
      title="Drag to resize · double-click to reset"
      onPointerDown={(e) => cols.startResize(index, e)}
      onDoubleClick={() => cols.resetColumn(index)}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") {
          e.preventDefault();
          cols.nudge(index, -12);
        } else if (e.key === "ArrowRight") {
          e.preventDefault();
          cols.nudge(index, 12);
        }
      }}
    />
  );
}
