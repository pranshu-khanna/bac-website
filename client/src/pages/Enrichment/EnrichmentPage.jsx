import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams, useLocation } from "react-router-dom";
import QRCode from "qrcode";
import api from "../../axios";
import { useAuth } from "../../context/AuthContext";
import PageFrame from "../../components/PageFrame/PageFrame";
import PayPalButtons from "../../components/PayPalButtons/PayPalButtons";
import EnrichmentReturnBar from "./EnrichmentReturnBar";
import { formatProgramPage } from "./formatProgramPage";
import "./Enrichment.scss";

const PAYPAL_CLIENT_ID = import.meta.env.VITE_PAYPAL_CLIENT_ID || "";

function isLocalHref(href) {
  return typeof href === "string" && href.startsWith("/") && !href.startsWith("//");
}

function pagePathFromLocation(pathname, slug) {
  if (pathname.includes("/enrichment/camp/")) return `camp/${slug}`;
  if (pathname.includes("/enrichment/event/")) return `event/${slug}`;
  if (pathname.includes("/enrichment/special/")) return `special/${slug}`;
  return slug;
}

function SmartLink({ href, children, className }) {
  if (!href) return null;
  if (isLocalHref(href)) {
    return (
      <Link to={href} className={className}>
        {children}
      </Link>
    );
  }
  return (
    <a href={href} className={className} target="_blank" rel="noreferrer">
      {children}
    </a>
  );
}

function AccordionItem({ item }) {
  const [open, setOpen] = useState(false);
  return (
    <article className={`enr-faq${open ? " is-open" : ""}`}>
      <button type="button" className="enr-faq-q" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span>{item.q}</span>
        <span className="enr-faq-chevron" aria-hidden />
      </button>
      {open ? <p className="enr-faq-a">{item.a}</p> : null}
    </article>
  );
}

function MapPinIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M12 2a7 7 0 0 0-7 7c0 5.25 7 13 7 13s7-7.75 7-13a7 7 0 0 0-7-7zm0 9.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z"
      />
    </svg>
  );
}

