/**
 * PayPal Orders API v2.
 * PAYPAL_MODE=sandbox (default) → api-m.sandbox.paypal.com
 * PAYPAL_MODE=live → api-m.paypal.com
 */

let cachedToken = { accessToken: null, expiresAt: 0 };

function paypalMode() {
  return String(process.env.PAYPAL_MODE || "sandbox").toLowerCase() === "live" ? "live" : "sandbox";
}

function apiBase() {
  return paypalMode() === "live" ? "https://api-m.paypal.com" : "https://api-m.sandbox.paypal.com";
}

function credentials() {
  const clientId = String(process.env.PAYPAL_CLIENT_ID || "").trim();
  const secret = String(process.env.PAYPAL_CLIENT_SECRET || "").trim();
  if (!clientId || !secret) {
    const err = new Error(
      "PayPal is not configured. Set PAYPAL_CLIENT_ID and PAYPAL_CLIENT_SECRET (and PAYPAL_MODE=sandbox).",
    );
    err.status = 503;
    throw err;
  }
  return { clientId, secret };
}

async function getAccessToken() {
  if (cachedToken.accessToken && Date.now() < cachedToken.expiresAt - 60_000) {
    return cachedToken.accessToken;
  }
  const { clientId, secret } = credentials();
  const auth = Buffer.from(`${clientId}:${secret}`).toString("base64");
  const res = await fetch(`${apiBase()}/v1/oauth2/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${auth}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error_description || data.error || `PayPal auth failed (${res.status})`);
    err.status = 502;
    throw err;
  }
  cachedToken = {
    accessToken: data.access_token,
    expiresAt: Date.now() + Number(data.expires_in || 300) * 1000,
  };
  return cachedToken.accessToken;
}

async function paypalFetch(path, { method = "GET", body } = {}) {
  const token = await getAccessToken();
  const res = await fetch(`${apiBase()}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg =
      data?.message ||
      data?.details?.[0]?.description ||
      data?.error_description ||
      `PayPal request failed (${res.status})`;
    const err = new Error(msg);
    err.status = 502;
    err.paypal = data;
    throw err;
  }
  return data;
}

function formatAmount(cents) {
  return (Number(cents) / 100).toFixed(2);
}

async function createOrder({ amountCents, currency = "USD", customId, description }) {
  const amount = formatAmount(amountCents);
  const order = await paypalFetch("/v2/checkout/orders", {
    method: "POST",
    body: {
      intent: "CAPTURE",
      purchase_units: [
        {
          amount: {
            currency_code: currency,
            value: amount,
          },
          custom_id: customId ? String(customId).slice(0, 127) : undefined,
          description: description ? String(description).slice(0, 127) : undefined,
        },
      ],
    },
  });
  return { orderId: order.id, status: order.status, raw: order };
}

async function captureOrder(orderId) {
  const result = await paypalFetch(`/v2/checkout/orders/${encodeURIComponent(orderId)}/capture`, {
    method: "POST",
    body: {},
  });
  const capture =
    result?.purchase_units?.[0]?.payments?.captures?.[0] ||
    result?.purchase_units?.[0]?.payments?.captures?.find((c) => c.status === "COMPLETED");
  const value = capture?.amount?.value;
  const currency = capture?.amount?.currency_code || "USD";
  const capturedCents = value != null ? Math.round(Number(value) * 100) : null;
  return {
    orderId: result.id,
    status: result.status,
    captureId: capture?.id || null,
    capturedCents,
    currency,
    raw: result,
  };
}

function isConfigured() {
  return Boolean(String(process.env.PAYPAL_CLIENT_ID || "").trim() && String(process.env.PAYPAL_CLIENT_SECRET || "").trim());
}

module.exports = {
  createOrder,
  captureOrder,
  paypalMode,
  isConfigured,
  formatAmount,
};
