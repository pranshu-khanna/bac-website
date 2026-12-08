import { useEffect, useState } from "react";
import api from "../../axios";
import { useAuth } from "../../context/AuthContext";
import AccountGate from "./AccountGate";
import "./Account.scss";

function emptyChildForm() {
  return {
    firstName: "",
    lastName: "",
    preferredName: "",
    dateOfBirth: "",
    grade: "",
    schoolName: "",
    gender: "",
    uscfId: "",
    chessKidUsername: "",
    medicalNotes: "",
    notes: "",
  };
}

function childToForm(child = {}) {
  return {
    firstName: child.firstName || "",
    lastName: child.lastName || "",
    preferredName: child.preferredName || "",
    dateOfBirth: (child.dateOfBirth || "").slice(0, 10),
    grade: child.grade || "",
    schoolName: child.schoolName || "",
    gender: child.gender || "",
    uscfId: child.uscfId || "",
    chessKidUsername: child.chessKidUsername || "",
    medicalNotes: child.medicalNotes || "",
    notes: child.notes || "",
  };
}

function ChildFields({ form, setField, busy, ratings }) {
  return (
    <>
      <p className="account-section-label">Name</p>
      <div className="account-form-row account-form-row--2">
        <label className="account-label">
          First name
          <input
            className="account-input"
            value={form.firstName}
            onChange={(e) => setField("firstName", e.target.value)}
            autoComplete="given-name"
            required
            disabled={busy}
          />
        </label>
        <label className="account-label">
          Last name
          <input
            className="account-input"
            value={form.lastName}
            onChange={(e) => setField("lastName", e.target.value)}
            autoComplete="family-name"
            required
            disabled={busy}
          />
        </label>
      </div>
      <label className="account-label">
        Preferred name
        <input
          className="account-input"
          value={form.preferredName}
          onChange={(e) => setField("preferredName", e.target.value)}
          disabled={busy}
        />
      </label>

      <p className="account-section-label">School</p>
      <div className="account-form-row account-form-row--2">
        <label className="account-label">
          Date of birth
          <input
            className="account-input"
            type="date"
            value={form.dateOfBirth}
            onChange={(e) => setField("dateOfBirth", e.target.value)}
            disabled={busy}
          />
        </label>
        <label className="account-label">
          Grade
          <input
            className="account-input"
            value={form.grade}
            onChange={(e) => setField("grade", e.target.value)}
            placeholder="K, 1, 2…"
            disabled={busy}
          />
        </label>
      </div>
      <div className="account-form-row account-form-row--2">
        <label className="account-label">
          School
          <input
            className="account-input"
            value={form.schoolName}
            onChange={(e) => setField("schoolName", e.target.value)}
            disabled={busy}
          />
        </label>
        <label className="account-label">
          Gender
          <select
            className="account-input"
            value={form.gender}
            onChange={(e) => setField("gender", e.target.value)}
            disabled={busy}
          >
            <option value="">Prefer not to say</option>
            <option value="female">Female</option>
            <option value="male">Male</option>
            <option value="nonbinary">Non-binary</option>
            <option value="other">Other</option>
          </select>
        </label>
      </div>

      <p className="account-section-label">Chess profiles</p>
      <div className="account-form-row account-form-row--2">
        <label className="account-label">
          USCF ID
          <input
            className="account-input"
            value={form.uscfId}
            onChange={(e) => setField("uscfId", e.target.value)}
            disabled={busy}
          />
          {ratings?.uscfRating != null ? (
            <span className="account-hint">Current rating: {ratings.uscfRating}</span>
          ) : null}
        </label>
        <label className="account-label">
          ChessKid username
          <input
            className="account-input"
            value={form.chessKidUsername}
            onChange={(e) => setField("chessKidUsername", e.target.value)}
            disabled={busy}
          />
          {ratings?.chessKidRating != null ? (
            <span className="account-hint">Current rating: {ratings.chessKidRating}</span>
          ) : null}
        </label>
      </div>

      <p className="account-section-label">Notes</p>
      <label className="account-label">
        Medical notes
        <textarea
          className="account-input account-textarea"
          rows={3}
          value={form.medicalNotes}
          onChange={(e) => setField("medicalNotes", e.target.value)}
          placeholder="Allergies, medications, or other medical notes for staff"
          disabled={busy}
        />
      </label>
      <label className="account-label">
        Other notes
        <textarea
          className="account-input account-textarea"
          rows={2}
          value={form.notes}
          onChange={(e) => setField("notes", e.target.value)}
          disabled={busy}
        />
      </label>
    </>
  );
}

