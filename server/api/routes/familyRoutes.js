const express = require("express");
const { requireUser } = require("../middleware/requireUser");
const controller = require("../controllers/familyController");

const router = express.Router();
router.use(requireUser);

router.get("/profile", controller.getProfile);
router.put("/profile", controller.updateProfile);
router.get("/payments", controller.listPayments);
router.get("/children", controller.listChildren);
router.post("/children", controller.createChild);
router.patch("/children/:id", controller.updateChild);

module.exports = router;