function FactsCard({ facts }) {
  if (!facts?.length) return null;
  return (
    <section className="enr-facts" aria-label="Program details">
      <div className="enr-facts-grid">
        {facts.map((fact, index) => (
          <div
            key={`${fact.label}-${index}`}
            className={`enr-fact${fact.wide ? " enr-fact--wide" : ""}`}
          >
            <span className="enr-fact-label">{fact.label}</span>
            {fact.href ? (
              <a className="enr-fact-value" href={fact.href} target="_blank" rel="noreferrer">
                {fact.label === "Flyer" ? "Download PDF" : fact.value}
              </a>
            ) : fact.links?.length ? (
              <span className="enr-fact-value">
                {fact.links.map((item, i) => (
                  <span key={`${item.name}-${i}`}>
                    {i > 0 ? ", " : null}
                    {item.href ? (
                      <Link className="enr-fact-link" to={item.href}>
                        {item.name}
                      </Link>
                    ) : (
                      item.name
                    )}
                  </span>
                ))}
              </span>
            ) : (
              <span className="enr-fact-value">
                {fact.value}
                {fact.mapHref ? (
                  <a
                    className="enr-fact-map"
                    href={fact.mapHref}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`Open ${fact.value} in Google Maps`}
                    title="Open in Google Maps"
                  >
                    <MapPinIcon />
                  </a>
                ) : null}
              </span>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

function ContentSection({ section }) {
  return (
    <section className="enr-content-section">
      <h2 className="enr-content-heading">{section.title}</h2>
      {section.blocks.map((block) => (
        <p key={block.slice(0, 48)} className="enr-body">
          {block}
        </p>
      ))}
      {section.bullets?.length ? (
        <ul className="enr-content-list">
          {section.bullets.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function ProgramQrCode({ slug, path }) {
  const [src, setSrc] = useState("");

  useEffect(() => {
    const code = String(slug || "").trim();
    if (!code) {
      setSrc("");
      return undefined;
    }
    const pagePath = path && path.startsWith("/") ? path : `/enrichment/${code}`;
    const pageUrl = `${window.location.origin}${pagePath}`;
    let cancelled = false;
    QRCode.toDataURL(pageUrl, {
      errorCorrectionLevel: "M",
      margin: 1,
      width: 168,
      color: { dark: "#111111", light: "#ffffff" },
    })
      .then((url) => {
        if (!cancelled) setSrc(url);
      })
      .catch(() => {
        if (!cancelled) setSrc("");
      });
    return () => {
      cancelled = true;
    };
  }, [slug, path]);

  if (!src) return null;
  return (
    <figure className="enr-program-qr">
      <img src={src} alt={`QR code for ${slug}`} width={168} height={168} />
    </figure>
  );
}

function SchoolMedia({ imageUrl, locationName, title }) {
  const [failed, setFailed] = useState(false);
  const label = locationName || title || "School";

  if (!imageUrl || failed) {
    return (
      <div className="enr-school-media enr-school-media--placeholder" aria-label={label}>
        <span>{label}</span>
      </div>
    );
  }

  return (
    <div className="enr-school-media">
      <img src={imageUrl} alt={label} onError={() => setFailed(true)} />
    </div>
  );
}

function ContactSchoolModal({ schoolName, details, onClose }) {
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [onClose]);

  return (
    <div
      className="enr-modal-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="enr-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="enr-contact-school-title"
      >
        <button type="button" className="enr-modal-close" aria-label="Close" onClick={onClose}>
          &times;
        </button>
        <h2 id="enr-contact-school-title" className="enr-modal-title">
          Register directly with the school
        </h2>
        {schoolName ? <p className="enr-modal-sub">{schoolName}</p> : null}
        <p className="enr-modal-body">
          {details || "Please contact the school directly to register for this program."}
        </p>
        <button type="button" className="enr-modal-done" onClick={onClose} autoFocus>
          Close
        </button>
      </div>
    </div>
  );
}

function RegisterPanel({
  feeText,
  feeCents,
  offeringId,
  isAuthenticated,
  returnPath,
  registerWithSchool,
  registrationDetails,
  schoolName,
  slug,
  path,
}) {
  const [contactOpen, setContactOpen] = useState(false);
  const [children, setChildren] = useState([]);
  const [selectedChildId, setSelectedChildId] = useState(null);
  const [adding, setAdding] = useState(false);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [grade, setGrade] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);
  const [checkout, setCheckout] = useState(null); // { paymentId, amountCents }
  const paymentIdRef = useRef(null);

  const feeLabel = feeText ? `REGISTER - ${feeText}` : "REGISTER";
  const next = encodeURIComponent(returnPath || "/enrichment");
  const numericFeeMissing = feeCents == null;
  const isFree = feeCents === 0;

  const loadChildren = useCallback(async () => {
    const res = await api.get("/family/children");
    const list = res.data.children || [];
    setChildren(list);
    setSelectedChildId((prev) => {
      if (prev && list.some((c) => c.id === prev)) return prev;
      return list[0]?.id ?? null;
    });
  }, []);

  useEffect(() => {
    if (!isAuthenticated || registerWithSchool) return undefined;
    let cancelled = false;
    setError(null);
    loadChildren().catch((err) => {
      if (!cancelled) {
        setError(err?.response?.data?.error || "Could not load children.");
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, registerWithSchool, loadChildren]);

  useEffect(() => {
    paymentIdRef.current = checkout?.paymentId ?? null;
  }, [checkout]);

  const handleAddChild = async (e) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await api.post("/family/children", { firstName, lastName, grade });
      setFirstName("");
      setLastName("");
      setGrade("");
      setAdding(false);
      await loadChildren();
      if (res.data.child?.id) setSelectedChildId(res.data.child.id);
    } catch (err) {
      setError(err?.response?.data?.error || "Could not add child.");
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async () => {
    setError(null);
    setSuccess(null);
    if (!offeringId) {
      setError("This program cannot be registered online.");
      return;
    }
    if (!selectedChildId) {
      setError("Select or add a child first.");
      return;
    }
    if (numericFeeMissing) {
      setError(
        "Online payment is not set up for this program yet (missing numeric fee). Please contact Bay Area Chess.",
      );
      return;
    }
    setBusy(true);
    try {
      const res = await api.post("/checkout/registrations", {
        offeringId,
        childId: selectedChildId,
      });
      if (!res.data.needsPayment) {
        setSuccess("Enrolled — no payment due.");
        paymentIdRef.current = null;
        setCheckout(null);
        return;
      }
      paymentIdRef.current = res.data.paymentId;
      setCheckout({ paymentId: res.data.paymentId, amountCents: res.data.amountCents });
    } catch (err) {
      setError(err?.response?.data?.error || "Could not start registration.");
    } finally {
      setBusy(false);
    }
  };

  const createPaypalOrder = useCallback(async () => {
    const paymentId = paymentIdRef.current;
    if (!paymentId) throw new Error("Missing payment.");
    const res = await api.post("/checkout/paypal/create-order", { paymentId });
    return res.data.orderId;
  }, []);

  const onPaypalApprove = useCallback(
    async (data) => {
      const paymentId = paymentIdRef.current;
      setError(null);
      try {
        await api.post("/checkout/paypal/capture", {
          paymentId,
          orderId: data.orderID,
        });
        setSuccess("Payment received — you are enrolled.");
        setCheckout(null);
      } catch (err) {
        setError(err?.response?.data?.error || "Payment capture failed.");
      }
    },
    [],
  );

  const onPaypalError = useCallback((message) => {
    setError(message || "PayPal error");
  }, []);

  if (registerWithSchool) {
    return (
      <aside className="enr-register-panel" aria-label="Registration">
        <h2 className="enr-register-title">{feeLabel}</h2>
        <button
          type="button"
          className="enr-register-submit"
          onClick={() => setContactOpen(true)}
        >
          Contact School
        </button>
        {contactOpen ? (
          <ContactSchoolModal
            schoolName={schoolName}
            details={registrationDetails}
            onClose={() => setContactOpen(false)}
          />
        ) : null}
        <ProgramQrCode slug={slug} path={path} />
      </aside>
    );
  }

  if (!isAuthenticated) {
    return (
      <aside className="enr-register-panel" aria-label="Registration">
        <h2 className="enr-register-title">{feeLabel}</h2>
        <p className="enr-register-copy">You must be logged in to register your child.</p>
        <p className="enr-register-auth-line">
          Existing User?{" "}
          <Link to={`/login?next=${next}`} className="enr-register-auth-link">
            Login
          </Link>
        </p>
        <p className="enr-register-auth-line">
          New User?{" "}
          <Link to={`/login?mode=signup&next=${next}`} className="enr-register-auth-link">
            Register
          </Link>
        </p>
        <ProgramQrCode slug={slug} path={path} />
      </aside>
    );
  }

  return (
    <aside className="enr-register-panel" aria-label="Registration">
      <h2 className="enr-register-title">{feeLabel}</h2>

      {success ? <p className="enr-register-success">{success}</p> : null}
      {error ? <p className="enr-register-error">{error}</p> : null}

      {!success ? (
        <>
          <div className="enr-register-children">
            <strong>Children</strong>
            {children.length ? (
              <ul className="enr-register-child-list">
                {children.map((child) => (
                  <li key={child.id}>
                    <label className="enr-register-child-option">
                      <input
                        type="radio"
                        name="enr-child"
                        checked={selectedChildId === child.id}
                        onChange={() => {
                          setSelectedChildId(child.id);
                          setCheckout(null);
                        }}
                        disabled={busy || Boolean(checkout)}
                      />
                      <span>
                        {child.firstName} {child.lastName}
                        {child.grade ? ` (grade ${child.grade})` : ""}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="enr-register-copy">No children on your account yet. Add one below.</p>
            )}

            {adding ? (
              <form className="enr-register-add" onSubmit={handleAddChild}>
                <input
                  className="enr-register-input"
                  placeholder="First name"
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  required
                  disabled={busy}
                />
                <input
                  className="enr-register-input"
                  placeholder="Last name"
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  required
                  disabled={busy}
                />
                <input
                  className="enr-register-input"
                  placeholder="Grade (optional)"
                  value={grade}
                  onChange={(e) => setGrade(e.target.value)}
                  disabled={busy}
                />
                <div className="enr-register-add-actions">
                  <button type="submit" className="enr-register-submit" disabled={busy}>
                    Save child
                  </button>
                  <button
                    type="button"
                    className="enr-register-secondary"
                    disabled={busy}
                    onClick={() => setAdding(false)}
                  >
                    Cancel
                  </button>
                </div>
              </form>
            ) : (
              <button
                type="button"
                className="enr-register-secondary"
                disabled={busy || Boolean(checkout)}
                onClick={() => setAdding(true)}
              >
                Add child
              </button>
            )}
          </div>

          {numericFeeMissing ? (
            <p className="enr-register-hint">
              Online payment is not set up for this program yet (missing numeric fee).
            </p>
          ) : null}

          {!checkout ? (
            <button
              type="button"
              className="enr-register-submit"
              disabled={busy || !selectedChildId || numericFeeMissing}
              onClick={handleRegister}
            >
              {busy ? "Working…" : isFree ? "Register Child" : "Continue to payment"}
            </button>
          ) : (
            <div className="enr-register-paypal">
              <p className="enr-register-copy">
                Pay {(checkout.amountCents / 100).toLocaleString("en-US", {
                  style: "currency",
                  currency: "USD",
                })}{" "}
                with PayPal to finish enrollment.
              </p>
              <PayPalButtons
                clientId={PAYPAL_CLIENT_ID}
                createOrder={createPaypalOrder}
                onApprove={onPaypalApprove}
                onError={onPaypalError}
              />
              <button
                type="button"
                className="enr-register-secondary"
                onClick={() => setCheckout(null)}
              >
                Cancel payment
              </button>
            </div>
          )}
        </>
      ) : null}
      <ProgramQrCode slug={slug} path={path} />
    </aside>
  );
}

function ProgramDetails({ view }) {
  // Camps show only the HTML from the admin Body box, not the generated "Camp" label or title.
  const campBodyOnly = view.offeringKind === "camp";
  // Specials also drop the generated "Special" label and title (the facts card is removed in
  // buildFacts); the Body box supplies the heading.
  const hideHeading = campBodyOnly || view.offeringKind === "special";
  return (
    <div className="enr-program-details">
      {!hideHeading && view.kicker ? <p className="landing-section-label">{view.kicker}</p> : null}
      {!hideHeading ? <h1>{view.title}</h1> : null}
      {!campBodyOnly && view.intro ? <p className="enr-intro">{view.intro}</p> : null}

      <FactsCard facts={view.facts} />

      {view.notices?.length ? (
        <div className="enr-notice-stack">
          {view.notices.map((notice) => (
            <p key={notice.slice(0, 64)} className="enr-notice">
              {notice}
            </p>
          ))}
        </div>
      ) : view.notice ? (
        <p className="enr-notice">{view.notice}</p>
      ) : null}

      {view.bodyHtml ? (
        <div
          className="enr-html-body"
          dangerouslySetInnerHTML={{ __html: view.bodyHtml }}
        />
      ) : null}

      {!view.bodyHtml && view.points?.length ? (
        <ul className="enr-points">
          {view.points.map((point) => (
            <li key={point}>{point}</li>
          ))}
        </ul>
      ) : null}

      {!view.bodyHtml && view.overview?.length ? (
        <div className="enr-overview">
          {view.overview.map((p) => (
            <p key={p.slice(0, 48)} className="enr-body">
              {p}
            </p>
          ))}
        </div>
      ) : null}

      {!view.bodyHtml && view.sections?.length ? (
        <div className="enr-content-sections">
          {view.sections.map((section) => (
            <ContentSection key={section.title} section={section} />
          ))}
        </div>
      ) : null}

      {campBodyOnly && view.coaches?.length ? (
        <section className="enr-camp-coaches" aria-label="Coaches">
          <h2>Coaches</h2>
          <ul>
            {view.coaches.map((coach) => (
              <li key={`${coach.href || ""}-${coach.name}`}>
                {coach.href ? (
                  <Link to={coach.href}>{coach.name}</Link>
                ) : (
                  coach.name
                )}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {view.sessions?.length ? (
        <ul className="enr-sessions">
          {view.sessions.map((session) => (
            <li key={`${session.label}-${session.href}`}>
              <span>{session.label}</span>
              <SmartLink href={session.href}>Register</SmartLink>
            </li>
          ))}
        </ul>
      ) : null}

      {view.levels?.length ? (
        <div className="enr-level-grid">
          {view.levels.map((lvl) => (
            <div key={lvl.level} className="enr-level-card">
              <span className="enr-level-num">{lvl.level}</span>
              <strong>{lvl.name}</strong>
              <p>{lvl.detail}</p>
            </div>
          ))}
        </div>
      ) : null}

      {view.table ? (
        <div className="enr-table-wrap">
          <table className="enr-table">
            <thead>
              <tr>
                {view.table.columns.map((col) => (
                  <th key={col}>{col}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {view.table.rows.map((row) => (
                <tr key={row.join("-")}>
                  {row.map((cell, i) => (
                    <td key={`${row[0]}-${i}`}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {view.schools?.length ? (
        <div className="enr-school-grid">
          {view.schools.map((school) => (
            <div key={`${school.name}-${school.city}`} className="enr-school-chip">
              <strong>{school.name}</strong>
              <span>{school.city}</span>
            </div>
          ))}
        </div>
      ) : null}

      {view.people?.length ? (
        <div className="enr-people-grid">
          {view.people.map((person) => (
            <SmartLink key={person.href} href={person.href} className="enr-people-card">
              {person.name}
            </SmartLink>
          ))}
        </div>
      ) : null}

      {view.quotes?.length ? (
        <div className="enr-quote-list">
          {view.quotes.map((quote) => (
            <blockquote key={quote.text.slice(0, 40)} className="enr-quote">
              <p>“{quote.text}”</p>
              {quote.by ? <cite>{quote.by}</cite> : null}
            </blockquote>
          ))}
        </div>
      ) : null}

      {view.faqs?.length ? (
        <div className="enr-faq-list">
          <h2 className="enr-subhead">FAQ</h2>
          {view.faqs.map((item) => (
            <AccordionItem key={item.q} item={item} />
          ))}
        </div>
      ) : null}

    </div>
  );
}

function GuidePageBody({ view }) {
  const rawCtaHref = view.ctaHref || "";
  const ctaHref = rawCtaHref.includes("enrichment.bayareachess.com") ? "/login" : rawCtaHref;
  const ctaLabel = rawCtaHref.includes("enrichment.bayareachess.com")
    ? (view.ctaLabel || "Register")
        .replace(/\s*on enrichment site/i, "")
        .replace(/\s*\(enrichment site\)/i, "")
        .trim() || "Register"
    : view.ctaLabel || "Continue";
  const externalCta = ctaHref && !isLocalHref(ctaHref);

  return (
    <>
      <ProgramDetails view={view} />
      {ctaHref ? (
        <div className="enr-cta-row">
          <SmartLink href={ctaHref} className="enr-cta">
            {ctaLabel}
            {externalCta ? " ↗" : ""}
          </SmartLink>
        </div>
      ) : null}
    </>
  );
}

export default function EnrichmentPage() {
  const { slug } = useParams();
  const { pathname } = useLocation();
  const { isAuthenticated } = useAuth();
  const pagePath = pagePathFromLocation(pathname, slug);
  const [page, setPage] = useState(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    setPage(null);
    setError(false);
    window.scrollTo(0, 0);
    api
      .get(`/enrichment/pages/${pagePath}`)
      .then((res) => setPage(res.data))
      .catch(() => setError(true));
  }, [pagePath]);

  const view = useMemo(() => formatProgramPage(page), [page]);

  if (error) {
    return (
      <PageFrame className="enrichment-subpage">
        <EnrichmentReturnBar />
        <div className="content-main constrain enr-program">
          <h1>Page not found</h1>
          <p className="enr-intro">That enrichment guide isn’t available.</p>
          <Link to="/enrichment" className="enr-cta">
            Back to Enrichment
          </Link>
        </div>
      </PageFrame>
    );
  }

  if (!page || !view) {
    return (
      <PageFrame className="enrichment-subpage">
        <EnrichmentReturnBar />
        <div className="content-main constrain enr-program">
          <p className="muted">Loading…</p>
        </div>
      </PageFrame>
    );
  }

  const isProgramLayout = page.pageKind === "program";
  const feeText = page.feeText || view.highlight?.cost || view.facts?.find((f) => f.label === "Fee")?.value;

  return (
    <PageFrame className="enrichment-subpage">
      <EnrichmentReturnBar />
      <div
        className={`content-main constrain enr-program enr-subpage-body${
          isProgramLayout ? " enr-subpage-body--program" : ""
        }`}
      >
        {isProgramLayout ? (
          <div className="enr-program-layout">
            <div className="enr-program-aside">
              <SchoolMedia
                imageUrl={page.schoolImageUrl}
                locationName={page.locationName}
                title={view.title}
              />
              <RegisterPanel
                feeText={feeText}
                feeCents={page.feeCents ?? null}
                offeringId={page.offeringId ?? null}
                isAuthenticated={isAuthenticated}
                returnPath={pathname}
                registerWithSchool={Boolean(page.registerWithSchool)}
                registrationDetails={page.registrationDetails}
                schoolName={page.locationName}
                slug={page.slug || slug}
                path={pathname}
              />
            </div>
            <ProgramDetails view={view} />
          </div>
        ) : (
          <GuidePageBody view={view} />
        )}
      </div>
    </PageFrame>
  );
}
