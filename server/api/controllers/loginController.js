const {
  publicUser,
  createUser,
  authenticateUser,
  createSession,
  destroySession,
  getUserForSession,
  createPasswordReset,
  resetPasswordWithToken,
  upsertGoogleUser,
  issueVerificationCode,
  verifyEmailCode,
  createOAuthState,
  consumeOAuthState,
} = require("../services/authService");
const { sendPasswordResetEmail, sendVerificationCodeEmail } = require("../services/mailer");
const { publicUserWithAccess } = require("../services/coachAccess");

function bearerToken(req) {
  const header = req.headers.authorization || "";
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

function clientUrl() {
  return (process.env.CLIENT_URL || "http://localhost:3000").replace(/\/$/, "");
}

async function deliverVerificationCode(email) {
  const { user, code } = await issueVerificationCode(email);
  try {
    await sendVerificationCodeEmail({ to: user.email, code });
    return { emailSent: true };
  } catch (err) {
    console.error("verification email failed:", err.message);
    if (process.env.NODE_ENV === "production") {
      return { emailSent: false };
    }
    return { emailSent: false, devCode: code };
  }
}

function googleConfigured() {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

function googleRedirectUri(req) {
  if (process.env.GOOGLE_REDIRECT_URI) return process.env.GOOGLE_REDIRECT_URI;
  const host = req.get("x-forwarded-host") || req.get("host");
  const proto = req.get("x-forwarded-proto") || req.protocol || "http";
  return `${proto}://${host}/api/login/google/callback`;
}

function redirectWithError(res, message) {
  const url = new URL(`${clientUrl()}/login`);
  url.searchParams.set("error", message);
  return res.redirect(url.toString());
}

function redirectWithAuth(res, sessionToken) {
  const url = new URL(`${clientUrl()}/login`);
  url.searchParams.set("auth", sessionToken);
  return res.redirect(url.toString());
}

exports.getLogin = (_req, res) => {
  res.json({
    title: "Sign in",
    intro: "Sign in with your Bay Area Chess account.",
    google: {
      signInLabel: "Continue with Google",
      signUpLabel: "Sign up with Google",
      available: googleConfigured(),
      startPath: "/login/google",
    },
  });
};

exports.postLogin = async (req, res) => {
  try {
    const { email, password } = req.body || {};
    if (!email || !password) {
      return res.status(400).json({ error: "Email and password are required." });
    }
    const user = await authenticateUser(email, password);
    const token = await createSession(user.id);
    res.json({
      ok: true,
      message: "Signed in.",
      token,
      user: await publicUserWithAccess(user),
    });
  } catch (err) {
    res.status(err.status || 500).json({
      error: err.message || "Login failed.",
      code: err.code,
    });
  }
};

exports.postSignup = async (req, res) => {
  try {
    const { email, password, name } = req.body || {};
    if (!email || !password) {
      return res.status(400).json({ error: "Email and password are required." });
    }
    const user = await createUser({ email, password, name });
    const delivery = await deliverVerificationCode(user.email);
    res.status(201).json({
      ok: true,
      needsVerification: true,
      email: user.email,
      emailSent: delivery.emailSent,
      devCode: delivery.devCode,
      message: delivery.emailSent
        ? "Account created. Enter the 14-digit code we sent to your email. It expires in 3 minutes."
        : "Account created, but the verification email could not be sent. Use Send new code.",
    });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message || "Could not create account." });
  }
};

exports.postSendVerification = async (req, res) => {
  try {
    const { email } = req.body || {};
    if (!email) {
      return res.status(400).json({ error: "Email is required." });
    }
    const delivery = await deliverVerificationCode(email);
    res.json({
      ok: true,
      emailSent: delivery.emailSent,
      devCode: delivery.devCode,
      message: delivery.emailSent
        ? "A new code is on its way. It expires in 3 minutes."
        : "The email could not be sent. Try Send new code again in a moment.",
    });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message || "Could not send a code." });
  }
};

exports.postVerifyEmail = async (req, res) => {
  try {
    const { email, code } = req.body || {};
    if (!email || !code) {
      return res.status(400).json({ error: "Email and code are required." });
    }
    const user = await verifyEmailCode(email, code);
    const token = await createSession(user.id);
    res.json({
      ok: true,
      message: "Email verified. You are signed in.",
      token,
      user: await publicUserWithAccess(user),
    });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message || "Could not verify that code." });
  }
};

