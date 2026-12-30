import { useEffect, useMemo, useState } from "react";
import {
  fetchEnrichmentById,
  fetchEnrichmentFormOptions,
  publishEnrichment,
  saveEnrichmentDraft,
} from "./enrichmentAdminApi";
import { enrichmentLogger } from "./enrichmentLogger";
import EnrichmentRichTextEditor from "./EnrichmentRichTextEditor";
import InstructorMultiSelect from "./InstructorMultiSelect";
import LocationSearch from "./LocationSearch";
import NoClassCalendar from "./NoClassCalendar";
import GradeMultiSelect, { selectedGrades } from "./GradeMultiSelect";
import SkillLevelMultiSelect from "./SkillLevelMultiSelect";
import CoverImageUpload from "./CoverImageUpload";
import BusyOverlay from "./BusyOverlay";
import AdminRegistrationPanel from "./AdminRegistrationPanel";

const DAYS = [
  { id: 1, label: "Mon" },
  { id: 2, label: "Tue" },
  { id: 3, label: "Wed" },
  { id: 4, label: "Thu" },
  { id: 5, label: "Fri" },
  { id: 6, label: "Sat" },
  { id: 0, label: "Sun" },
];

/** Camp-only season (stored in enr_offerings.camp_season; "" = none). */
const CAMP_SEASONS = [
  { id: "", label: "- None -" },
  { id: "spring", label: "Spring" },
  { id: "summer", label: "Summer" },
  { id: "fall", label: "Fall" },
  { id: "winter", label: "Winter" },
];

const EMPTY = {
  type: "afterschool",
  title: "",
  campSeason: "",
  shortDescription: "",
  fullDescription: "",
  dateStart: "",
  dateEnd: "",
  meetingDays: [1],
  startTime: "",
  endTime: "",
  noClassDates: [],
  format: "in_person",
  locationFull: "",
  locationId: null,
  priceCents: 0,
  earlyBirdMode: "none",
  earlyBirdCents: null,
  earlyBirdUntil: "",
  registerWithSchool: false,
  registrationDetails: "",
  capacity: 20,
  grades: [],
  regOpens: "",
  regCloses: "",
  status: "draft",
  promoteOnHome: false,
  durationHours: "",
  enableWaitlist: true,
  emailConfirmation: true,
  instructorId: "",
  instructorIds: [],
  skillLevelIds: [],
  coverName: null,
  coverImageKey: "",
  coverImageUrl: null,
  // Public detail page (enr_pages + single HTML body)
  pageSlug: "",
  kicker: "",
  intro: "",
  notice: "",
  highlightWhen: "",
  highlightWhere: "",
  highlightCost: "",
  highlightDetail: "",
  ctaLabel: "Register",
  ctaHref: "/login",
  bodyHtml: "",
};

function centsToInput(cents) {
  if (cents == null || cents === "") return "";
  return (Number(cents) / 100).toFixed(2);
}

function inputToCents(value) {
  const n = Number(String(value).replace(/[^0-9.]/g, ""));
  if (Number.isNaN(n)) return 0;
  return Math.round(n * 100);
}

/** Dollar field. Shows the typed text while focused, then formats to 0.00 on blur. */
function PriceInput({ cents, onChange, placeholder, emptyCents = 0 }) {
  const [text, setText] = useState("");
  const [focused, setFocused] = useState(false);

  const shown = focused ? text : centsToInput(cents);

  const commit = (raw) => {
    const cleaned = String(raw || "").replace(/[^0-9.]/g, "");
    const singleDot = cleaned.replace(/(\..*)\./g, "$1");
    if (singleDot === "" || singleDot === ".") {
      onChange(emptyCents);
      return emptyCents;
    }
    const next = inputToCents(singleDot);
    onChange(next);
    return next;
  };

  return (
    <input
      type="text"
      inputMode="decimal"
      autoComplete="off"
      placeholder={placeholder}
      value={shown}
      onFocus={() => {
        setFocused(true);
        setText(cents == null || cents === "" ? "" : centsToInput(cents));
      }}
      onChange={(e) => {
        const cleaned = e.target.value.replace(/[^0-9.]/g, "").replace(/(\..*)\./g, "$1");
        setText(cleaned);
        commit(cleaned);
      }}
      onBlur={() => {
        const next = commit(text);
        setFocused(false);
        setText(next == null || next === "" ? "" : centsToInput(next));
      }}
    />
  );
}

