import { useEffect, useMemo, useState } from "react";
import {
  createOfferingRegistration,
  fetchOfferingRegistrations,
  fetchRegistrationParentChildren,
  searchRegistrationParents,
} from "./enrichmentAdminApi";

function money(cents) {
  if (cents == null || !Number.isFinite(Number(cents))) return "—";
  return `$${(Number(cents) / 100).toFixed(2)}`;
}

function when(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function paypalId(row) {
  return row.paypalTxnId || row.paypalOrderId || "—";
}

function dollarsToCents(value) {
  const cleaned = String(value || "").replace(/[^0-9.]/g, "");
  if (!cleaned) return null;
  const n = Number(cleaned);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100);
}

function centsToDollars(cents) {
  if (cents == null || !Number.isFinite(Number(cents))) return "";
  return (Number(cents) / 100).toFixed(2);
}

const PAGE_SIZE = 10;

function paymentLabel(row) {
  if (row.paymentStatus === "paid") return "Paid";
  if (row.paymentStatus === "pending") return "Pending";
  if (row.paymentStatus === "refunded") return "Refunded";
  if (row.paymentStatus === "failed") return "Failed";
  if (Number(row.amountDueCents) === 0) return "No charge";
  if (row.source === "admin") return "Added by admin";
  return "—";
}

