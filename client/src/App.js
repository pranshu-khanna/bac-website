import { Route, Routes } from "react-router-dom";
import Layout from "./components/Layout/Layout";
import HomeSectionRedirect from "./components/HomeSectionRedirect";
import Home from "./pages/Home/Home";
import Events from "./pages/Events/Events";
import Login from "./pages/Login/Login";
import EnrichmentHome from "./pages/Enrichment/EnrichmentHome";
import EnrichmentLaunch from "./pages/Enrichment/EnrichmentLaunch";
import EnrichmentPage from "./pages/Enrichment/EnrichmentPage";
import CoachProfile from "./pages/Enrichment/CoachProfile";
import AccountDashboard from "./pages/Account/AccountDashboard";
import AccountMyAccount from "./pages/Account/AccountMyAccount";
import AdminHome from "./pages/Admin/AdminHome";
import AdminEnrichment from "./pages/Admin/AdminEnrichment";
import AdminTournament from "./pages/Admin/AdminTournament";
import AdminGate from "./pages/Admin/AdminGate";
import NotFound from "./pages/NotFound/NotFound";

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Layout />}>
        <Route index element={<Home />} />

        {/* Legacy page routes → home sections */}
        <Route path="tournaments" element={<HomeSectionRedirect section="tournaments" />} />
        <Route path="leaderboard" element={<HomeSectionRedirect section="leaderboard" />} />
        <Route path="enrichment" element={<EnrichmentHome />} />
        <Route path="enrichment/launch/:slug" element={<EnrichmentLaunch />} />
        <Route path="enrichment/coach/:ref" element={<CoachProfile />} />
        <Route path="enrichment/camp/:slug" element={<EnrichmentPage />} />
        <Route path="enrichment/event/:slug" element={<EnrichmentPage />} />
        <Route path="enrichment/special/:slug" element={<EnrichmentPage />} />
        <Route path="enrichment/:slug" element={<EnrichmentPage />} />
        <Route path="results" element={<HomeSectionRedirect section="faq" />} />
        <Route path="faq" element={<HomeSectionRedirect section="faq" />} />
        <Route path="about" element={<HomeSectionRedirect section="about" />} />
        <Route path="contact" element={<HomeSectionRedirect section="contact" />} />

        {/* Standalone pages (not in primary nav) */}
        <Route path="events" element={<Events />} />
        <Route path="login" element={<Login />} />
        <Route path="account" element={<AccountDashboard />} />
        <Route path="account/me" element={<AccountMyAccount />} />
        <Route
          path="admin"
          element={
            <AdminGate portal="any">
              <AdminHome />
            </AdminGate>
          }
        />
        <Route
          path="admin/enrichment"
          element={
            <AdminGate portal="enrichment">
              <AdminEnrichment />
            </AdminGate>
          }
        />
        <Route
          path="admin/tournament"
          element={
            <AdminGate portal="tournament">
              <AdminTournament />
            </AdminGate>
          }
        />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
