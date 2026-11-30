import { Navigate, useLocation } from "react-router-dom";
import PageFrame from "../../components/PageFrame/PageFrame";
import { useAuth } from "../../context/AuthContext";
import {
  canUseEnrichmentPortal,
  isAnyAdmin,
  isTournamentAdmin,
} from "./adminAccess";
import "./Admin.scss";

/**
 * @param {"any" | "enrichment" | "tournament"} portal
 */
export default function AdminGate({ portal = "any", children }) {
  const { user, isAuthenticated, ready } = useAuth();
  const location = useLocation();

  if (!ready) {
    if (portal === "enrichment") {
      return (
        <div className="enr-adm enr-adm--gate">
          <p className="enr-adm-loading" style={{ padding: "2rem" }}>
            Checking access…
          </p>
        </div>
      );
    }
    return (
      <PageFrame className="content-main constrain admin-page">
        <div className="admin-shell">
          <p className="admin-intro">Checking access…</p>
        </div>
      </PageFrame>
    );
  }

  if (!isAuthenticated) {
    const next = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/login?next=${next}`} replace />;
  }

  const allowed =
    portal === "enrichment"
      ? canUseEnrichmentPortal(user)
      : portal === "tournament"
        ? isTournamentAdmin(user)
        : isAnyAdmin(user);

  if (!allowed) {
    return (
      <PageFrame className="content-main constrain admin-page">
        <div className="admin-shell">
          <p className="admin-kicker">Admin</p>
          <h1>Access denied</h1>
          <p className="admin-intro">
            Your account is signed in, but it does not have permission for this admin area.
            Ask a site administrator.
          </p>
        </div>
      </PageFrame>
    );
  }

  return children;
}
