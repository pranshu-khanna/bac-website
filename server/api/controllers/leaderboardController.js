const bacoinInfo = require("../data/bacoinInfo");
const { getLeaderboardCache } = require("../services/leaderboardFetcher");

exports.getLeaderboard = async (_req, res) => {
  try {
    const cache = await getLeaderboardCache();
    res.json({
      entries: cache.entries,
      totalPlayers: cache.totalPlayers,
      displayLimit: cache.displayLimit ?? 25,
      fetchedAt: cache.fetchedAt,
      updatedNote: "Data synced from the BACoin leaderboard sheet",
      bacoinInfo,
    });
  } catch (err) {
    console.error("getLeaderboard failed:", err.message);
    res.status(500).json({ error: "Could not load leaderboard" });
  }
};
