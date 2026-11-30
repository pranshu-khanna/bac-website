import { Link } from "react-router-dom";
import PageFrame from "../../components/PageFrame/PageFrame";
import { useAuth } from "../../context/AuthContext";
import { canUseEnrichmentPortal, isEnrichmentAdmin, isTournamentAdmin } from "./adminAccess";
import "./Admin.scss";

export default function AdminHome() {
  const { user } = useAuth();
  const tournamentOk = isTournamentAdmin(user);
  const enrichmentOk = canUseEnrichmentPortal(user);
  const coachOnly = enrichmentOk && !isEnrichmentAdmin(user);

  return (
    <PageFrame className="content-main constrain admin-page">
      <div className="admin-shell">
        <p className="admin-kicker">Admin</p>
        <h1>Website administration</h1>
        <p className="admin-intro">
          Choose which portal you want to manage.
        </p>

        <div className="admin-choices" role="navigation" aria-label="Admin portals">
          {tournamentOk ? (
            <Link className="admin-choice" to="/admin/tournament">
              <span className="admin-choice-title">Tournament</span>
              <p className="admin-choice-body">
                Manage tournament listings, schedules, and related site content.
              </p>
              <span className="admin-choice-meta">Open</span>
            </Link>
          ) : (
            <div className="admin-choice admin-choice--disabled" aria-disabled="true">
              <span className="admin-choice-title">Tournament</span>
              <p className="admin-choice-body">
                Manage tournament listings, schedules, and related site content.
              </p>
              <span className="admin-choice-meta">No access</span>
            </div>
          )}

          {enrichmentOk ? (
            <Link className="admin-choice" to="/admin/enrichment">
              <span className="admin-choice-title">Enrichment Portal</span>
              <p className="admin-choice-body">
                {coachOnly
                  ? "Edit the programs you are assigned to as a coach."
                  : "Manage camps, afterschool programs, clubs, online classes, and calendar content."}
              </p>
              <span className="admin-choice-meta">Open</span>
            </Link>
          ) : (
            <div className="admin-choice admin-choice--disabled" aria-disabled="true">
              <span className="admin-choice-title">Enrichment Portal</span>
              <p className="admin-choice-body">
                Manage camps, afterschool programs, clubs, online classes, and calendar content.
              </p>
              <span className="admin-choice-meta">No access</span>
            </div>
          )}
        </div>
      </div>
    </PageFrame>
  );
}
