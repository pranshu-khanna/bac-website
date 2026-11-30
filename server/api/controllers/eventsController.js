const { getUpcomingEvents, CALENDAR_URL } = require("../services/calendarFeed");

exports.getEvents = async (_req, res) => {
  const feed = await getUpcomingEvents();
  res.json({
    title: "Upcoming events",
    items: feed.items,
    updatedAt: feed.updatedAt,
    error: feed.error,
    calendarUrl: CALENDAR_URL,
    notice:
      "Listings come from the BayAreaChess events calendar. Registration links open on ChessRoster.",
  });
};
