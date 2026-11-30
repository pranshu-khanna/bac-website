import { useEffect, useState } from "react";
import api from "../../axios";
import CalendarList from "../../components/CalendarList/CalendarList";
import "./Events.scss";

export default function Events() {
  const [data, setData] = useState(null);

  useEffect(() => {
    api.get("/events").then((res) => setData(res.data));
  }, []);

  if (!data) return <main className="content-main constrain"><p className="muted">Loading…</p></main>;

  return (
    <main className="content-main">
      <section className="home-events" aria-labelledby="events-heading">
        <div className="constrain">
          <h1 id="events-heading" className="home-events-title">
            {data.title}
          </h1>
          <p className="home-events-notice">{data.notice}</p>
          <CalendarList
            items={data.items}
            error={data.error}
            calendarUrl={data.calendarUrl}
            emptyText="No upcoming events are scheduled yet. Check back soon."
          />
        </div>
      </section>
    </main>
  );
}
