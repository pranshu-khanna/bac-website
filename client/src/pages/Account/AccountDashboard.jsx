import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import api from "../../axios";
import AccountGate from "./AccountGate";
import "./Account.scss";

function formatMoney(cents, currency = "USD") {
  return (Number(cents) / 100).toLocaleString("en-US", {
    style: "currency",
    currency: currency || "USD",
  });
}

function formatDate(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(+d)) return "—";
  return d.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function DashboardBody() {
  const [payments, setPayments] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    api
      .get("/family/payments")
      .then((res) => {
        if (!cancelled) setPayments(res.data.payments || []);
      })
      .catch((err) => {
        if (!cancelled) setError(err?.response?.data?.error || "Could not load payments.");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <main className="content-main constrain account-page">
      <div className="account-shell">
        <h1 className="account-title">Dashboard</h1>
        <p className="account-intro">
          Your enrichment payment history. Manage family details in{" "}
          <Link to="/account/me">My Account</Link>.
        </p>

        {error ? <p className="account-msg account-msg--err">{error}</p> : null}

        {payments == null && !error ? <p className="muted">Loading payments…</p> : null}

        {payments && !payments.length ? (
          <p className="account-pay-empty">No payments yet. Register a child on an enrichment program page to get started.</p>
        ) : null}

        {payments?.length ? (
          <div className="account-card" style={{ padding: 0, overflowX: "auto" }}>
            <table className="account-pay-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Program</th>
                  <th>Child</th>
                  <th>Amount</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {payments.map((p) => (
                  <tr key={p.id}>
                    <td>{formatDate(p.paidAt || p.createdAt)}</td>
                    <td>
                      {p.programSlug ? (
                        <Link to={`/enrichment/${p.programSlug}`}>{p.programTitle || "Program"}</Link>
                      ) : (
                        p.programTitle || "—"
                      )}
                    </td>
                    <td>
                      {[p.childFirstName, p.childLastName].filter(Boolean).join(" ") || "—"}
                    </td>
                    <td>{formatMoney(p.amountCents, p.currency)}</td>
                    <td>
                      <span
                        className={`account-status-pill${
                          p.status === "pending" ? " is-pending" : p.status === "failed" ? " is-failed" : ""
                        }`}
                      >
                        {p.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>
    </main>
  );
}

export default function AccountDashboard() {
  return (
    <AccountGate>
      <DashboardBody />
    </AccountGate>
  );
}
