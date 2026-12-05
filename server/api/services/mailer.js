const { SESv2Client, SendEmailCommand } = require("@aws-sdk/client-sesv2");
const { fromNodeProviderChain } = require("@aws-sdk/credential-providers");

const EMAIL_RE = /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i;

/** Strip display names / quotes → bare email (SES rejects spaces in To/From local parts). */
function bareEmail(value) {
  let raw = String(value || "").trim();
  if (
    (raw.startsWith('"') && raw.endsWith('"')) ||
    (raw.startsWith("'") && raw.endsWith("'"))
  ) {
    raw = raw.slice(1, -1).trim();
  }
  const wrapped = raw.match(/<([^>]+)>/);
  if (wrapped) raw = wrapped[1].trim();
  else {
    const found = raw.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
    if (found) raw = found[0];
  }
  return EMAIL_RE.test(raw) ? raw : "";
}

function sesFromAddress() {
  return bareEmail(process.env.SES_FROM || process.env.SMTP_FROM);
}

function contactToAddress() {
  return (
    bareEmail(process.env.CONTACT_TO_EMAIL) ||
    sesFromAddress() ||
    "info.studiva@gmail.com"
  );
}

let sesClient;

function getSesClient() {
  if (!sesClient) {
    sesClient = new SESv2Client({
      region: process.env.AWS_REGION || "us-east-2",
      credentials: fromNodeProviderChain(
        process.env.AWS_PROFILE ? { profile: process.env.AWS_PROFILE } : {},
      ),
    });
  }
  return sesClient;
}

/**
 * Send a plain-text email through Amazon SES.
 * @param {{ to: string, subject: string, text: string, replyTo?: string }} opts
 */
async function sendSesEmail({ to, subject, text, replyTo }) {
  const from = sesFromAddress();
  if (!from) {
    throw new Error("Email is not configured. Set SES_FROM to an address verified in Amazon SES.");
  }
  const toAddr = bareEmail(to);
  const reply = replyTo ? bareEmail(replyTo) : "";

  const input = {
    FromEmailAddress: from,
    Destination: { ToAddresses: [toAddr] },
    Content: {
      Simple: {
        Subject: { Data: subject },
        Body: { Text: { Data: text } },
      },
    },
  };
  if (reply) input.ReplyToAddresses = [reply];

  await getSesClient().send(new SendEmailCommand(input));
  return { to: toAddr, from };
}

async function sendContactMessage({ name, email, message }) {
  const to = contactToAddress();
  const safeName = (name || "").trim() || "Anonymous";
  const safeEmail = bareEmail(email);
  const safeMessage = message.trim();
  if (!safeEmail) {
    throw new Error("A valid reply email is required.");
  }

  await sendSesEmail({
    to,
    replyTo: safeEmail,
    subject: `Contact from Bay Area Chess website — ${safeName}`,
    text: `Name: ${safeName}\nEmail: ${safeEmail}\n\n${safeMessage}`,
  });

  return { to };
}

async function sendPasswordResetEmail({ to, resetUrl }) {
  await sendSesEmail({
    to,
    subject: "Reset your Bay Area Chess password",
    text: [
      "We received a request to reset your Bay Area Chess password.",
      "",
      "Open this link to choose a new password:",
      resetUrl,
      "",
      "This link expires in 2 hours. If you did not request a reset, you can ignore this email.",
    ].join("\n"),
  });

  return { to };
}

async function sendVerificationCodeEmail({ to, code }) {
  await sendSesEmail({
    to,
    subject: "Your Bay Area Chess verification code",
    text: [
      "Enter this code to verify your Bay Area Chess account:",
      "",
      code,
      "",
      "The code expires in 3 minutes. If you did not create an account, you can ignore this email.",
    ].join("\n"),
  });

  return { to };
}

module.exports = { sendContactMessage, sendPasswordResetEmail, sendVerificationCodeEmail };
