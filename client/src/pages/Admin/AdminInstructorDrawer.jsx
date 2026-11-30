import { useEffect, useRef, useState } from "react";
import {
  INSTRUCTOR_SPECIALTIES,
  INSTRUCTOR_TEACH_TYPES,
  createInstructor,
  deactivateInstructor,
  fetchInstructorById,
  updateInstructor,
  uploadInstructorPhoto,
} from "./enrichmentAdminApi";
import BusyOverlay from "./BusyOverlay";

const PHOTO_ACCEPT = ["image/jpeg", "image/png", "image/webp", "image/gif"];
const PHOTO_MAX_BYTES = 5 * 1024 * 1024;

const EMPTY = {
  firstName: "",
  lastName: "",
  email: "",
  phone: "",
  title: "",
  uscfRating: "",
  bio: "",
  specialties: [],
  canTeach: [],
  active: true,
  showPublic: true,
  backgroundVerified: false,
  photoKey: "",
  photoUrl: null,
};

function initials(first, last, display) {
  if (first || last) return `${(first || "")[0] || ""}${(last || "")[0] || ""}`.toUpperCase();
  return String(display || "IN").slice(0, 2).toUpperCase();
}

/**
 * @param {"add"|"edit"} mode
 */
export default function AdminInstructorDrawer({ mode = "add", instructorId = null, onClose, onSaved }) {
  const [form, setForm] = useState(EMPTY);
  const [meta, setMeta] = useState(null);
  const [busy, setBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState("Saving…");
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(mode === "edit");
  const [photoBusy, setPhotoBusy] = useState(false);
  const photoInput = useRef(null);

  useEffect(() => {
    if (mode !== "edit" || instructorId == null) {
      setForm(EMPTY);
      setMeta(null);
      setLoading(false);
      return undefined;
    }
    let cancelled = false;
    setLoading(true);
    fetchInstructorById(instructorId).then((row) => {
      if (cancelled) return;
      if (!row) {
        setError("Instructor not found.");
        setLoading(false);
        return;
      }
      setMeta(row);
      setForm({
        firstName: row.firstName || "",
        lastName: row.lastName || "",
        email: row.email || "",
        phone: row.phone || "",
        title: row.title || "",
        uscfRating: row.uscfRating != null ? String(row.uscfRating) : "",
        bio: row.bio || "",
        specialties: row.specialties || [],
        canTeach: row.canTeach || [],
        active: row.status === "active",
        showPublic: Boolean(row.showPublic),
        backgroundVerified: Boolean(row.backgroundVerified),
        photoKey: row.photoKey || "",
        photoUrl: row.photoUrl || null,
      });
      setLoading(false);
    }).catch(() => {
      if (cancelled) return;
      setError("Could not load instructor.");
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [mode, instructorId]);

  const setField = (key, value) => setForm((f) => ({ ...f, [key]: value }));

  const toggleSpecialty = (tag) => {
    setForm((f) => ({
      ...f,
      specialties: f.specialties.includes(tag)
        ? f.specialties.filter((t) => t !== tag)
        : [...f.specialties, tag],
    }));
  };

  const toggleTeach = (id) => {
    setForm((f) => ({
      ...f,
      canTeach: f.canTeach.includes(id)
        ? f.canTeach.filter((t) => t !== id)
        : [...f.canTeach, id],
    }));
  };

  const handlePhoto = async (file) => {
    if (!file) return;
    if (!PHOTO_ACCEPT.includes(file.type)) {
      setError("Use a JPG, PNG, WebP or GIF photo.");
      return;
    }
    if (file.size > PHOTO_MAX_BYTES) {
      setError("Photo must be 5 MB or smaller.");
      return;
    }
    setPhotoBusy(true);
    setError(null);
    try {
      const saved = await uploadInstructorPhoto(file);
      setForm((f) => ({ ...f, photoKey: saved.key, photoUrl: saved.url }));
    } catch (err) {
      setError(err?.response?.data?.error || "Photo upload failed. Try again.");
    } finally {
      setPhotoBusy(false);
      if (photoInput.current) photoInput.current.value = "";
    }
  };

  const submit = async () => {
    if (!form.firstName.trim()) {
      setError("First name is required.");
      return;
    }
    if (mode !== "edit" && !form.email.trim()) {
      setError("Email is required for a new instructor.");
      return;
    }
    setBusyLabel(mode === "edit" ? "Saving instructor…" : "Adding instructor…");
    setBusy(true);
    setError(null);
    try {
      const { photoUrl: _photoUrl, ...rest } = form;
      const payload = {
        ...rest,
        uscfRating: form.uscfRating ? Number(form.uscfRating) : null,
        status: form.active ? "active" : "inactive",
      };
      const saved =
        mode === "edit"
          ? await updateInstructor(instructorId, payload)
          : await createInstructor(payload);
      onSaved?.(saved);
      onClose?.();
    } catch (err) {
      setError(err?.response?.data?.error || "Could not save instructor.");
    } finally {
      setBusy(false);
    }
  };

  const deactivate = async () => {
    setBusyLabel("Deactivating instructor…");
    setBusy(true);
    try {
      await deactivateInstructor(instructorId);
      onSaved?.({ status: "inactive" });
      onClose?.();
    } catch (err) {
      setError(err?.response?.data?.error || "Could not deactivate.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="enr-adm-drawer-backdrop" role="presentation" onClick={onClose}>
      <BusyOverlay show={busy} label={busyLabel} />
      <aside
        className="enr-adm-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="enr-adm-instructor-drawer-title"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="enr-adm-drawer-head">
          <div>
            <h2 id="enr-adm-instructor-drawer-title">
              {mode === "edit" ? "Edit Instructor" : "Add New Instructor"}
            </h2>
            <p>
              {mode === "edit"
                ? `Update profile details for ${meta?.displayName || "this instructor"}`
                : "Create a profile. You can assign programs later."}
            </p>
          </div>
          <button type="button" className="enr-adm-drawer-close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </header>

        {loading ? (
          <p className="enr-adm-loading">Loading…</p>
        ) : (
          <div className="enr-adm-drawer-body">
            <div className="enr-adm-inst-photo">
              <input
                ref={photoInput}
                type="file"
                accept={PHOTO_ACCEPT.join(",")}
                hidden
                onChange={(e) => handlePhoto(e.target.files?.[0])}
              />
              {form.photoUrl ? (
                <img className="enr-adm-inst-photo-img" src={form.photoUrl} alt="Instructor" />
              ) : (
                <span
                  className={`enr-adm-inst-avatar enr-adm-inst-avatar--${meta?.avatarTone || "teal"}`}
                >
                  {initials(form.firstName, form.lastName, meta?.displayName)}
                </span>
              )}
              <div>
                <div className="enr-adm-inst-photo-actions">
                  <button
                    type="button"
                    className="enr-adm-btn-ghost"
                    onClick={() => photoInput.current?.click()}
                    disabled={photoBusy}
                  >
                    {photoBusy ? "Uploading…" : form.photoUrl ? "Replace" : "Upload photo"}
                  </button>
                  {form.photoUrl ? (
                    <button
                      type="button"
                      className="enr-adm-btn-ghost"
                      onClick={() => setForm((f) => ({ ...f, photoKey: "", photoUrl: null }))}
                      disabled={photoBusy}
                    >
                      Remove
                    </button>
                  ) : null}
                </div>
                <small>JPG, PNG, WebP or GIF, square works best, max 5 MB</small>
              </div>
            </div>

            <div className="enr-adm-field-row">
              <label className="enr-adm-field">
                <span>First name *</span>
                <input
                  value={form.firstName}
                  onChange={(e) => setField("firstName", e.target.value)}
                />
              </label>
              <label className="enr-adm-field">
                <span>Last name</span>
                <input
                  value={form.lastName}
                  onChange={(e) => setField("lastName", e.target.value)}
                />
              </label>
            </div>

            <div className="enr-adm-field-row">
              <label className="enr-adm-field">
                <span>{mode === "edit" ? "Email" : "Email *"}</span>
                <input
                  type="email"
                  value={form.email}
                  onChange={(e) => setField("email", e.target.value)}
                />
              </label>
              <label className="enr-adm-field">
                <span>Phone</span>
                <input
                  value={form.phone}
                  onChange={(e) => setField("phone", e.target.value)}
                />
              </label>
            </div>

            <div className="enr-adm-field-row">
              <label className="enr-adm-field">
                <span>Title / role</span>
                <input
                  value={form.title}
                  onChange={(e) => setField("title", e.target.value)}
                  placeholder="Lead Coach"
                />
              </label>
              <label className="enr-adm-field">
                <span>Chess rating (USCF)</span>
                <input
                  value={form.uscfRating}
                  onChange={(e) => setField("uscfRating", e.target.value)}
                  placeholder="2150"
                />
              </label>
            </div>

            <label className="enr-adm-field">
              <span>
                {mode === "edit"
                  ? "Short bio (shown on the public site)"
                  : "Short bio"}
              </span>
              <textarea
                rows={3}
                placeholder="Tell families about this instructor's experience and teaching style..."
                value={form.bio}
                onChange={(e) => setField("bio", e.target.value)}
              />
            </label>

            <p className="enr-adm-field-label">Specialties</p>
            <div className="enr-adm-chip-grid">
              {INSTRUCTOR_SPECIALTIES.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  className={form.specialties.includes(tag) ? "is-active" : ""}
                  onClick={() => toggleSpecialty(tag)}
                >
                  {tag}
                </button>
              ))}
            </div>

            <p className="enr-adm-field-label">Can teach</p>
            <div className="enr-adm-teach-checks">
              {INSTRUCTOR_TEACH_TYPES.map((t) => (
                <label key={t.id}>
                  <input
                    type="checkbox"
                    checked={form.canTeach.includes(t.id)}
                    onChange={() => toggleTeach(t.id)}
                  />
                  {t.label}
                </label>
              ))}
            </div>

            {mode === "edit" && meta?.assignedPrograms?.length ? (
              <div className="enr-adm-assigned">
                <p className="enr-adm-field-label">
                  Assigned programs ({meta.programs})
                </p>
                <ul>
                  {meta.assignedPrograms.map((p) => (
                    <li key={p.id}>
                      <strong>{p.title}</strong>
                      <small>{p.detail}</small>
                    </li>
                  ))}
                </ul>
                {meta.morePrograms ? (
                  <button type="button" className="enr-adm-inline-action">
                    + {meta.morePrograms} more programs
                  </button>
                ) : null}
              </div>
            ) : null}

            <label className="enr-adm-toggle">
              <span>
                <strong>Active</strong>
                <small>Can be assigned to new programs.</small>
              </span>
              <input
                type="checkbox"
                checked={form.active}
                onChange={(e) => setField("active", e.target.checked)}
              />
            </label>
            <label className="enr-adm-toggle">
              <span>
                <strong>Show on public website</strong>
                <small>Display profile on the &quot;Our Coaches&quot; page.</small>
              </span>
              <input
                type="checkbox"
                checked={form.showPublic}
                onChange={(e) => setField("showPublic", e.target.checked)}
              />
            </label>
            <label className="enr-adm-toggle">
              <span>
                <strong>Background check verified</strong>
                <small>Required before assigning to school programs.</small>
              </span>
              <input
                type="checkbox"
                checked={form.backgroundVerified}
                onChange={(e) => setField("backgroundVerified", e.target.checked)}
              />
            </label>

            {error ? <p className="enr-adm-error">{error}</p> : null}
          </div>
        )}

        <footer className="enr-adm-drawer-foot">
          {mode === "edit" ? (
            <button
              type="button"
              className="enr-adm-link-danger"
              onClick={deactivate}
              disabled={busy}
            >
              Deactivate
            </button>
          ) : (
            <span className="enr-adm-required-note">* Required fields</span>
          )}
          <div className="enr-adm-drawer-foot-actions">
            <button type="button" className="enr-adm-btn-ghost" onClick={onClose} disabled={busy}>
              Cancel
            </button>
            <button
              type="button"
              className="enr-adm-btn-primary"
              onClick={submit}
              disabled={busy || loading}
            >
              {mode === "edit" ? "Save changes" : "+ Add instructor"}
            </button>
          </div>
        </footer>
      </aside>
    </div>
  );
}
