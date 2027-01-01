const { listUsers, setEnrichmentAdmin } = require("../services/userRoles");
const { isAssignedProgram } = require("../services/coachAccess");
const {
  getEnrichmentHome,
  getEnrichmentPage,
  getEnrichmentCalendar,
  getOfferingTypeCounts,
  getAdminDashboardStats,
  getAdminEnrollmentsByMonth,
  getAdminPaymentsByMonth,
  listAdminOfferings,
  listArchivedOfferings,
  listAdminCoaches,
  listAdminSkillLevels,
  listAdminInstructors,
  getAdminInstructor,
  saveAdminInstructor,
  deactivateAdminInstructor,
  getPublicInstructor,
  getAdminOfferingById,
  buildOfferingPageFallback,
  saveAdminOffering,
  saveCoachOffering,
  archiveAdminOffering,
  deleteArchivedOffering,
  getAdminLocation,
  listAdminLocationsForMap,
  updateAdminLocation,
  createAdminLocation,
  LOCATION_KINDS,
} = require("../services/enrichmentStore");
const { searchEnrichment } = require("../data/enrichmentSearchIndex");
const { saveCoverImage, saveCoachPhoto } = require("../services/assetStorage");
const s3Store = require("../services/s3Store");
const {
  listLogButtonConfig,
  updateLogButtonConfig,
  logButtonAction,
} = require("../services/enrichmentLogging");
const {
  getAssetStoreSettings,
  setAssetStoreBucketRoot,
} = require("../services/enrichmentAdminSettings");
const {
  listOfferingRegistrations,
  searchRegistrationParents,
  listChildrenForParentAccount,
  addManualRegistration,
} = require("../services/adminRegistrations");

async function assertProgramAccess(req, offeringId) {
  const scope = coachScope(req);
  if (scope && !(await isAssignedProgram(offeringId, scope.coachIds))) {
    const err = new Error("You are not assigned to this program.");
    err.status = 403;
    throw err;
  }
}

exports.getEnrichment = async (_req, res) => {
  try {
    res.json(await getEnrichmentHome());
  } catch (err) {
    console.error("getEnrichment failed:", err);
    res.status(500).json({ error: "Could not load enrichment content" });
  }
};

exports.getEnrichmentCalendar = async (_req, res) => {
  try {
    res.json(await getEnrichmentCalendar());
  } catch (err) {
    console.error("getEnrichmentCalendar failed:", err);
    res.status(500).json({ error: "Could not load enrichment calendar" });
  }
};

exports.getEnrichmentPage = async (req, res) => {
  try {
    const pagePath = String(req.params.slug || "");
    const page = (await getEnrichmentPage(pagePath)) || (await buildOfferingPageFallback(pagePath));
    if (!page) {
      return res.status(404).json({ error: "Enrichment page not found" });
    }
    return res.json(page);
  } catch (err) {
    console.error("getEnrichmentPage failed:", err);
    return res.status(500).json({ error: "Could not load enrichment page" });
  }
};

exports.searchEnrichment = async (req, res) => {
  try {
    const q = String(req.query.q || "");
    const results = await searchEnrichment(q);
    res.json({ q, results });
  } catch (err) {
    console.error("searchEnrichment failed:", err);
    res.status(500).json({ error: "Search failed", q: String(req.query.q || ""), results: [] });
  }
};

/** Coaches (req.access.isAdmin === false) are limited to their assigned programs; admins see everything. */
function coachScope(req) {
  return req.access && !req.access.isAdmin ? { coachIds: req.access.coachIds } : null;
}

/** What the signed-in user may do in the enrichment portal (used by the client to pick the right UI). */
exports.getEnrichmentAccess = (req, res) => {
  const isAdmin = Boolean(req.access?.isAdmin);
  res.json({
    role: isAdmin ? "admin" : "coach",
    programCount: isAdmin ? null : req.access.programCount,
  });
};

exports.getEnrichmentTypeCounts = async (req, res) => {
  try {
    res.json(await getOfferingTypeCounts(coachScope(req)));
  } catch (err) {
    console.error("getEnrichmentTypeCounts failed:", err);
    res.status(500).json({ error: "Could not load enrichment type counts" });
  }
};

exports.getAdminDashboard = async (req, res) => {
  try {
    const scope = coachScope(req);
    const year = Number(req.query.year) || new Date().getFullYear();
    const [stats, enrollments, payments] = await Promise.all([
      getAdminDashboardStats(scope),
      getAdminEnrollmentsByMonth(scope, year),
      getAdminPaymentsByMonth(scope, year),
    ]);
    res.json({ stats, enrollments, payments, year });
  } catch (err) {
    console.error("getAdminDashboard failed:", err);
    res.status(500).json({ error: "Could not load enrichment dashboard" });
  }
};

