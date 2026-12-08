const {
  listChildrenForUser,
  createChildForUser,
  updateChildForUser,
  getProfileForUser,
  updateProfileForUser,
  listPaymentsForUser,
} = require("../services/familyService");
const { publicUser } = require("../services/authService");
const { getDb } = require("../db/pg");

exports.listChildren = async (req, res) => {
  try {
    const children = await listChildrenForUser(req.user.id);
    return res.json({ children });
  } catch (err) {
    console.error("listChildren failed:", err.message);
    return res.status(500).json({ error: "Could not load children." });
  }
};

exports.createChild = async (req, res) => {
  try {
    const child = await createChildForUser(req.user, req.body || {});
    return res.status(201).json({ child });
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500) console.error("createChild failed:", err.message);
    return res.status(status).json({ error: err.message || "Could not add child." });
  }
};

exports.updateChild = async (req, res) => {
  try {
    const child = await updateChildForUser(req.user.id, req.params.id, req.body || {});
    return res.json({ child });
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500) console.error("updateChild failed:", err.message);
    return res.status(status).json({ error: err.message || "Could not update child." });
  }
};

exports.getProfile = async (req, res) => {
  try {
    const profile = await getProfileForUser(req.user);
    return res.json({ profile });
  } catch (err) {
    console.error("getProfile failed:", err.message);
    return res.status(500).json({ error: "Could not load profile." });
  }
};

exports.updateProfile = async (req, res) => {
  try {
    const profile = await updateProfileForUser(req.user, req.body || {});
    const row = await getDb().prepare(`SELECT * FROM users WHERE id = ?`).get(req.user.id);
    return res.json({ profile, user: publicUser(row) });
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500) console.error("updateProfile failed:", err.message);
    return res.status(status).json({ error: err.message || "Could not save profile." });
  }
};

exports.listPayments = async (req, res) => {
  try {
    const payments = await listPaymentsForUser(req.user.id);
    return res.json({ payments });
  } catch (err) {
    console.error("listPayments failed:", err.message);
    return res.status(500).json({ error: "Could not load payments." });
  }
};
