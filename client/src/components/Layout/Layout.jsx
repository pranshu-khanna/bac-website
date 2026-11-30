import { Outlet, useLocation } from "react-router-dom";
import Header from "../Header/Header";
import Footer from "../Footer/Footer";
import FeedbackTab from "../FeedbackTab/FeedbackTab";
import "../FeedbackTab/FeedbackTab.scss";

export default function Layout() {
  const { pathname } = useLocation();
  const isEnrichmentAdmin = pathname.startsWith("/admin/enrichment");
  const hideFooter = pathname === "/" || pathname === "/enrichment" || isEnrichmentAdmin;

  if (isEnrichmentAdmin) {
    return (
      <div className="site site--admin-enrichment">
        <Outlet />
      </div>
    );
  }

  return (
    <div className="site">
      <Header />
      <Outlet />
      {!hideFooter ? <Footer /> : null}
      <FeedbackTab />
    </div>
  );
}