exports.listAdminOfferings = async (req, res) => {
  try {
    const result = await listAdminOfferings({
      type: req.query.type,
      status: req.query.status,
      term: req.query.term,
      sort: req.query.sort,
      q: req.query.q,
      page: req.query.page,
      pageSize: req.query.pageSize,
    }, coachScope(req));
    res.json(result);
  } catch (err) {
    console.error("listAdminOfferings failed:", err);
    res.status(500).json({ error: "Could not load enrichments" });
  }
};

exports.listArchivedOfferings = async (req, res) => {
  try {
    const result = await listArchivedOfferings({
      type: req.query.type,
      year: req.query.year,
      sort: req.query.sort,
      q: req.query.q,
      page: req.query.page,
      pageSize: req.query.pageSize,
    });
    res.json(result);
  } catch (err) {
    console.error("listArchivedOfferings failed:", err);
    res.status(500).json({ error: "Could not load archived enrichments" });
  }
};

exports.listAdminCoaches = async (_req, res) => {
  try {
    res.json({ coaches: await listAdminCoaches() });
  } catch (err) {
    console.error("listAdminCoaches failed:", err);
    res.status(500).json({ error: "Could not load coaches" });
  }
};

exports.listAdminUsers = async (req, res) => {
  try {
    res.json(
      await listUsers({
        admin: req.query.admin === "yes",
        q: req.query.q,
        page: req.query.page,
        pageSize: req.query.pageSize,
      }),
    );
  } catch (err) {
    console.error("listAdminUsers failed:", err);
    res.status(500).json({ error: "Could not load users" });
  }
};

exports.setAdminUserEnrichmentAdmin = async (req, res) => {
  try {
    const user = await setEnrichmentAdmin({
      userId: req.params.id,
      admin: req.body?.admin,
      actingUserId: req.user?.id,
    });
    res.json({ user });
  } catch (err) {
    if (!err.status) console.error("setAdminUserEnrichmentAdmin failed:", err);
    res.status(err.status || 500).json({ error: err.status ? err.message : "Could not update the role" });
  }
};

exports.listAdminSkillLevels = async (_req, res) => {
  try {
    res.json({ levels: await listAdminSkillLevels() });
  } catch (err) {
    console.error("listAdminSkillLevels failed:", err);
    res.status(500).json({ error: "Could not load skill levels" });
  }
};

exports.listAdminInstructors = async (req, res) => {
  try {
    res.json(
      await listAdminInstructors({
        status: req.query.status,
        type: req.query.type,
        sort: req.query.sort,
        q: req.query.q,
      }),
    );
  } catch (err) {
    console.error("listAdminInstructors failed:", err);
    res.status(500).json({ error: "Could not load instructors" });
  }
};

exports.createAdminInstructor = async (req, res) => {
  try {
    return res.status(201).json(await saveAdminInstructor(null, req.body || {}));
  } catch (err) {
    console.error("createAdminInstructor failed:", err);
    return res.status(err.status || 500).json({ error: err.message || "Could not save instructor" });
  }
};

exports.updateAdminInstructor = async (req, res) => {
  try {
    return res.json(await saveAdminInstructor(req.params.id, req.body || {}));
  } catch (err) {
    console.error("updateAdminInstructor failed:", err);
    return res.status(err.status || 500).json({ error: err.message || "Could not save instructor" });
  }
};

exports.deactivateAdminInstructor = async (req, res) => {
  try {
    return res.json(await deactivateAdminInstructor(req.params.id));
  } catch (err) {
    console.error("deactivateAdminInstructor failed:", err);
    return res
      .status(err.status || 500)
      .json({ error: err.message || "Could not deactivate instructor" });
  }
};

exports.uploadCoachPhoto = async (req, res) => {
  try {
    if (!Buffer.isBuffer(req.body)) {
      return res.status(415).json({ error: "Upload a JPG, PNG, WebP or GIF image." });
    }
    return res.status(201).json(await saveCoachPhoto(req.body));
  } catch (err) {
    console.error("uploadCoachPhoto failed:", err);
    return res.status(err.status || 500).json({ error: err.message || "Could not upload photo" });
  }
};

exports.getPublicInstructor = async (req, res) => {
  try {
    const instructor = await getPublicInstructor(req.params.ref);
    if (!instructor) return res.status(404).json({ error: "Instructor not found" });
    return res.json(instructor);
  } catch (err) {
    console.error("getPublicInstructor failed:", err);
    return res.status(500).json({ error: "Could not load instructor" });
  }
};

