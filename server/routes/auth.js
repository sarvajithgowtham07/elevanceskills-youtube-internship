import express from "express";
import { rateLimit } from "express-rate-limit";
import {
  login,
  updateprofile,
  updatetheme,
  verifyLoginOTP,
  resendLoginOTP,
  getLoginHistory,
  getTrustedDevices,
  revokeTrustedDevice,
  searchUsers,
  syncVerifiedPhone,
  updateTrustedDeviceDuration,
  uploadChannelImage
} from "../controllers/auth.js";
import verifyToken from "../middleware/authMiddleware.js";
import multer from "multer";

const routes = express.Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    message: "Too many login attempts. Please try again after 15 minutes."
  }
});

const otpVerificationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    message: "Too many OTP verification attempts. Please try again later."
  }
});

const otpResendLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 3,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    message: "Too many OTP resend requests. Please try again later."
  }
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024
  },
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith("image/")) {
      cb(null, true);
    } else {
      cb(new Error("Only image files are allowed"));
    }
  }
});

routes.post("/login", loginLimiter, login);
routes.post("/verify-otp", otpVerificationLimiter, verifyLoginOTP);
routes.post("/resend-otp", otpResendLimiter, resendLoginOTP);

routes.post("/phone/sync", verifyToken, syncVerifiedPhone);

routes.patch("/update/:id", verifyToken, updateprofile);
routes.patch("/theme/:id", verifyToken, updatetheme);
routes.patch("/trusted-device-duration/:id", verifyToken, updateTrustedDeviceDuration);
routes.patch(
  "/upload-channel-image/:id",
  verifyToken,
  upload.single("channelImage"),
  uploadChannelImage
);

routes.get("/login-history/:id", verifyToken, getLoginHistory);
routes.get("/trusted-devices/:id", verifyToken, getTrustedDevices);
routes.delete(
  "/trusted-devices/:userId/:deviceId",
  verifyToken,
  revokeTrustedDevice
);

routes.get("/search-users/:query", verifyToken, searchUsers);

export default routes;
