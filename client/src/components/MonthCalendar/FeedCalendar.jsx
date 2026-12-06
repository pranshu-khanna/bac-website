import { useMemo, useState } from "react";
import CalendarList, { dayOf, whenText } from "../CalendarList/CalendarList";
import "./MonthCalendar.scss";

/**
 * Month-grid view of the BayAreaChess Google Calendar feed, laid out like the Enrichment calendar:
 * month picker, grid of days with dots, and a panel listing the selected day's entries.
 * `items` are the feed items ({ id, title, allDay, start, end, endDate, location, registerUrl }).
 */

const PT = "America/Los_Angeles";
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const PAGE_SIZE = 3;
const MAX_SPAN_DAYS = 31;
const YMD = new Intl.DateTimeFormat("en-CA", {
  timeZone: PT,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function nextDay(key) {
  const d = new Date(`${key}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** Every Pacific-time calendar day an entry touches ("YYYY-MM-DD"), first to last. */
function dayKeys(item) {
  const first = item.allDay ? item.start : YMD.format(new Date(item.start));
  let last = first;
  if (item.allDay && item.endDate) {
    last = item.endDate; // inclusive last day
  } else if (!item.allDay && item.end) {
    last = YMD.format(new Date(new Date(item.end).getTime() - 60000)); // ending at midnight stays on the prior day
  }
  if (last < first) last = first;
  const keys = [first];
  while (keys[keys.length - 1] < last && keys.length < MAX_SPAN_DAYS) {
    keys.push(nextDay(keys[keys.length - 1]));
  }
  return keys;
}

function monthLabel(ym) {
  const [y, m] = ym.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleString("en-US", { month: "long", year: "numeric" });
}

function monthCells(ym) {
  const [y, m] = ym.split("-").map(Number);
  const leading = new Date(y, m - 1, 1).getDay();
  const total = new Date(y, m, 0).getDate();
  const cells = Array(leading).fill(null);
  for (let d = 1; d <= total; d += 1) {
    cells.push(`${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`);
  }
  return cells;
}

/** The day to show first: today (or the next day with entries) in the current month, else the month's first entry. */
function defaultDay(byDate, month, today) {
  const days = [...byDate.keys()].filter((k) => k.startsWith(month)).sort();
  if (!days.length) return null;
  return days.find((k) => k >= today) || days[0];
}

export default function FeedCalendar({ items = [], error = false, calendarUrl, emptyText }) {
  const today = YMD.format(new Date());

  const { byDate, months } = useMemo(() => {
    const map = new Map();
    for (const item of items) {
      for (const key of dayKeys(item)) {
        if (!map.has(key)) map.set(key, []);
        map.get(key).push(item);
      }
    }
    for (const list of map.values()) list.sort((a, b) => String(a.start).localeCompare(String(b.start)));
    const set = new Set([...map.keys()].map((k) => k.slice(0, 7)));
    set.add(today.slice(0, 7)); // always allow jumping back to the current month
    return { byDate: map, months: [...set].sort() };
  }, [items, today]);

  const [month, setMonth] = useState(() => {
    const current = today.slice(0, 7);
    return months.includes(current) ? current : months.find((m) => m > current) || months[months.length - 1];
  });
  const [selectedDate, setSelectedDate] = useState(() => defaultDay(byDate, month, today));
  const [page, setPage] = useState(0);

  if (!items.length) {
    return <CalendarList items={[]} error={error} calendarUrl={calendarUrl} emptyText={emptyText} />;
  }

  const cells = monthCells(month);
  const monthCount = new Set(
    [...byDate.entries()].filter(([k]) => k.startsWith(month)).flatMap(([, list]) => list.map((i) => i.id)),
  ).size;

  const dayItems = selectedDate ? byDate.get(selectedDate) || [] : [];
  const pageCount = Math.max(1, Math.ceil(dayItems.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const pageItems = dayItems.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE);

  const selectDay = (key) => {
    setSelectedDate(key);
    setPage(0);
  };

  const changeMonth = (value) => {
    setMonth(value);
    selectDay(defaultDay(byDate, value, today));
  };

  return (
    <div className="enr-cal enr-cal--on-cream">
      <div className="enr-cal-filters" role="group" aria-label="Calendar filters">
        <label className="enr-cal-filter">
          <span>Month</span>
          <select value={month} onChange={(e) => changeMonth(e.target.value)}>
            {months.map((ym) => (
              <option key={ym} value={ym}>
                {monthLabel(ym)}
              </option>
            ))}
          </select>
        </label>
      </div>

      <p className="enr-cal-count">
        {monthCount} event{monthCount === 1 ? "" : "s"} in {monthLabel(month)}
      </p>

      <div className="enr-cal-layout">
        <div className="enr-cal-grid" role="grid" aria-label={monthLabel(month)}>
          {WEEKDAYS.map((day) => (
            <div key={day} className="enr-cal-dow" role="columnheader">
              {day}
            </div>
          ))}
          {cells.map((dateKey, index) => {
            if (!dateKey) {
              return <div key={`empty-${index}`} className="enr-cal-cell enr-cal-cell--empty" />;
            }
            const list = byDate.get(dateKey) || [];
            const selected = selectedDate === dateKey;
            return (
              <button
                key={dateKey}
                type="button"
                className={`enr-cal-cell${list.length ? " has-events" : ""}${selected ? " is-selected" : ""}${
                  dateKey === today ? " is-today" : ""
                }`}
                onClick={() => selectDay(dateKey)}
                aria-pressed={selected}
                aria-label={`${dateKey}, ${list.length} event${list.length === 1 ? "" : "s"}`}
              >
                <span className="enr-cal-daynum">{Number(dateKey.slice(-2))}</span>
                {list.length > 0 ? (
                  <span className="enr-cal-dots" aria-hidden>
                    {list.slice(0, 3).map((item) => (
                      <span key={item.id} className="enr-cal-dot" />
                    ))}
                    {list.length > 3 ? <span className="enr-cal-more">+{list.length - 3}</span> : null}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        <aside className="enr-cal-detail">
          <h3 className="enr-cal-detail-title">
            {selectedDate
              ? dayOf(selectedDate).toLocaleDateString("en-US", {
                  weekday: "long",
                  month: "long",
                  day: "numeric",
                  year: "numeric",
                })
              : "Select a day"}
          </h3>
          {!selectedDate ? (
            <p className="enr-cal-detail-empty">Click a date to see events.</p>
          ) : dayItems.length === 0 ? (
            <p className="enr-cal-detail-empty">Nothing is scheduled for this day.</p>
          ) : (
            <>
              <ul className="enr-cal-event-list">
                {pageItems.map((item) => (
                  <li key={item.id} className="enr-cal-event">
                    <span className="enr-cal-event-title">{item.title}</span>
                    <p className="enr-cal-event-meta">
                      {[whenText(item), item.location].filter(Boolean).join(" · ")}
                    </p>
                    {item.registerUrl ? (
                      <a className="enr-cal-register" href={item.registerUrl} target="_blank" rel="noreferrer">
                        Register on ChessRoster ↗
                      </a>
                    ) : item.detailsUrl ? (
                      <a className="enr-cal-register" href={item.detailsUrl} target="_blank" rel="noreferrer">
                        Event details ↗
                      </a>
                    ) : null}
                  </li>
                ))}
              </ul>
              {dayItems.length > PAGE_SIZE ? (
                <div className="enr-cal-pager" role="navigation" aria-label="Event list pages">
                  <button
                    type="button"
                    className="enr-cal-pager-btn"
                    onClick={() => setPage((p) => Math.max(0, p - 1))}
                    disabled={safePage <= 0}
                    aria-label="Previous events"
                  >
                    <span aria-hidden>‹</span>
                  </button>
                  <p className="enr-cal-pager-status">
                    {safePage * PAGE_SIZE + 1}–{Math.min((safePage + 1) * PAGE_SIZE, dayItems.length)} of{" "}
                    {dayItems.length}
                  </p>
                  <button
                    type="button"
                    className="enr-cal-pager-btn"
                    onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
                    disabled={safePage >= pageCount - 1}
                    aria-label="Next events"
                  >
                    <span aria-hidden>›</span>
                  </button>
                </div>
              ) : null}
            </>
          )}
        </aside>
      </div>

      <p className="enr-cal-footnote">
        Times are Pacific.
        {calendarUrl ? (
          <>
            {" "}
            <a href={calendarUrl} target="_blank" rel="noreferrer">
              Full calendar ↗
            </a>
          </>
        ) : null}
      </p>
    </div>
  );
}
