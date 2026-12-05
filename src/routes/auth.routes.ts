import { Router } from "express";
import { register, login, verifyLogin, resendLoginCode, logout, me, setPassword, refreshSession } from "../controllers/authController.js";
import { requireAuth } from "../middleware/auth.js";
import { loginRateLimit, sensitiveRateLimit } from "../middleware/rateLimit.js";
import { requireTurnstile } from "../middleware/turnstile.js";

const router = Router();

router.post("/register", sensitiveRateLimit(), requireTurnstile, register);
router.post("/login", loginRateLimit, requireTurnstile, login);
router.post("/login/verify", loginRateLimit, verifyLogin);
router.post("/login/resend", loginRateLimit, resendLoginCode);
router.post("/logout", logout);
router.get("/me", requireAuth, me);
router.post("/refresh", requireAuth, refreshSession); // re-issues the session token — "Stay logged in"
router.post("/set-password", sensitiveRateLimit(), setPassword); // public — token-gated, used by admin-invite and (future) forgot-password links

export default router;
