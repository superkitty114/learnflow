import nodemailer from "nodemailer";
import { env } from "./env";

type Mail = { to: string; subject: string; html: string; text: string };

let transport: nodemailer.Transporter | null = null;

function getTransport() {
  if (!env.smtp.host) return null;
  if (!transport) {
    transport = nodemailer.createTransport({
      host: env.smtp.host,
      port: env.smtp.port,
      secure: env.smtp.secure,
      auth: env.smtp.user ? { user: env.smtp.user, pass: env.smtp.password } : undefined,
    });
  }
  return transport;
}

/**
 * Sends mail when SMTP is configured. Without SMTP the message is written to
 * the server log instead so email confirmation is still testable in local
 * development - the link is right there in the terminal.
 */
export async function sendMail(mail: Mail) {
  const t = getTransport();
  if (!t) {
    console.log(
      [
        "",
        "─".repeat(72),
        "  EMAIL (SMTP not configured - logging instead of sending)",
        `  To:      ${mail.to}`,
        `  Subject: ${mail.subject}`,
        "",
        mail.text.replace(/^/gm, "  "),
        "─".repeat(72),
        "",
      ].join("\n"),
    );
    return { delivered: false as const };
  }
  await t.sendMail({ from: env.smtp.from, ...mail });
  return { delivered: true as const };
}

function layout(heading: string, body: string, cta?: { label: string; url: string }) {
  return `<!doctype html><html><body style="margin:0;background:#0b0a12;font-family:ui-sans-serif,system-ui,-apple-system,Segoe UI,Roboto,sans-serif">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:40px 16px">
    <tr><td align="center">
      <table role="presentation" width="100%" style="max-width:520px;background:#141322;border:1px solid #2a2740;border-radius:16px;padding:32px">
        <tr><td>
          <div style="font-size:13px;letter-spacing:.14em;text-transform:uppercase;color:#a78bfa;font-weight:700">LearnFlow</div>
          <h1 style="margin:14px 0 12px;font-size:22px;line-height:1.3;color:#f4f2ff">${heading}</h1>
          <div style="font-size:15px;line-height:1.65;color:#b9b4d0">${body}</div>
          ${
            cta
              ? `<div style="margin:28px 0 8px"><a href="${cta.url}" style="display:inline-block;background:#7c5cff;color:#fff;text-decoration:none;font-weight:600;font-size:15px;padding:13px 24px;border-radius:10px">${cta.label}</a></div>
                 <div style="font-size:12px;color:#6f6a8a;word-break:break-all;margin-top:14px">Or paste this into your browser:<br>${cta.url}</div>`
              : ""
          }
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;
}

export async function sendVerificationEmail(to: string, name: string | null, url: string) {
  return sendMail({
    to,
    subject: "Confirm your LearnFlow email",
    html: layout(
      `Confirm your email${name ? `, ${name}` : ""}`,
      "You're one click away from your study workspace. This link expires in 24 hours.",
      { label: "Confirm email address", url },
    ),
    text: `Confirm your LearnFlow email address (link expires in 24 hours):\n\n${url}\n`,
  });
}

export async function sendPasswordResetEmail(to: string, url: string) {
  return sendMail({
    to,
    subject: "Reset your LearnFlow password",
    html: layout(
      "Reset your password",
      "Use the button below to choose a new password. The link expires in 1 hour. If you didn't ask for this, you can ignore this email.",
      { label: "Choose a new password", url },
    ),
    text: `Reset your LearnFlow password (link expires in 1 hour):\n\n${url}\n`,
  });
}
