const {
  createRegistration,
  createPaypalOrderForPayment,
  capturePaypalOrderForPayment,
} = require("../services/checkoutService");
const { isConfigured, paypalMode } = require("../services/paypal");

exports.getPaypalConfig = (_req, res) => {
  res.json({
    configured: isConfigured(),
    mode: paypalMode(),
  });
};

exports.createRegistration = async (req, res) => {
  try {
    const result = await createRegistration(req.user, req.body || {});
    return res.status(201).json(result);
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500) console.error("createRegistration failed:", err.message);
    return res.status(status).json({ error: err.message || "Could not start registration." });
  }
};

exports.createPaypalOrder = async (req, res) => {
  try {
    const { paymentId } = req.body || {};
    const result = await createPaypalOrderForPayment(req.user, paymentId);
    return res.json(result);
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500) console.error("createPaypalOrder failed:", err.message);
    return res.status(status).json({ error: err.message || "Could not create PayPal order." });
  }
};

exports.capturePaypalOrder = async (req, res) => {
  try {
    const result = await capturePaypalOrderForPayment(req.user, req.body || {});
    return res.json(result);
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500) console.error("capturePaypalOrder failed:", err.message);
    return res.status(status).json({ error: err.message || "Could not capture PayPal payment." });
  }
};