exports.getAdminInstructor = async (req, res) => {
  try {
    const instructor = await getAdminInstructor(req.params.id);
    if (!instructor) return res.status(404).json({ error: "Instructor not found" });
    return res.json(instructor);
  } catch (err) {
    console.error("getAdminInstructor failed:", err);
    return res.status(500).json({ error: "Could not load instructor" });
  }
};

exports.getAdminOffering = async (req, res) => {
  try {
    const scope = coachScope(req);
    if (scope && !(await isAssignedProgram(req.params.id, scope.coachIds))) {
      return res.status(403).json({ error: "You are not assigned to this program." });
    }
    const offering = await getAdminOfferingById(req.params.id);
    if (!offering) {
      return res.status(404).json({ error: "Offering not found" });
    }
    return res.json(offering);
  } catch (err) {
    console.error("getAdminOffering failed:", err);
    return res.status(500).json({ error: "Could not load offering" });
  }
};

exports.saveEnrichmentDraft = async (req, res) => {
  try {
    const result = await saveAdminOffering(req.body || {}, { publish: false });
    res.json(result);
  } catch (err) {
    console.error("saveEnrichmentDraft failed:", err);
    res.status(err.status || 500).json({ error: err.message || "Could not save draft" });
  }
};

exports.publishEnrichment = async (req, res) => {
  try {
    const result = await saveAdminOffering(req.body || {}, { publish: true });
    res.json(result);
  } catch (err) {
    console.error("publishEnrichment failed:", err);
    res.status(err.status || 500).json({ error: err.message || "Could not publish enrichment" });
  }
};

exports.uploadCoverImage = async (req, res) => {
  try {
    if (!Buffer.isBuffer(req.body)) {
      return res.status(415).json({ error: "Upload a JPG, PNG, WebP or GIF image." });
    }
    const saved = await saveCoverImage(req.body);
    return res.status(201).json(saved);
  } catch (err) {
    console.error("uploadCoverImage failed:", err);
    return res.status(err.status || 500).json({ error: err.message || "Could not upload image" });
  }
};

exports.deleteArchivedOffering = async (req, res) => {
  try {
    const result = await deleteArchivedOffering(req.params.id);
    return res.json(result);
  } catch (err) {
    console.error("deleteArchivedOffering failed:", err);
    return res.status(err.status || 500).json({ error: err.message || "Could not delete enrichment" });
  }
};

exports.archiveAdminOffering = async (req, res) => {
  try {
    const scope = coachScope(req);
    if (scope && !(await isAssignedProgram(req.params.id, scope.coachIds))) {
      return res.status(403).json({ error: "You are not assigned to this program." });
    }
    const result = await archiveAdminOffering(req.params.id);
    return res.json(result);
  } catch (err) {
    console.error("archiveAdminOffering failed:", err);
    return res.status(err.status || 500).json({ error: err.message || "Could not archive enrichment" });
  }
};

exports.updateEnrichment = async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      return res.status(400).json({ error: "Invalid enrichment id" });
    }
    const scope = coachScope(req);
    if (scope) {
      // Coach: only their assigned programs, and only allowed fields (see saveCoachOffering).
      if (!(await isAssignedProgram(id, scope.coachIds))) {
        return res.status(403).json({ error: "You are not assigned to this program." });
      }
      return res.json(await saveCoachOffering(id, req.body || {}));
    }
    const publish = Boolean(req.body?.publish) || req.body?.status === "published";
    const result = await saveAdminOffering({ ...(req.body || {}), id }, { publish });
    return res.json(result);
  } catch (err) {
    console.error("updateEnrichment failed:", err);
    return res
      .status(err.status || 500)
      .json({ error: err.message || "Could not update enrichment" });
  }
};

exports.listAdminLocations = async (req, res) => {
  try {
    const kind = String(req.query.kind || "school_campus").trim();
    return res.json(await listAdminLocationsForMap(kind));
  } catch (err) {
    console.error("listAdminLocations failed:", err);
    return res.status(500).json({ error: "Could not load locations" });
  }
};

exports.getAdminLocation = async (req, res) => {
  try {
    const location = await getAdminLocation(req.params.id);
    if (!location) {
      return res.status(404).json({ error: "Location not found" });
    }
    return res.json({ location, kinds: LOCATION_KINDS });
  } catch (err) {
    console.error("getAdminLocation failed:", err);
    return res.status(500).json({ error: "Could not load location" });
  }
};

