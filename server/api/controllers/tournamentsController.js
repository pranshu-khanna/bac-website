const { getUpcomingEvents, CALENDAR_URL } = require("../services/calendarFeed");

exports.getTournaments = async (_req, res) => {
  const feed = await getUpcomingEvents();
  res.json({
    title: "Upcoming tournaments",
    items: feed.items,
    updatedAt: feed.updatedAt,
    error: feed.error,
    calendarUrl: CALENDAR_URL,
    openUrl: "https://bayareachess.chessroster.com/tournaments",
    openLabel: "Click here to open directly in ChessRoster",
  });
};
