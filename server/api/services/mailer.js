const nodemailer = require("nodemailer");
const { SESv2Client, SendEmailCommand } = require("@aws-sdk/client-sesv2");
const { fromNodeProviderChain } = require("@aws-sdk/credential-providers");

function getTransport() {
  const host = process.env.SMTP_HOST;
  const port = Number.parseInt(process.env.SMTP_PORT || "587", 10);
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;

  if (!host || !user || !pass) {
    throw new Error(
      "Email is not configured. Set SMTP_HOST, SMTP_USER, and SMTP_PASS in the API environment.",
    );
  }

  return nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass },
  });
}

async function sendContactMessage({ name, email, message }) {
  const to = process.env.CONTACT_TO_EMAIL || "info.studiva@gmail.com";
  const from = process.env.SMTP_FROM || process.env.SMTP_USER;
  const transport = getTransport();

  const safeName = (name || "").trim() || "Anonymous";
  const safeEmail = email.trim();
  const safeMessage = message.trim();

  await transport.sendMail({
    from,
    to,
    replyTo: safeEmail,
    subject: `Contact from Bay Area Chess website — ${safeName}`,
    text: `Name: ${safeName}\nEmail: ${safeEmail}\n\n${safeMessage}`,
  });

  return { to };
}

async function sendPasswordResetEmail({ to, resetUrl }) {
  const from = process.env.SMTP_FROM || process.env.SMTP_USER;
  const transport = getTransport();

  await transport.sendMail({
    from,
    to,
    subject: "Reset your Bay Area Chess password",
    text: [
      "We received a request to reset your Bay Area Chess password.",
      "",
      `Open this link to choose a new password:`,
      resetUrl,
      "",
      "This link expires in 2 hours. If you did not request a reset, you can ignore this email.",
    ].join("\n"),
  });

  return { to };
}

function sesFromAddress() {
  const raw = String(process.env.SES_FROM || process.env.SMTP_FROM || "").trim();
  const wrapped = raw.match(/<([^>]+)>/);
  return (wrapped ? wrapped[1] : raw).trim();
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

async function sendVerificationCodeEmail({ to, code }) {
  const from = sesFromAddress();
  if (!from) {
    throw new Error("Email is not configured. Set SES_FROM to an address verified in Amazon SES.");
  }

  await getSesClient().send(
    new SendEmailCommand({
      FromEmailAddress: from,
      Destination: { ToAddresses: [to] },
      Content: {
        Simple: {
          Subject: { Data: "Your Bay Area Chess verification code" },
          Body: {
            Text: {
              Data: [
                "Enter this code to verify your Bay Area Chess account:",
                "",
                code,
                "",
                "The code expires in 3 minutes. If you did not create an account, you can ignore this email.",
              ].join("\n"),
            },
          },
        },
      },
    }),
  );

  return { to };
}

module.exports = { sendContactMessage, sendPasswordResetEmail, sendVerificationCodeEmail };
