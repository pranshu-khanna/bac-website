import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import api from "../../axios";
import PageFrame from "../../components/PageFrame/PageFrame";
import EnrichmentReturnBar from "./EnrichmentReturnBar";
import "./Enrichment.scss";

function initialsOf(name) {
  return String(name || "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join("")
    .toUpperCase();
}

/** Public instructor profile: /enrichment/coach/:id */
export default function CoachProfile() {
  const { ref } = useParams();
  const [coach, setCoach] = useState(null);
  const [error, setError] = useState(false);
  const [photoFailed, setPhotoFailed] = useState(false);

  useEffect(() => {
    setCoach(null);
    setError(false);
    setPhotoFailed(false);
    window.scrollTo(0, 0);
    api
      .get(`/enrichment/coaches/${encodeURIComponent(ref)}`)
      .then((res) => setCoach(res.data))
      .catch(() => setError(true));
  }, [ref]);

  if (error) {
    return (
      <PageFrame className="enrichment-subpage">
        <EnrichmentReturnBar />
        <div className="content-main constrain enr-program">
          <h1>Profile not found</h1>
          <p className="enr-intro">That instructor profile isn’t available.</p>
          <Link to="/enrichment/coaches" className="enr-cta">
            Meet our coaches
          </Link>
        </div>
      </PageFrame>
    );
  }

  if (!coach) {
    return (
      <PageFrame className="enrichment-subpage">
        <EnrichmentReturnBar />
        <div className="content-main constrain enr-program">
          <p className="muted">Loading…</p>
        </div>
      </PageFrame>
    );
  }

  const paragraphs = String(coach.bio || "")
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  return (
    <PageFrame className="enrichment-subpage">
      <EnrichmentReturnBar />
      <div className="content-main constrain enr-program enr-subpage-body">
        <article className="enr-coach">
          <div className="enr-coach-photo">
            {coach.photoUrl && !photoFailed ? (
              <img src={coach.photoUrl} alt={coach.name} onError={() => setPhotoFailed(true)} />
            ) : (
              <span aria-hidden="true">{initialsOf(coach.name)}</span>
            )}
          </div>

          <div className="enr-coach-main">
            <p className="landing-section-label">Coach</p>
            <h1>{coach.name}</h1>
            {coach.title ? <p className="enr-intro">{coach.title}</p> : null}

            {coach.teaches?.length || coach.specialties?.length ? (
              <div className="enr-coach-tags">
                {[...(coach.teaches || []), ...(coach.specialties || [])].map((tag) => (
                  <span key={tag}>{tag}</span>
                ))}
              </div>
            ) : null}

            {paragraphs.map((p) => (
              <p key={p.slice(0, 48)} className="enr-body">
                {p}
              </p>
            ))}

          </div>
        </article>
      </div>
    </PageFrame>
  );
}