exports.updateAdminLocation = async (req, res) => {
  try {
    const location = await updateAdminLocation(req.params.id, req.body || {});
    return res.json({ ok: true, location });
  } catch (err) {
    console.error("updateAdminLocation failed:", err);
    return res
      .status(err.status || 500)
      .json({ error: err.message || "Could not update location" });
  }
};

exports.createAdminLocation = async (req, res) => {
  try {
    const location = await createAdminLocation(req.body || {});
    return res.status(201).json({ ok: true, location, kinds: LOCATION_KINDS });
  } catch (err) {
    console.error("createAdminLocation failed:", err);
    return res
      .status(err.status || 500)
      .json({ error: err.message || "Could not create location" });
  }
};

exports.getLoggingButtons = async (_req, res) => {
  try {
    res.json({ buttons: await listLogButtonConfig() });
  } catch (err) {
    console.error("getLoggingButtons failed:", err);
    res.status(500).json({ error: "Could not load logging config" });
  }
};

exports.putLoggingButtons = async (req, res) => {
  try {
    const rows = Array.isArray(req.body?.buttons) ? req.body.buttons : [];
    const buttons = await updateLogButtonConfig(rows);
    res.json({ ok: true, buttons });
  } catch (err) {
    console.error("putLoggingButtons failed:", err);
    res.status(500).json({ error: "Could not save logging config" });
  }
};

exports.postLoggingEvent = async (req, res) => {
  try {
    const buttonKey = String(req.body?.buttonKey || "").trim();
    if (!buttonKey) {
      return res.status(400).json({ error: "buttonKey is required" });
    }
    const context = req.body?.context && typeof req.body.context === "object" ? req.body.context : {};
    const result = await logButtonAction(buttonKey, context, req.user || null);
    return res.json(result);
  } catch (err) {
    console.error("postLoggingEvent failed:", err);
    return res.status(500).json({ error: "Could not record log event" });
  }
};

exports.getAssetStoreSettings = (_req, res) => {
  try {
    res.json(getAssetStoreSettings());
  } catch (err) {
    console.error("getAssetStoreSettings failed:", err);
    res.status(500).json({ error: "Could not load asset store settings" });
  }
};

exports.putAssetStoreSettings = async (req, res) => {
  try {
    const bucketRoot = req.body?.bucketRoot;
    // Fail now (with a readable message) instead of on the first upload if the bucket is unreachable.
    const s3Target = s3Store.parseS3Root(bucketRoot);
    if (s3Target) await s3Store.assertAccessible(s3Target);
    const result = await setAssetStoreBucketRoot(bucketRoot);
    s3Store
      .refreshSchoolAssets(result.bucketRoot)
      .catch((e) => console.warn("school asset listing refresh failed:", e.message));
    res.json({ ok: true, ...result });
  } catch (err) {
    console.error("putAssetStoreSettings failed:", err);
    res.status(err.status || 500).json({ error: err.message || "Could not save asset store settings" });
  }
};

exports.listAdminOfferingRegistrations = async (req, res) => {
  try {
    await assertProgramAccess(req, req.params.id);
    return res.json(await listOfferingRegistrations(req.params.id));
  } catch (err) {
    console.error("listAdminOfferingRegistrations failed:", err);
    return res.status(err.status || 500).json({ error: err.message || "Could not load registrations" });
  }
};

exports.searchAdminRegistrationParents = async (req, res) => {
  try {
    return res.json(await searchRegistrationParents(req.query.q));
  } catch (err) {
    console.error("searchAdminRegistrationParents failed:", err);
    return res.status(err.status || 500).json({ error: err.message || "Could not search parents" });
  }
};

exports.listAdminRegistrationParentChildren = async (req, res) => {
  try {
    if (!req.query.offeringId) {
      return res.status(400).json({ error: "offeringId is required." });
    }
    await assertProgramAccess(req, req.query.offeringId);
    return res.json(
      await listChildrenForParentAccount(req.params.parentId, req.query.offeringId),
    );
  } catch (err) {
    console.error("listAdminRegistrationParentChildren failed:", err);
    return res.status(err.status || 500).json({ error: err.message || "Could not load children" });
  }
};

exports.createAdminOfferingRegistration = async (req, res) => {
  try {
    await assertProgramAccess(req, req.params.id);
    const result = await addManualRegistration(req.params.id, req.body || {});
    return res.status(201).json(result);
  } catch (err) {
    console.error("createAdminOfferingRegistration failed:", err);
    return res.status(err.status || 500).json({ error: err.message || "Could not add registration" });
  }
};
