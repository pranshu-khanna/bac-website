const express = require("express");
const {
  getEnrichment,
  getEnrichmentPage,
  getEnrichmentCalendar,
  getEnrichmentTypeCounts,
  getAdminDashboard,
  getEnrichmentAccess,
  listAdminOfferings,
  listArchivedOfferings,
  listAdminCoaches,
  listAdminSkillLevels,
  listAdminUsers,
  setAdminUserEnrichmentAdmin,
  listAdminInstructors,
  getAdminInstructor,
  createAdminInstructor,
  updateAdminInstructor,
  deactivateAdminInstructor,
  uploadCoachPhoto,
  getPublicInstructor,
  getAdminOffering,
  saveEnrichmentDraft,
  publishEnrichment,
  updateEnrichment,
  archiveAdminOffering,
  deleteArchivedOffering,
  uploadCoverImage,
  getLoggingButtons,
  putLoggingButtons,
  postLoggingEvent,
  getAssetStoreSettings,
  putAssetStoreSettings,
  getAdminLocation,
  listAdminLocations,
  updateAdminLocation,
  createAdminLocation,
  searchEnrichment,
  listAdminOfferingRegistrations,
  searchAdminRegistrationParents,
  listAdminRegistrationParentChildren,
  createAdminOfferingRegistration,
} = require("../controllers/enrichmentController");
const { requireEnrichmentAdmin } = require("../middleware/requireEnrichmentAdmin");
const { requireEnrichmentAccess } = require("../middleware/requireEnrichmentAccess");

const router = express.Router();

router.get("/", getEnrichment);
router.get("/calendar", getEnrichmentCalendar);
// Routes below marked "admin or coach" use requireEnrichmentAccess: coaches are limited to their assigned
// programs inside the handlers, or get read-only lookups. Everything else stays admin-only.
router.get("/admin/access", requireEnrichmentAccess, getEnrichmentAccess);
router.get("/admin/type-counts", requireEnrichmentAccess, getEnrichmentTypeCounts); // admin or coach (scoped)
router.get("/admin/dashboard", requireEnrichmentAccess, getAdminDashboard); // admin or coach (scoped)
router.get("/admin/offerings", requireEnrichmentAccess, listAdminOfferings); // admin or coach (scoped)
router.get("/admin/offerings/archived", requireEnrichmentAdmin, listArchivedOfferings);
router.get("/admin/coaches", requireEnrichmentAccess, listAdminCoaches); // admin or coach (read-only names)
router.get("/admin/skill-levels", requireEnrichmentAccess, listAdminSkillLevels); // admin or coach (read-only)
router.get("/admin/users", requireEnrichmentAdmin, listAdminUsers);
router.put("/admin/users/:id/enrichment-admin", requireEnrichmentAdmin, setAdminUserEnrichmentAdmin);
router.get("/admin/instructors", requireEnrichmentAdmin, listAdminInstructors);
router.get("/admin/instructors/:id", requireEnrichmentAdmin, getAdminInstructor);
router.post("/admin/instructors", requireEnrichmentAdmin, createAdminInstructor);
router.put("/admin/instructors/:id", requireEnrichmentAdmin, updateAdminInstructor);
router.post("/admin/instructors/:id/deactivate", requireEnrichmentAdmin, deactivateAdminInstructor);
router.post(
  "/admin/assets/coach-photo",
  requireEnrichmentAdmin,
  express.raw({ type: ["image/jpeg", "image/png", "image/webp", "image/gif"], limit: "5mb" }),
  uploadCoachPhoto,
);
router.get("/coaches/:ref", getPublicInstructor);
router.get("/admin/registrations/parents", requireEnrichmentAccess, searchAdminRegistrationParents);
router.get(
  "/admin/registrations/parents/:parentId/children",
  requireEnrichmentAccess,
  listAdminRegistrationParentChildren,
);
router.get("/admin/offerings/:id", requireEnrichmentAccess, getAdminOffering); // admin or coach (assigned only)
router.get(
  "/admin/offerings/:id/registrations",
  requireEnrichmentAccess,
  listAdminOfferingRegistrations,
);
router.post(
  "/admin/offerings/:id/registrations",
  requireEnrichmentAccess,
  createAdminOfferingRegistration,
);
router.post("/admin/offerings/draft", requireEnrichmentAdmin, saveEnrichmentDraft);
router.post("/admin/offerings/publish", requireEnrichmentAdmin, publishEnrichment);
router.put("/admin/offerings/:id", requireEnrichmentAccess, updateEnrichment); // admin or coach (assigned, content only)
router.post("/admin/offerings/:id/archive", requireEnrichmentAccess, archiveAdminOffering); // admin or coach (assigned only)
router.delete("/admin/offerings/:id", requireEnrichmentAdmin, deleteArchivedOffering);
router.post(
  "/admin/assets/cover",
  requireEnrichmentAccess, // admin or coach
  express.raw({ type: ["image/jpeg", "image/png", "image/webp", "image/gif"], limit: "5mb" }),
  uploadCoverImage,
);
router.get("/admin/locations", requireEnrichmentAccess, listAdminLocations); // admin or coach
router.post("/admin/locations", requireEnrichmentAccess, createAdminLocation); // admin or coach
router.get("/admin/locations/:id", requireEnrichmentAccess, getAdminLocation); // admin or coach
router.put("/admin/locations/:id", requireEnrichmentAccess, updateAdminLocation); // admin or coach
router.get("/admin/logging/buttons", requireEnrichmentAdmin, getLoggingButtons);
router.put("/admin/logging/buttons", requireEnrichmentAdmin, putLoggingButtons);
router.post("/admin/logging/events", requireEnrichmentAccess, postLoggingEvent); // admin or coach (audit trail of actions)
router.get("/admin/settings/asset-store", requireEnrichmentAdmin, getAssetStoreSettings);
router.put("/admin/settings/asset-store", requireEnrichmentAdmin, putAssetStoreSettings);
router.get("/search", searchEnrichment);
router.get("/pages/camp/:slug", (req, res, next) => {
  req.params.slug = `camp/${req.params.slug}`;
  return getEnrichmentPage(req, res, next);
});
router.get("/pages/event/:slug", (req, res, next) => {
  req.params.slug = `event/${req.params.slug}`;
  return getEnrichmentPage(req, res, next);
});
router.get("/pages/special/:slug", (req, res, next) => {
  req.params.slug = `special/${req.params.slug}`;
  return getEnrichmentPage(req, res, next);
});
router.get("/pages/:slug", getEnrichmentPage);

module.exports = router;