exports.postForgotPassword = async (req, res) => {
  try {
    const { email } = req.body || {};
    if (!email) {
      return res.status(400).json({ error: "Email is required." });
    }

    const reset = await createPasswordReset(email);
    const payload = {
      ok: true,
      message: "If an account exists for that email, password reset instructions were sent.",
    };

    if (reset) {
      const resetUrl = `${clientUrl()}/login?mode=reset&token=${encodeURIComponent(reset.token)}`;
      try {
        await sendPasswordResetEmail({ to: reset.user.email, resetUrl });
      } catch (mailErr) {
        if (process.env.NODE_ENV !== "production") {
          payload.devResetUrl = resetUrl;
          payload.message =
            "Password reset link created. Email is not configured, so the link is shown for local testing.";
        } else {
          throw mailErr;
        }
      }
    }

    res.json(payload);
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message || "Could not start password reset." });
  }
};

exports.postResetPassword = async (req, res) => {
  try {
    const { token, password } = req.body || {};
    if (!token || !password) {
      return res.status(400).json({ error: "Reset token and new password are required." });
    }
    const user = await resetPasswordWithToken(token, password);
    const sessionToken = await createSession(user.id);
    res.json({
      ok: true,
      message: "Password updated. You are now signed in.",
      token: sessionToken,
      user: await publicUserWithAccess(user),
    });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message || "Could not reset password." });
  }
};

exports.postLogout = async (req, res) => {
  try {
    await destroySession(bearerToken(req));
    res.json({ ok: true, message: "Signed out." });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message || "Could not sign out." });
  }
};

exports.getMe = async (req, res) => {
  try {
    const user = await getUserForSession(bearerToken(req));
    if (!user) {
      return res.status(401).json({ error: "Not signed in." });
    }
    res.json({ ok: true, user: await publicUserWithAccess(user) });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message || "Could not load your account." });
  }
};

exports.startGoogle = async (req, res) => {
  if (!googleConfigured()) {
    return redirectWithError(res, "Google sign-in is not configured yet.");
  }

  let state;
  try {
    state = await createOAuthState();
  } catch (err) {
    return redirectWithError(res, err.message || "Google sign-in failed.");
  }
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID,
    redirect_uri: googleRedirectUri(req),
    response_type: "code",
    scope: "openid email profile",
    state,
    prompt: "select_account",
    access_type: "online",
  });

  return res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
};

exports.googleCallback = async (req, res) => {
  try {
    if (!googleConfigured()) {
      return redirectWithError(res, "Google sign-in is not configured yet.");
    }

    const { code, state, error } = req.query || {};
    if (error) {
      return redirectWithError(res, "Google sign-in was cancelled.");
    }
    if (!code || !state || !(await consumeOAuthState(String(state)))) {
      return redirectWithError(res, "Google sign-in failed validation. Please try again.");
    }

    const redirectUri = googleRedirectUri(req);
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code: String(code),
        client_id: process.env.GOOGLE_CLIENT_ID,
        client_secret: process.env.GOOGLE_CLIENT_SECRET,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
      }),
    });

    const tokenJson = await tokenRes.json();
    if (!tokenRes.ok || !tokenJson.access_token) {
      return redirectWithError(res, "Could not complete Google sign-in.");
    }

    const profileRes = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
      headers: { Authorization: `Bearer ${tokenJson.access_token}` },
    });
    const profile = await profileRes.json();
    if (!profileRes.ok || !profile.sub || !profile.email) {
      return redirectWithError(res, "Could not read your Google account profile.");
    }
    if (profile.email_verified === false) {
      return redirectWithError(res, "Your Google account email is not verified.");
    }

    const user = await upsertGoogleUser({
      googleId: profile.sub,
      email: profile.email,
      name: profile.name || profile.given_name || "",
    });
    const sessionToken = await createSession(user.id);
    return redirectWithAuth(res, sessionToken);
  } catch (err) {
    return redirectWithError(res, err.message || "Google sign-in failed.");
  }
};