/**
 * Shared Create / Edit enrichment form.
 * @param {"create"|"edit"} mode
 * @param {string} [initialType] — create mode: kind from left-nav (afterschool, camp, …)
 */
export default function AdminEnrichmentForm({
  mode = "create",
  enrichmentId = null,
  initialType = "afterschool",
  onCancel,
  onArchivedRequest,
  onSaved,
  onAddLocation,
  coachMode = false,
}) {
  // Coach mode: a coach editing a program they are assigned to. Content is editable; the program's type,
  // publish status, page slug, coaches and home-page promotion are admin-only (the API enforces this).
  // Coaches may also archive the program and manage locations.
  const [options, setOptions] = useState(null);
  const [form, setForm] = useState(() => ({ ...EMPTY, type: initialType }));
  const [meta, setMeta] = useState(null);
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState("Saving…");
  const [loading, setLoading] = useState(true);
  const [savedId, setSavedId] = useState(enrichmentId);
  const [formTab, setFormTab] = useState("basic");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      const opts = await fetchEnrichmentFormOptions();
      if (cancelled) return;
      setOptions(opts);

      if (mode === "edit" && enrichmentId != null) {
        const row = await fetchEnrichmentById(enrichmentId);
        if (cancelled) return;
        if (row) {
          setForm({
            ...EMPTY,
            ...row,
            shortDescription: row.shortDescription || "",
            instructorId: row.instructorId || "",
            instructorIds: (row.instructorIds || []).map(String),
            skillLevelIds: (row.skillLevelIds || []).map(String),
            noClassDates: Array.isArray(row.noClassDates) ? row.noClassDates : [],
            grades: selectedGrades(row.grades),
            type: row.type || "camp",
          });
          setMeta(row);
          setSavedId(enrichmentId);
        }
      } else {
        const typeMeta = opts.types.find((t) => t.id === initialType);
        setForm({
          ...EMPTY,
          type: initialType,
          kicker: typeMeta?.label || "",
        });
        setMeta(null);
        setSavedId(null);
        setFormTab("basic");
      }
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [mode, enrichmentId, initialType]);

  const setField = (key, value) => setForm((f) => ({ ...f, [key]: value }));

  const toggleDay = (day) => {
    setForm((f) => {
      const has = f.meetingDays.includes(day);
      return {
        ...f,
        meetingDays: has
          ? f.meetingDays.filter((d) => d !== day)
          : [...f.meetingDays, day].sort((a, b) => a - b),
      };
    });
  };

  const isAfterschool = form.type === "afterschool";
  const isCamp = form.type === "camp";
  // Afterschool and Camp share the streamlined layout (location picker, slug on the right,
  // multi-instructor, Body-only Page tab, no Publishing card).
  const simpleLayout = isAfterschool || isCamp;
  const isSpecial = form.type === "special";
  const isClub = form.type === "club";
  // Special and Club share the trimmed layout (cover upload, no short description, no Publishing card,
  // slug on the right, Body-only Page tab) but keep the single lead instructor.
  const trimmedLayout = simpleLayout || isSpecial || isClub;
  // Afterschool, Camp and Club pick their location from the catalog (the same one as the Locations page).
  const usesLocationPicker = simpleLayout || isClub;
  const locationKindDefault = isCamp ? "camp_venue" : isClub ? "club_venue" : "school_campus";
  const shortLen = (form.shortDescription || "").length;

  const typeLabel =
    options?.types.find((t) => t.id === form.type)?.label || "Type";

  const suggestedSlug = useMemo(() => {
    if (form.pageSlug) return form.pageSlug;
    return String(form.title || "")
      .replace(/['']/g, "")
      .replace(/[^a-zA-Z0-9]+/g, "")
      .slice(0, 48);
  }, [form.pageSlug, form.title]);

  // Slug must be a single URL segment. An unchanged legacy slug on an existing page is allowed.
  const slugError = useMemo(() => {
    const slug = form.pageSlug || "";
    if (!slug) return null;
    if (mode === "edit" && meta?.pageSlug === slug) return null;
    return /^[A-Za-z0-9_-]+$/.test(slug)
      ? null
      : "Use only letters, numbers, hyphens (-) and underscores (_). No spaces, slashes or other symbols.";
  }, [form.pageSlug, mode, meta]);

  const save = async (asPublish) => {
    if (slugError) {
      setMessage(`Page slug: ${slugError}`);
      return;
    }
    if (form.earlyBirdMode === "manual") {
      if (form.earlyBirdCents == null || form.earlyBirdCents === "") {
        setMessage("Enter an early-bird price, or set Early-bird price to None.");
        return;
      }
      if (!form.earlyBirdUntil) {
        setMessage("Choose the date the early-bird price is available through.");
        return;
      }
    }
    setBusyLabel(
      mode === "edit" ? "Saving changes…" : asPublish ? "Publishing…" : "Saving draft…",
    );
    setBusy(true);
    setMessage(null);
    try {
      const payload = {
        ...form,
        id: savedId ?? enrichmentId,
        pageSlug: form.pageSlug || suggestedSlug,
      };
      // Afterschool and camp use the multi-instructor list; other types keep the single lead instructor.
      if (!simpleLayout) delete payload.instructorIds;
      enrichmentLogger.track(
        isEdit ? "save_changes" : asPublish ? "publish_enrichment" : "save_draft",
        { type: form.type, pageSlug: payload.pageSlug, mode },
      );
      const res = asPublish
        ? await publishEnrichment(payload)
        : await saveEnrichmentDraft(payload);
      if (res?.id) {
        setSavedId(res.id);
        setField("pageSlug", res.slug || payload.pageSlug);
        setMeta((m) => ({
          ...(m || {}),
          id: res.id,
          publicHref: res.publicHref || `/enrichment/${res.slug || payload.pageSlug}`,
        }));
      }
      if (asPublish) setField("status", "published");
      setMessage(
        asPublish
          ? `Published — live at ${res.publicHref || `/enrichment/${res.slug}`}`
          : `Saved draft #${res.id}.`,
      );
      onSaved?.(res);
    } catch (err) {
      const apiMsg = err?.response?.data?.error;
      setMessage(apiMsg || "Save failed.");
    } finally {
      setBusy(false);
    }
  };

  const showRegistrationTab = mode === "edit" && form.status === "published";

  useEffect(() => {
    if (formTab === "registration" && !showRegistrationTab) setFormTab("basic");
  }, [formTab, showRegistrationTab]);

  if (loading || !options) {
    return <p className="enr-adm-loading">Loading form…</p>;
  }

  const isEdit = mode === "edit";

  return (
    <div className={`enr-adm-form-page${isEdit ? " is-edit" : ""}`}>
      <BusyOverlay show={busy} label={busyLabel} />
      <div className="enr-adm-crumbs">
        <button type="button" className="enr-adm-crumb-link" onClick={onCancel}>
          {coachMode ? "My Programs" : "All Enrichments"}
        </button>
        <span>/</span>
        {isEdit ? (
          <>
            <span>{form.title || "Enrichment"}</span>
            <span>/</span>
            <span>Edit</span>
          </>
        ) : (
          <span>Create {typeLabel}</span>
        )}
      </div>

      <div className="enr-adm-page-head enr-adm-form-head">
        <div>
          <h1>
            {isEdit ? (
              <>
                <span className="enr-adm-form-title-ico" aria-hidden="true">
                  ♘
                </span>{" "}
                Edit {typeLabel}
              </>
            ) : (
              `Create ${typeLabel}`
            )}
          </h1>
          <p>
            {isEdit
              ? showRegistrationTab
                ? `Update this ${typeLabel.toLowerCase()} offering — Basic Info, Page, and Registration.`
                : `Update this ${typeLabel.toLowerCase()} offering — Basic Info and Page tabs are prefilled from the database.`
              : `New ${typeLabel.toLowerCase()} offering — fill Basic Info, then the public Page tab.`}
          </p>
        </div>
        <div className="enr-adm-form-head-meta">
          <span className={`enr-adm-type-pill enr-adm-type-pill--${form.type}`}>
            {typeLabel}
          </span>
          {isEdit ? (
            <>
              <span className={`enr-adm-status enr-adm-status--${form.status}`}>
                <i />
                {form.status === "published" ? "Published" : "Draft"}
              </span>
              {meta?.publicHref ? (
                <a
                  className="enr-adm-btn-ghost"
                  href={meta.publicHref}
                  target="_blank"
                  rel="noreferrer"
                >
                  👁 View on site
                </a>
              ) : null}
            </>
          ) : null}
        </div>
      </div>

      <div className="enr-adm-form-tabs" role="tablist" aria-label="Create enrichment sections">
        <button
          type="button"
          role="tab"
          aria-selected={formTab === "basic"}
          className={`enr-adm-form-tab${formTab === "basic" ? " is-active" : ""}`}
          onClick={() => setFormTab("basic")}
        >
          Basic Info
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={formTab === "page"}
          className={`enr-adm-form-tab${formTab === "page" ? " is-active" : ""}`}
          onClick={() => setFormTab("page")}
        >
          Page
        </button>
        {showRegistrationTab ? (
          <button
            type="button"
            role="tab"
            aria-selected={formTab === "registration"}
            className={`enr-adm-form-tab${formTab === "registration" ? " is-active" : ""}`}
            onClick={() => setFormTab("registration")}
          >
            Registration
          </button>
        ) : null}
      </div>

      <div className="enr-adm-form-layout">
        {formTab === "basic" ? (
        <div className="enr-adm-form-main">
          <section className="enr-adm-form-card">
            <h2>
              <span>1</span> Basic Information
            </h2>

            <label className="enr-adm-field">
              <span>Title</span>
              <input
                type="text"
                placeholder="e.g. Beginner Chess After-School Program"
                value={form.title}
                onChange={(e) => setField("title", e.target.value)}
              />
            </label>

            {isCamp ? (
              <label className="enr-adm-field">
                <span>Season</span>
                <select
                  value={form.campSeason || ""}
                  onChange={(e) => setField("campSeason", e.target.value)}
                >
                  {CAMP_SEASONS.map((s) => (
                    <option key={s.id || "none"} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}

            {isSpecial ? (
              <label className="enr-adm-field">
                <span>Duration</span>
                <input
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="Hours, e.g. 1.5"
                  value={form.durationHours || ""}
                  onChange={(e) =>
                    setField(
                      "durationHours",
                      e.target.value.replace(/[^0-9.]/g, "").replace(/(\..*)\./g, "$1"),
                    )
                  }
                />
                <em>Length of the event in hours.</em>
              </label>
            ) : null}

            <div className="enr-adm-grade">
              <span className="enr-adm-field-label">Skill levels</span>
              <SkillLevelMultiSelect
                options={options.skillLevels || []}
                value={form.skillLevelIds || []}
                onChange={(ids) => setField("skillLevelIds", ids)}
              />
            </div>

            {!trimmedLayout ? (
              <label className="enr-adm-field">
                <span>Short description</span>
                <textarea
                  rows={2}
                  maxLength={160}
                  placeholder="Shown on listing cards"
                  value={form.shortDescription}
                  onChange={(e) => setField("shortDescription", e.target.value)}
                />
                <em>{shortLen}/160 characters</em>
              </label>
            ) : null}

          </section>

          <section className="enr-adm-form-card">
            <h2>
              <span>2</span> Schedule &amp; Location
            </h2>
            <div className="enr-adm-field-row enr-adm-field-row--quad">
              <label className="enr-adm-field">
                <span>Start date</span>
                <input
                  type="date"
                  value={form.dateStart}
                  onChange={(e) => setField("dateStart", e.target.value)}
                />
              </label>
              <label className="enr-adm-field">
                <span>Start time</span>
                <input
                  type="time"
                  value={form.startTime}
                  onChange={(e) => setField("startTime", e.target.value)}
                />
              </label>
              <label className="enr-adm-field">
                <span>End date</span>
                <input
                  type="date"
                  value={form.dateEnd}
                  onChange={(e) => setField("dateEnd", e.target.value)}
                />
              </label>
              <label className="enr-adm-field">
                <span>End time</span>
                <input
                  type="time"
                  value={form.endTime}
                  onChange={(e) => setField("endTime", e.target.value)}
                />
              </label>
            </div>

            <p className="enr-adm-field-label">Meeting days</p>
            <div className="enr-adm-day-chips">
              {DAYS.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  className={form.meetingDays.includes(d.id) ? "is-active" : ""}
                  onClick={() => toggleDay(d.id)}
                >
                  {d.label}
                </button>
              ))}
            </div>

            {isAfterschool ? (
              <div className="enr-adm-nocal-row">
                <p className="enr-adm-field-label">No class Days</p>
                <NoClassCalendar
                  value={form.noClassDates || []}
                  anchorDate={form.dateStart}
                  onChange={(dates) => setField("noClassDates", dates)}
                />
              </div>
            ) : null}

            <p className="enr-adm-field-label">Format</p>
            <div className="enr-adm-segment">
              {options.formats.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className={form.format === f.id ? "is-active" : ""}
                  onClick={() => setField("format", f.id)}
                >
                  {f.label}
                </button>
              ))}
            </div>

            {usesLocationPicker ? (
              <div className="enr-adm-field">
                <span className="enr-adm-field-label">Location</span>
                <LocationSearch
                  defaultKind={locationKindDefault}
                  locationId={form.locationId}
                  locationLabel={form.locationFull}
                  onChange={({ locationId, locationFull }) =>
                    // The Page tab's "Where" is hidden for these types and (when set) wins over the
                    // location on save, so keep it in step with the picked location.
                    setForm((f) => ({
                      ...f,
                      locationId,
                      locationFull,
                      highlightWhere: locationFull,
                    }))
                  }
                  onAddLocation={onAddLocation}
                />
              </div>
            ) : (
              <label className="enr-adm-field">
                <span>Location</span>
                <input
                  type="text"
                  placeholder="Venue name and address"
                  value={form.locationFull}
                  onChange={(e) => setField("locationFull", e.target.value)}
                />
              </label>
            )}
          </section>

          <section className="enr-adm-form-card">
            <h2>
              <span>3</span> Pricing &amp; Registration
            </h2>
            <div className="enr-adm-field-row">
              <label className="enr-adm-field">
                <span>Price (USD)</span>
                <PriceInput
                  cents={form.priceCents}
                  placeholder="$ 0.00"
                  emptyCents={0}
                  onChange={(cents) => setField("priceCents", cents)}
                />
              </label>
            </div>
            <div className="enr-adm-early-bird">
              <span className="enr-adm-field-label">Early-bird price</span>
              <div className="enr-adm-type-tabs" role="group" aria-label="Early-bird pricing">
                {[
                  { id: "none", label: "None" },
                  { id: "manual", label: "Set price" },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={`enr-adm-type-tab${form.earlyBirdMode === opt.id ? " is-active" : ""}`}
                    onClick={() => setField("earlyBirdMode", opt.id)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              {form.earlyBirdMode === "manual" ? (
                <div className="enr-adm-field-row">
                  <label className="enr-adm-field">
                    <span>Early-bird price</span>
                    <PriceInput
                      cents={form.earlyBirdCents}
                      placeholder="$ —"
                      emptyCents={null}
                      onChange={(cents) => setField("earlyBirdCents", cents)}
                    />
                  </label>
                  <label className="enr-adm-field">
                    <span>Available through</span>
                    <input
                      type="date"
                      required
                      value={form.earlyBirdUntil || ""}
                      onChange={(e) => setField("earlyBirdUntil", e.target.value)}
                    />
                    <em>Required. The early-bird price applies through this date.</em>
                  </label>
                </div>
              ) : null}
            </div>
            <div className="enr-adm-grade">
              <span className="enr-adm-field-label">Grade</span>
              <GradeMultiSelect
                value={form.grades}
                onChange={(grades) => setField("grades", grades)}
              />
            </div>
            <div className="enr-adm-field-row">
              <label className="enr-adm-field">
                <span>Registration opens</span>
                <input
                  type="date"
                  value={form.regOpens}
                  onChange={(e) => setField("regOpens", e.target.value)}
                />
              </label>
              <label className="enr-adm-field">
                <span>Registration closes</span>
                <input
                  type="date"
                  value={form.regCloses}
                  onChange={(e) => setField("regCloses", e.target.value)}
                />
              </label>
            </div>
            {isAfterschool ? (
              <>
                <label className="enr-adm-check">
                  <input
                    type="checkbox"
                    checked={Boolean(form.registerWithSchool)}
                    onChange={(e) => setField("registerWithSchool", e.target.checked)}
                  />
                  <span>Registration Directly With School</span>
                </label>
                <label className="enr-adm-field">
                  <span>Registration Details</span>
                  <textarea
                    rows={3}
                    placeholder="e.g. Register through the school's homeroom portal…"
                    value={form.registrationDetails}
                    disabled={!form.registerWithSchool}
                    onChange={(e) => setField("registrationDetails", e.target.value)}
                  />
                  <em>Fill out this field only if &lsquo;Register Directly With School&rsquo; is checked.</em>
                </label>
              </>
            ) : null}
          </section>
        </div>
        ) : null}

        {formTab === "page" ? (
        <div className="enr-adm-form-main enr-adm-form-main--solo">
          {!trimmedLayout ? (
          <section className="enr-adm-form-card">
            <h2>
              <span>1</span> Public page · Header
            </h2>
            <p className="enr-adm-form-hint">
              Shown on <code>/enrichment/{suggestedSlug || "…"}</code> once published — maps to{" "}
              <code>enr_pages</code>.
            </p>
            <div className="enr-adm-field-row">
              {!isAfterschool ? (
                <label className="enr-adm-field">
                  <span>Page slug</span>
                  <input
                    type="text"
                    placeholder="e.g. Landels26Fall"
                    value={form.pageSlug}
                    readOnly={coachMode}
                    disabled={coachMode}
                    aria-invalid={slugError ? "true" : undefined}
                    onChange={(e) =>
                      setField("pageSlug", e.target.value.replace(/\s+/g, ""))
                    }
                  />
                  {slugError ? (
                    <em className="enr-adm-slug-error" role="alert">
                      {slugError}
                    </em>
                  ) : null}
                </label>
              ) : null}
              <label className="enr-adm-field">
                <span>Kicker</span>
                <input
                  type="text"
                  placeholder="e.g. Afterschool"
                  value={form.kicker}
                  onChange={(e) => setField("kicker", e.target.value)}
                />
              </label>
            </div>
            <label className="enr-adm-field">
              <span>Intro</span>
              <textarea
                rows={2}
                placeholder="Lead line under the title (school name, venue, etc.)"
                value={form.intro}
                onChange={(e) => setField("intro", e.target.value)}
              />
            </label>
            <label className="enr-adm-field">
              <span>Notice banner</span>
              <textarea
                rows={2}
                placeholder="Optional alert shown above the body"
                value={form.notice}
                onChange={(e) => setField("notice", e.target.value)}
              />
            </label>
            <p className="enr-adm-field-label">Highlight strip</p>
            <div className="enr-adm-field-row">
              <label className="enr-adm-field">
                <span>When</span>
                <input
                  type="text"
                  placeholder="Thu, Sep 10 – Thu, Nov 19 · 12:45–1:45 pm"
                  value={form.highlightWhen}
                  onChange={(e) => setField("highlightWhen", e.target.value)}
                />
              </label>
              <label className="enr-adm-field">
                <span>Where</span>
                <input
                  type="text"
                  placeholder="Room / venue"
                  value={form.highlightWhere}
                  onChange={(e) => setField("highlightWhere", e.target.value)}
                />
              </label>
            </div>
            <div className="enr-adm-field-row">
              <label className="enr-adm-field">
                <span>Cost</span>
                <input
                  type="text"
                  placeholder="$259"
                  value={form.highlightCost}
                  onChange={(e) => setField("highlightCost", e.target.value)}
                />
              </label>
              <label className="enr-adm-field">
                <span>Detail</span>
                <input
                  type="text"
                  placeholder="Optional extra line"
                  value={form.highlightDetail}
                  onChange={(e) => setField("highlightDetail", e.target.value)}
                />
              </label>
            </div>
            <div className="enr-adm-field-row">
              <label className="enr-adm-field">
                <span>CTA label</span>
                <input
                  type="text"
                  value={form.ctaLabel}
                  onChange={(e) => setField("ctaLabel", e.target.value)}
                />
              </label>
              <label className="enr-adm-field">
                <span>CTA href</span>
                <input
                  type="text"
                  placeholder="/login"
                  value={form.ctaHref}
                  onChange={(e) => setField("ctaHref", e.target.value)}
                />
              </label>
            </div>
          </section>
          ) : null}

          <section className="enr-adm-form-card">
            <h2>
              <span>{trimmedLayout ? "1" : "2"}</span> Body
            </h2>
            <p className="enr-adm-form-hint">
              Full HTML body for the public detail page → one row in{" "}
              <code>enr_page_paragraphs.body</code>.
            </p>
            <EnrichmentRichTextEditor
              value={form.bodyHtml || ""}
              onChange={(html) => setField("bodyHtml", html)}
              placeholder="Write class details, schedule notes, and inline images…"
            />
          </section>
        </div>
        ) : null}

        {formTab === "registration" && showRegistrationTab ? (
          <AdminRegistrationPanel offeringId={savedId ?? enrichmentId} />
        ) : null}

        {formTab === "basic" ? (
        <aside className="enr-adm-form-side">
          <section className="enr-adm-form-card">
            <h3>Cover image</h3>
            {trimmedLayout ? (
              <CoverImageUpload
                imageUrl={form.coverImageUrl}
                onChange={({ key, url }) =>
                  setForm((f) => ({ ...f, coverImageKey: key, coverImageUrl: url }))
                }
              />
            ) : form.coverName ? (
              <div className={`enr-adm-cover-preview enr-adm-cover-preview--${form.type}`}>
                <p>{form.coverName}</p>
                <button type="button" className="enr-adm-btn-ghost">
                  Replace
                </button>
              </div>
            ) : (
              <div className="enr-adm-cover-drop">
                <strong>Drag &amp; drop or browse</strong>
                <small>JPG or PNG · 1600×900 recommended · max 5 MB</small>
              </div>
            )}
          </section>

          {trimmedLayout ? (
            <section className="enr-adm-form-card">
              <h3>Page slug</h3>
              <label className="enr-adm-field">
                <span className="enr-adm-sr-only">Page slug</span>
                <input
                  type="text"
                  placeholder="e.g. Landels26Fall"
                  value={form.pageSlug}
                  readOnly={coachMode}
                  disabled={coachMode}
                  aria-invalid={slugError ? "true" : undefined}
                  onChange={(e) =>
                    setField("pageSlug", e.target.value.replace(/\s+/g, ""))
                  }
                />
                {slugError ? (
                  <em className="enr-adm-slug-error" role="alert">
                    {slugError}
                  </em>
                ) : (
                  <em>
                    Public URL: /enrichment/{suggestedSlug || "…"} · live after you publish
                  </em>
                )}
              </label>
            </section>
          ) : null}

          {!trimmedLayout && !coachMode ? (
            <section className="enr-adm-form-card">
              <h3>Publishing</h3>
              <label className="enr-adm-field">
                <span>Status</span>
                <select
                  value={form.status}
                  onChange={(e) => setField("status", e.target.value)}
                >
                  {options.statuses.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </label>
              {[
                ["enableWaitlist", "Enable waitlist"],
                ["emailConfirmation", "Email confirmation"],
              ].map(([key, label]) => (
                <label key={key} className="enr-adm-toggle">
                  <span>{label}</span>
                  <input
                    type="checkbox"
                    checked={Boolean(form[key])}
                    onChange={(e) => setField(key, e.target.checked)}
                  />
                </label>
              ))}
            </section>
          ) : null}

          {coachMode ? null : (
          <section className="enr-adm-form-card">
            <h3>Home page</h3>
            <label className="enr-adm-check enr-adm-check--flush">
              <input
                type="checkbox"
                checked={Boolean(form.promoteOnHome)}
                onChange={(e) => setField("promoteOnHome", e.target.checked)}
              />
              <span>Promote on Home Page Special Section</span>
            </label>
          </section>
          )}

          {coachMode ? (
            <section className="enr-adm-form-card">
              <h3>{simpleLayout ? "Instructors" : "Lead instructor"}</h3>
              <p className="enr-adm-coach-names">
                {(meta?.instructorNames || []).join(", ") || "—"}
              </p>
              <small className="enr-adm-coach-note">
                Coach assignments are managed by an administrator.
              </small>
            </section>
          ) : simpleLayout ? (
            <section className="enr-adm-form-card">
              <h3>Instructors</h3>
              <InstructorMultiSelect
                options={options.instructors}
                value={form.instructorIds || []}
                onChange={(ids) => setField("instructorIds", ids)}
              />
            </section>
          ) : (
            <section className="enr-adm-form-card">
              <h3>Lead instructor</h3>
              <label className="enr-adm-field">
                <span className="enr-adm-sr-only">Lead instructor</span>
                <select
                  value={form.instructorId}
                  onChange={(e) => setField("instructorId", e.target.value)}
                >
                  <option value="">Select instructor</option>
                  {options.instructors.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.name}
                    </option>
                  ))}
                </select>
              </label>
            </section>
          )}

          {isEdit && meta ? (
            <section className="enr-adm-form-card">
              <h3>Registration summary</h3>
              <p className="enr-adm-reg-filled">
                <strong>
                  {meta.capacity > 0
                    ? `${meta.enrolled || 0} / ${meta.capacity}`
                    : meta.enrolled || 0}
                </strong>{" "}
                {meta.capacity > 0 ? "seats filled" : "enrolled"}
              </p>
              {meta.capacity > 0 ? (
                <span className="enr-adm-enroll-bar enr-adm-enroll-bar--full">
                  <i
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round((meta.enrolled / Math.max(meta.capacity, 1)) * 100),
                      )}%`,
                    }}
                  />
                </span>
              ) : null}
              <ul className="enr-adm-reg-meta">
                <li>
                  Waitlist: <strong>{meta.waitlist || 0} families</strong>
                </li>
                <li>
                  Revenue:{" "}
                  <strong>
                    ${((meta.revenueCents || 0) / 100).toLocaleString("en-US")}
                  </strong>
                </li>
                <li>Last edited: {meta.lastEdited || "—"}</li>
              </ul>
              <button type="button" className="enr-adm-inline-action">
                View registrations →
              </button>
            </section>
          ) : null}

          {isEdit ? (
            <section className="enr-adm-form-card enr-adm-archive-card">
              <p>Hide this offering from the public site. Registrations and payments are kept.</p>
              <button
                type="button"
                className="enr-adm-btn-danger"
                onClick={() => onArchivedRequest?.(enrichmentId)}
              >
                🗑 Archive enrichment
              </button>
            </section>
          ) : null}
        </aside>
        ) : null}
      </div>

      {message ? <p className="enr-adm-toast">{message}</p> : null}

      <div className="enr-adm-form-footer">
        <p>
          {isEdit
            ? `Unsaved changes: ${meta?.dirtyFields ?? 0} fields edited`
            : "Drafts are private until you publish"}
        </p>
        <div className="enr-adm-form-footer-actions">
          <button
            type="button"
            className="enr-adm-btn-ghost"
            onClick={() => {
              enrichmentLogger.track(isEdit ? "discard_changes" : "cancel_create", {
                type: form.type,
                mode,
              });
              onCancel?.();
            }}
            disabled={busy}
          >
            {isEdit ? "Discard changes" : "Cancel"}
          </button>
          {isEdit ? (
            <button
              type="button"
              className="enr-adm-btn-ghost"
              onClick={() => onArchivedRequest?.(enrichmentId)}
              disabled={busy}
            >
              Archive
            </button>
          ) : (
            <>
              <button
                type="button"
                className="enr-adm-btn-ghost"
                onClick={() => save(false)}
                disabled={busy}
              >
                Save as draft
              </button>
              <button
                type="button"
                className="enr-adm-btn-ghost"
                disabled={busy}
                onClick={() =>
                  enrichmentLogger.track("preview_enrichment", {
                    type: form.type,
                    pageSlug: form.pageSlug || suggestedSlug,
                  })
                }
              >
                👁 Preview
              </button>
            </>
          )}
          <button
            type="button"
            className={
              isEdit && form.status === "draft" ? "enr-adm-btn-ghost" : "enr-adm-btn-primary"
            }
            onClick={() => save(isEdit ? form.status === "published" : true)}
            disabled={busy}
            title={
              isEdit && form.status === "draft"
                ? "Save your edits; this enrichment stays a private draft"
                : undefined
            }
          >
            {isEdit ? "Save changes" : "✓ Publish enrichment"}
          </button>
          {isEdit && form.status === "draft" && !coachMode ? (
            <button
              type="button"
              className="enr-adm-btn-primary"
              onClick={() => save(true)}
              disabled={busy}
              title="Make this enrichment live on the public site"
            >
              ✓ Publish enrichment
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
