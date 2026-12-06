import "./CalendarList.scss";

const PT = "America/Los_Angeles";
const DAY = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: PT });
const MONTH_DAY = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: PT });
const TIME = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: PT });

// All-day entries arrive as "YYYY-MM-DD" (no time zone); parse them as local dates so they don't shift.
export function dayOf(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00`) : new Date(value);
}

export function whenText(item) {
  const start = dayOf(item.start);
  if (item.allDay) {
    const last = item.endDate && item.endDate !== item.start ? dayOf(item.endDate) : null;
    return last ? `${MONTH_DAY.format(start)} – ${MONTH_DAY.format(last)}` : MONTH_DAY.format(start);
  }
  const startTime = TIME.format(start);
  if (!item.end) return startTime;
  const end = new Date(item.end);
  const sameDay = MONTH_DAY.format(start) === MONTH_DAY.format(end);
  if (sameDay) return `${startTime} – ${TIME.format(end)}`;
  return `${MONTH_DAY.format(start)} ${startTime} – ${MONTH_DAY.format(end)} ${TIME.format(end)}`;
}

/** Upcoming entries from the BayAreaChess Google Calendar, as a list. */
export default function CalendarList({ items = [], error = false, calendarUrl, emptyText }) {
  if (!items.length) {
    if (error) {
      return (
        <div className="cal-fallback">
          <p>We couldn't load the calendar just now.</p>
          {calendarUrl ? (
            <a href={calendarUrl} target="_blank" rel="noreferrer">
              Open the calendar in Google Calendar ↗
            </a>
          ) : null}
        </div>
      );
    }
    return <p className="cal-empty">{emptyText || "No upcoming events are scheduled yet. Check back soon."}</p>;
  }

  return (
    <>
      <ol className="cal-list">
        {items.map((item) => {
          const day = dayOf(item.start);
          return (
            <li key={item.id} className="cal-item">
              <div className="cal-date" aria-hidden="true">
                <span className="cal-date-day">{DAY.format(day)}</span>
                <span className="cal-date-md">{MONTH_DAY.format(day)}</span>
              </div>
              <div className="cal-body">
                <h3 className="cal-title">{item.title}</h3>
                <p className="cal-meta">
                  <span>{whenText(item)}</span>
                  {item.location ? <span className="cal-loc">{item.location}</span> : null}
                </p>
                {item.registerUrl ? (
                  <a className="cal-register" href={item.registerUrl} target="_blank" rel="noreferrer">
                    Register on ChessRoster ↗
                  </a>
                ) : item.detailsUrl ? (
                  <a className="cal-register" href={item.detailsUrl} target="_blank" rel="noreferrer">
                    Event details ↗
                  </a>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>
      <p className="cal-footnote">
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
    </>
  );
}