function SelfTab() {
  const { login, token } = useAuth();
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    api
      .get("/family/profile")
      .then((res) => {
        if (!cancelled) setForm(res.data.profile);
      })
      .catch((err) => {
        if (!cancelled) setError(err?.response?.data?.error || "Could not load profile.");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const setField = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const handleSave = async (e) => {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    setError(null);
    try {
      const res = await api.put("/family/profile", form);
      setForm(res.data.profile);
      if (res.data.user) login(res.data.user, token);
      setMessage("Profile saved.");
    } catch (err) {
      setError(err?.response?.data?.error || "Could not save profile.");
    } finally {
      setBusy(false);
    }
  };

  if (!form && !error) return <p className="muted">Loading…</p>;
  if (!form) return <p className="account-msg account-msg--err">{error}</p>;

  return (
    <div className="account-card">
      {message ? <p className="account-msg account-msg--ok">{message}</p> : null}
      {error ? <p className="account-msg account-msg--err">{error}</p> : null}
      <form className="account-form" onSubmit={handleSave}>
        <p className="account-section-label">Account</p>
        <label className="account-label">
          Email
          <input
            className="account-input account-input--readonly"
            type="email"
            value={form.email || ""}
            disabled
            readOnly
          />
          <span className="account-hint">Email is tied to your login and cannot be changed here.</span>
        </label>

        <p className="account-section-label">Name</p>
        <div className="account-form-row account-form-row--2">
          <label className="account-label">
            First name
            <input
              className="account-input"
              value={form.firstName || ""}
              onChange={(e) => setField("firstName", e.target.value)}
              autoComplete="given-name"
              required
              disabled={busy}
            />
          </label>
          <label className="account-label">
            Last name
            <input
              className="account-input"
              value={form.lastName || ""}
              onChange={(e) => setField("lastName", e.target.value)}
              autoComplete="family-name"
              required
              disabled={busy}
            />
          </label>
        </div>

        <p className="account-section-label">Contact</p>
        <div className="account-form-row account-form-row--2">
          <label className="account-label">
            Phone
            <input
              className="account-input"
              type="tel"
              value={form.phone || ""}
              onChange={(e) => setField("phone", e.target.value)}
              autoComplete="tel"
              disabled={busy}
            />
          </label>
          <label className="account-label">
            Relationship
            <select
              className="account-input"
              value={form.relationship || "guardian"}
              onChange={(e) => setField("relationship", e.target.value)}
              disabled={busy}
            >
              <option value="mother">Mother</option>
              <option value="father">Father</option>
              <option value="guardian">Guardian</option>
              <option value="other">Other</option>
            </select>
          </label>
        </div>

        <p className="account-section-label">Mailing address</p>
        <label className="account-label">
          Address
          <input
            className="account-input"
            value={form.addressLine1 || ""}
            onChange={(e) => setField("addressLine1", e.target.value)}
            autoComplete="address-line1"
            disabled={busy}
          />
        </label>
        <label className="account-label">
          Address line 2
          <input
            className="account-input"
            value={form.addressLine2 || ""}
            onChange={(e) => setField("addressLine2", e.target.value)}
            autoComplete="address-line2"
            disabled={busy}
          />
        </label>
        <div className="account-form-row account-form-row--2">
          <label className="account-label">
            City
            <input
              className="account-input"
              value={form.city || ""}
              onChange={(e) => setField("city", e.target.value)}
              autoComplete="address-level2"
              disabled={busy}
            />
          </label>
          <label className="account-label">
            State
            <input
              className="account-input"
              value={form.state || ""}
              onChange={(e) => setField("state", e.target.value)}
              autoComplete="address-level1"
              disabled={busy}
            />
          </label>
        </div>
        <div className="account-form-row account-form-row--2">
          <label className="account-label">
            Postal code
            <input
              className="account-input"
              value={form.postalCode || ""}
              onChange={(e) => setField("postalCode", e.target.value)}
              autoComplete="postal-code"
              disabled={busy}
            />
          </label>
          <label className="account-label">
            Country
            <input
              className="account-input"
              value={form.country || "US"}
              onChange={(e) => setField("country", e.target.value)}
              autoComplete="country-name"
              disabled={busy}
            />
          </label>
        </div>

        <p className="account-section-label">Emergency contact</p>
        <div className="account-form-row account-form-row--2">
          <label className="account-label">
            Contact name
            <input
              className="account-input"
              value={form.emergencyName || ""}
              onChange={(e) => setField("emergencyName", e.target.value)}
              disabled={busy}
            />
          </label>
          <label className="account-label">
            Contact phone
            <input
              className="account-input"
              type="tel"
              value={form.emergencyPhone || ""}
              onChange={(e) => setField("emergencyPhone", e.target.value)}
              disabled={busy}
            />
          </label>
        </div>

        <div className="account-actions">
          <button type="submit" className="btn primary" disabled={busy}>
            {busy ? "Saving…" : "Save details"}
          </button>
        </div>
      </form>
    </div>
  );
}

function ChildEditor({ child, onSaved, onCancel }) {
  const [form, setForm] = useState(() => childToForm(child));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const setField = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const handleSave = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api.patch(`/family/children/${child.id}`, form);
      onSaved(res.data.child);
    } catch (err) {
      setError(err?.response?.data?.error || "Could not update child.");
      setBusy(false);
    }
  };

  return (
    <div className="account-card">
      {error ? <p className="account-msg account-msg--err">{error}</p> : null}
      <form className="account-form" onSubmit={handleSave}>
        <ChildFields
          form={form}
          setField={setField}
          busy={busy}
          ratings={{ uscfRating: child.uscfRating, chessKidRating: child.chessKidRating }}
        />
        <div className="account-actions">
          <button type="submit" className="btn primary" disabled={busy}>
            {busy ? "Saving…" : "Save child"}
          </button>
          <button type="button" className="btn secondary" disabled={busy} onClick={onCancel}>
            Cancel
          </button>
        </div>
      </form>
    </div>
  );
}