export default function AdminRegistrationPanel({ offeringId }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [parentQuery, setParentQuery] = useState("");
  const [parentMatches, setParentMatches] = useState([]);
  const [searching, setSearching] = useState(false);
  const [selectedParent, setSelectedParent] = useState(null);
  const [children, setChildren] = useState([]);
  const [childrenLoading, setChildrenLoading] = useState(false);
  const [childId, setChildId] = useState("");
  const [amount, setAmount] = useState("");
  const [paypalTxnId, setPaypalTxnId] = useState("");
  const [paidOn, setPaidOn] = useState("");
  const [suggestedAmountCents, setSuggestedAmountCents] = useState(null);
  const [adding, setAdding] = useState(false);
  const [addMessage, setAddMessage] = useState(null);
  const [page, setPage] = useState(1);

  const resetPaymentFields = (suggested = suggestedAmountCents) => {
    setAmount(centsToDollars(suggested));
    setPaypalTxnId("");
    setPaidOn("");
  };

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchOfferingRegistrations(offeringId);
      const nextRows = data?.registrations || [];
      setRows(nextRows);
      const suggested = data?.suggestedAmountCents;
      if (suggested != null) {
        setSuggestedAmountCents(Number(suggested));
        setAmount((current) => current || centsToDollars(suggested));
      }
      return nextRows;
    } catch (err) {
      setError(err.response?.data?.error || "Could not load registrations.");
      setRows([]);
      return [];
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setPage(1);
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offeringId]);

  const total = rows.length;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const safePage = Math.min(page, pageCount);
  const from = total === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1;
  const to = Math.min(safePage * PAGE_SIZE, total);
  const pageRows = useMemo(
    () => rows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [rows, safePage],
  );

  useEffect(() => {
    if (page !== safePage) setPage(safePage);
  }, [page, safePage]);

  useEffect(() => {
    const q = parentQuery.trim();
    if (selectedParent || q.length < 2) {
      setParentMatches([]);
      setSearching(false);
      return undefined;
    }
    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const data = await searchRegistrationParents(q);
        if (!cancelled) setParentMatches(data?.parents || []);
      } catch {
        if (!cancelled) setParentMatches([]);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [parentQuery, selectedParent]);

  const chooseParent = async (parent) => {
    setSelectedParent(parent);
    setParentQuery(parent.name);
    setParentMatches([]);
    setChildId("");
    setChildren([]);
    setChildrenLoading(true);
    setAddMessage(null);
    try {
      const data = await fetchRegistrationParentChildren(parent.id, offeringId);
      setChildren(data?.children || []);
    } catch (err) {
      setChildren([]);
      setAddMessage(err.response?.data?.error || "Could not load children for this parent.");
    } finally {
      setChildrenLoading(false);
    }
  };

  const clearParent = () => {
    setSelectedParent(null);
    setParentQuery("");
    setChildren([]);
    setChildId("");
    resetPaymentFields();
  };

  const amountCents = dollarsToCents(amount);
  const paymentReady =
    amountCents != null &&
    (amountCents === 0 || (paypalTxnId.trim() && paidOn));

  const addRegistration = async (e) => {
    e.preventDefault();
    if (!selectedParent || !childId) {
      setAddMessage("Select a parent, then a child on that profile.");
      return;
    }
    if (amountCents == null) {
      setAddMessage("Enter the payment amount.");
      return;
    }
    if (amountCents > 0 && !paypalTxnId.trim()) {
      setAddMessage("Enter the PayPal ID.");
      return;
    }
    if (amountCents > 0 && !paidOn) {
      setAddMessage("Enter the date of the transaction.");
      return;
    }
    setAdding(true);
    setAddMessage(null);
    try {
      const result = await createOfferingRegistration(offeringId, {
        parentAccountId: selectedParent.id,
        childId: Number(childId),
        amountCents,
        paypalTxnId: paypalTxnId.trim(),
        paidOn,
      });
      setAddMessage(`${result.childName || "Child"} is now registered.`);
      setChildId("");
      resetPaymentFields();
      const nextRows = await load();
      const addedIndex = nextRows.findIndex((row) => row.childId === Number(result.childId));
      if (addedIndex >= 0) setPage(Math.floor(addedIndex / PAGE_SIZE) + 1);
      const data = await fetchRegistrationParentChildren(selectedParent.id, offeringId);
      setChildren(data?.children || []);
    } catch (err) {
      setAddMessage(err.response?.data?.error || "Could not add this registration.");
    } finally {
      setAdding(false);
    }
  };

  return (
    <div className="enr-adm-form-main enr-adm-form-main--solo">
      <section className="enr-adm-form-card">
        <h2>Add registration</h2>
        <p className="enr-adm-form-hint">
          Search for a parent by name, choose a child on that parent&apos;s profile, then enter the
          payment amount, PayPal ID, and transaction date.
        </p>
        <form className="enr-adm-reg-add" onSubmit={addRegistration}>
          <label className="enr-adm-field">
            <span>Parent name</span>
            <input
              type="text"
              value={parentQuery}
              autoComplete="off"
              placeholder="Start typing a parent name"
              onChange={(e) => {
                setSelectedParent(null);
                setChildren([]);
                setChildId("");
                setParentQuery(e.target.value);
                resetPaymentFields();
              }}
            />
            <em>Type at least two characters.</em>
          </label>
          {searching ? <p className="enr-adm-form-hint">Searching parents…</p> : null}
          {!selectedParent && parentMatches.length > 0 ? (
            <ul className="enr-adm-reg-matches">
              {parentMatches.map((parent) => (
                <li key={parent.id}>
                  <button type="button" onClick={() => chooseParent(parent)}>
                    <strong>{parent.name}</strong>
                    <span>{parent.email}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          {!selectedParent && !searching && parentQuery.trim().length >= 2 && parentMatches.length === 0 ? (
            <p className="enr-adm-form-hint">No parents with children matched that name.</p>
          ) : null}

          {selectedParent ? (
            <>
              <p className="enr-adm-reg-selected">
                Selected parent: <strong>{selectedParent.name}</strong>
                {selectedParent.email ? ` · ${selectedParent.email}` : ""}
                <button type="button" className="enr-adm-btn-ghost" onClick={clearParent}>
                  Change
                </button>
              </p>
              <label className="enr-adm-field">
                <span>Child</span>
                <select
                  value={childId}
                  onChange={(e) => setChildId(e.target.value)}
                  disabled={childrenLoading || children.length === 0}
                >
                  <option value="">Select a child</option>
                  {children.map((child) => (
                    <option key={child.id} value={child.id} disabled={child.alreadyRegistered}>
                      {child.name}
                      {child.grade ? ` · Grade ${child.grade}` : ""}
                      {child.alreadyRegistered ? " (already registered)" : ""}
                    </option>
                  ))}
                </select>
              </label>
              {childrenLoading ? (
                <p className="enr-adm-form-hint">Loading children…</p>
              ) : children.length === 0 ? (
                <p className="enr-adm-form-hint">This parent profile has no children yet.</p>
              ) : null}

              {childId ? (
                <div className="enr-adm-reg-payment">
                  <h3>Payment details</h3>
                  <label className="enr-adm-field">
                    <span>Amount</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      placeholder="0.00"
                      value={amount}
                      onChange={(e) =>
                        setAmount(e.target.value.replace(/[^0-9.]/g, "").replace(/(\..*)\./g, "$1"))
                      }
                    />
                  </label>
                  <label className="enr-adm-field">
                    <span>PayPal ID</span>
                    <input
                      type="text"
                      autoComplete="off"
                      placeholder="PayPal transaction ID"
                      value={paypalTxnId}
                      onChange={(e) => setPaypalTxnId(e.target.value)}
                    />
                  </label>
                  <label className="enr-adm-field">
                    <span>Date of transaction</span>
                    <input
                      type="date"
                      value={paidOn}
                      onChange={(e) => setPaidOn(e.target.value)}
                    />
                  </label>
                </div>
              ) : null}
            </>
          ) : null}

          <button
            type="submit"
            className="enr-adm-btn-primary"
            disabled={adding || !selectedParent || !childId || !paymentReady}
          >
            {adding ? "Adding…" : "Add as registered"}
          </button>
          {addMessage ? <p className="enr-adm-reg-message">{addMessage}</p> : null}
        </form>
      </section>

      <section className="enr-adm-form-card">
        <h2>Registrations</h2>
        <p className="enr-adm-form-hint">
          Pending checkouts and confirmed registrations for this program, including PayPal payment
          details when the family paid online.
        </p>
        {error ? <p className="enr-adm-reg-error">{error}</p> : null}
        {loading ? (
          <p className="enr-adm-form-hint">Loading registrations…</p>
        ) : rows.length === 0 ? (
          <p className="enr-adm-form-hint">No pending or enrolled students for this program yet.</p>
        ) : (
          <>
            <div className="enr-adm-table-wrap">
              <table className="enr-adm-table enr-adm-table--registrations">
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Parent</th>
                    <th>Status</th>
                    <th>Amount paid</th>
                    <th>Payment</th>
                    <th>PayPal transaction</th>
                    <th>Registered</th>
                  </tr>
                </thead>
                <tbody>
                  {pageRows.map((row) => (
                    <tr key={row.id}>
                      <td>
                        <strong>{row.childName}</strong>
                        {row.grade ? <div className="enr-adm-reg-sub">Grade {row.grade}</div> : null}
                      </td>
                      <td>
                        {row.parentName || "—"}
                        {row.parentEmail ? <div className="enr-adm-reg-sub">{row.parentEmail}</div> : null}
                      </td>
                      <td>
                        {row.status === "pending"
                          ? "Pending"
                          : row.status === "completed"
                            ? "Completed"
                            : "Enrolled"}
                      </td>
                      <td>{money(row.amountPaidCents)}</td>
                      <td>
                        {paymentLabel(row)}
                        {row.paymentAmountCents != null ? (
                          <div className="enr-adm-reg-sub">{money(row.paymentAmountCents)}</div>
                        ) : null}
                      </td>
                      <td className="enr-adm-reg-txn">
                        {paypalId(row)}
                        {row.paidAt ? <div className="enr-adm-reg-sub">{when(row.paidAt)}</div> : null}
                      </td>
                      <td>{when(row.confirmedAt || row.registeredAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="enr-adm-list-footer">
              <p>
                Showing {from}–{to} of {total} students
              </p>
              <div className="enr-adm-pager">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  aria-label="Previous page"
                >
                  ‹
                </button>
                {Array.from({ length: pageCount }, (_, i) => i + 1).map((n) => (
                  <button
                    key={n}
                    type="button"
                    className={n === safePage ? "is-active" : ""}
                    onClick={() => setPage(n)}
                  >
                    {n}
                  </button>
                ))}
                <button
                  type="button"
                  disabled={safePage >= pageCount}
                  onClick={() => setPage((p) => Math.min(pageCount, p + 1))}
                  aria-label="Next page"
                >
                  ›
                </button>
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
