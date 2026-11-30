import { Link } from "react-router-dom";
import PageFrame from "../../components/PageFrame/PageFrame";
import "./Admin.scss";

export default function AdminTournament() {
  return (
    <PageFrame className="content-main constrain admin-page">
      <div className="admin-shell">
        <Link className="admin-back" to="/admin">
          ← Admin home
        </Link>
        <p className="admin-kicker">Tournament</p>
        <h1>Tournament Portal</h1>
        <p className="admin-intro">
          Self-serve tools for website admins to manage tournament content will be added here.
        </p>
        <p className="admin-panel-note">Coming soon.</p>
      </div>
    </PageFrame>
  );
}
