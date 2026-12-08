const express = require("express");
const { requireUser } = require("../middleware/requireUser");
const controller = require("../controllers/checkoutController");

const router = express.Router();

router.get("/paypal/config", controller.getPaypalConfig);

router.use(requireUser);
router.post("/registrations", controller.createRegistration);
router.post("/paypal/create-order", controller.createPaypalOrder);
router.post("/paypal/capture", controller.capturePaypalOrder);

module.exports = router;