function FamilyTab() {
  const [children, setChildren] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [adding, setAdding] = useState(false);
  const [addForm, setAddForm] = useState(emptyChildForm());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [message, setMessage] = useState(null);

  const load = async () => {
    const res = await api.get("/family/children");
    setChildren(res.data.children || []);
  };

  useEffect(() => {
    let cancelled = false;
    load().catch((err) => {
      if (!cancelled) setError(err?.response?.data?.error || "Could not load children.");
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const setAddField = (key, value) => setAddForm((prev) => ({ ...prev, [key]: value }));

  const handleAdd = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await api.post("/family/children", addForm);
      setAddForm(emptyChildForm());
      setAdding(false);
      await load();
      setMessage("Child added.");
    } catch (err) {
      setError(err?.response?.data?.error || "Could not add child.");
    } finally {
      setBusy(false);
    }
  };

  if (children == null && !error) return <p className="muted">Loading…</p>;

  return (
    <div className="account-family">
      {message ? <p className="account-msg account-msg--ok">{message}</p> : null}
      {error ? <p className="account-msg account-msg--err">{error}</p> : null}

      {children?.length ? (
        <ul className="account-child-list">
          {children.map((child) => (
            <li key={child.id}>
              {editingId === child.id ? (
                <ChildEditor
                  child={child}
                  onCancel={() => setEditingId(null)}
                  onSaved={(updated) => {
                    setChildren((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
                    setEditingId(null);
                    setMessage("Child updated.");
                  }}
                />
              ) : (
                <div className="account-card account-child-summary">
                  <div className="account-child-head">
                    <div>
                      <p className="account-child-name">
                        {child.firstName} {child.lastName}
                        {child.preferredName ? ` (“${child.preferredName}”)` : ""}
                      </p>
                      <p className="account-child-meta">
                        {[
                          child.grade ? `Grade ${child.grade}` : null,
                          child.schoolName || null,
                          child.dateOfBirth ? `DOB ${String(child.dateOfBirth).slice(0, 10)}` : null,
                        ]
                          .filter(Boolean)
                          .join(" · ") || "No school details yet"}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="btn secondary"
                      onClick={() => {
                        setAdding(false);
                        setEditingId(child.id);
                      }}
                    >
                      Edit
                    </button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <div className="account-card">
          <p className="account-pay-empty">No children on your account yet.</p>
        </div>
      )}

      {adding ? (
        <div className="account-card">
          <form className="account-form" onSubmit={handleAdd}>
            <ChildFields form={addForm} setField={setAddField} busy={busy} />
            <div className="account-actions">
              <button type="submit" className="btn primary" disabled={busy}>
                {busy ? "Saving…" : "Add child"}
              </button>
              <button
                type="button"
                className="btn secondary"
                disabled={busy}
                onClick={() => {
                  setAdding(false);
                  setAddForm(emptyChildForm());
                }}
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      ) : (
        <div className="account-actions">
          <button
            type="button"
            className="btn primary"
            onClick={() => {
              setEditingId(null);
              setAdding(true);
            }}
          >
            Add child
          </button>
        </div>
      )}
    </div>
  );
}

function MyAccountBody() {
  const [tab, setTab] = useState("self");

  return (
    <main className="content-main constrain account-page">
      <div className="account-shell">
        <h1 className="account-title">My Account</h1>
        <p className="account-intro">Update your contact details and manage children on your account.</p>

        <div className="account-tabs" role="tablist" aria-label="Account sections">
          <button
            type="button"
            role="tab"
            className={`account-tab${tab === "self" ? " is-active" : ""}`}
            aria-selected={tab === "self"}
            onClick={() => setTab("self")}
          >
            Self details
          </button>
          <button
            type="button"
            role="tab"
            className={`account-tab${tab === "family" ? " is-active" : ""}`}
            aria-selected={tab === "family"}
            onClick={() => setTab("family")}
          >
            Family
          </button>
        </div>

        {tab === "self" ? <SelfTab /> : <FamilyTab />}
      </div>
    </main>
  );
}

export default function AccountMyAccount() {
  return (
    <AccountGate>
      <MyAccountBody />
    </AccountGate>
  );
}
