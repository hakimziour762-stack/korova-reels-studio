#!/usr/bin/env node
import tls from "node:tls";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { readFile } from "node:fs/promises";

function encodeMimeHeader(text) {
  return `=?UTF-8?B?${Buffer.from(String(text || ""), "utf8").toString("base64")}?=`;
}

function normalizeEmailAddress(raw) {
  const s = String(raw || "").trim();
  if (!s || /[\r\n<>]/.test(s) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) {
    throw new Error("Invalid email address format");
  }
  return s;
}

function dotStuff(str) {
  return String(str || "")
    .replace(/\r?\n/g, "\r\n")
    .replace(/^\./gm, "..");
}

function createSmtpSession(socket, timeoutMs = 15000) {
  socket.setTimeout(timeoutMs);
  let buffer = "";
  const waiters = [];

  function flushLine(line) {
    if (waiters.length > 0) {
      const next = waiters[0];
      next.lines.push(line);
      if (/^\d{3} /.test(line)) {
        waiters.shift();
        const code = Number(line.slice(0, 3));
        const text = next.lines.join("\n");
        if (code >= 400) {
          next.reject(new Error(`SMTP ${code}: ${text}`));
        } else {
          next.resolve({ code, text });
        }
      }
    }
  }

  socket.on("data", (chunk) => {
    buffer += chunk.toString("utf8");
    let idx;
    while ((idx = buffer.indexOf("\r\n")) !== -1) {
      const line = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      flushLine(line);
    }
  });

  function failAll(err) {
    while (waiters.length > 0) {
      waiters.shift().reject(err);
    }
  }
  socket.on("error", failAll);
  socket.on("timeout", () => failAll(new Error("SMTP connection timeout")));
  socket.on("close", () => failAll(new Error("SMTP connection closed unexpectedly")));

  function expectReply() {
    return new Promise((resolve, reject) => {
      waiters.push({ lines: [], resolve, reject });
    });
  }

  async function cmd(line) {
    const p = expectReply();
    socket.write(`${line}\r\n`);
    return p;
  }

  return { expectReply, cmd };
}

async function sendViaGmailSmtp({ to, user, pass, subject, html, text }) {
  const fromEmail = normalizeEmailAddress(user || to);
  const toEmail = normalizeEmailAddress(to);
  const cleanPass = String(pass || "").replace(/\s+/g, "").trim();
  if (!cleanPass) throw new Error("Missing ALERT_SMTP_PASS");

  const smtpHost = (process.env.ALERT_SMTP_HOST || "smtp.gmail.com").trim();
  const smtpPort = Number(process.env.ALERT_SMTP_PORT || 465);
  const socket = tls.connect({ host: smtpHost, port: smtpPort, servername: smtpHost });
  await new Promise((resolve, reject) => {
    socket.once("secureConnect", resolve);
    socket.once("error", reject);
  });

  const smtp = createSmtpSession(socket);
  try {
    await smtp.expectReply();
    await smtp.cmd("EHLO korova-monitor.local");
    await smtp.cmd("AUTH LOGIN");
    await smtp.cmd(Buffer.from(fromEmail, "utf8").toString("base64"));
    await smtp.cmd(Buffer.from(cleanPass, "utf8").toString("base64"));
    await smtp.cmd(`MAIL FROM:<${fromEmail}>`);
    await smtp.cmd(`RCPT TO:<${toEmail}>`);
    await smtp.cmd("DATA");

    const boundary = `korova_${Date.now().toString(36)}`;
    const body = [
      `From: ${encodeMimeHeader("Korova Monitor")} <${fromEmail}>`,
      `To: <${toEmail}>`,
      `Subject: ${encodeMimeHeader(subject)}`,
      `Date: ${new Date().toUTCString()}`,
      `MIME-Version: 1.0`,
      `Content-Type: multipart/alternative; boundary="${boundary}"`,
      ``,
      `--${boundary}`,
      `Content-Type: text/plain; charset=UTF-8`,
      `Content-Transfer-Encoding: base64`,
      ``,
      Buffer.from(text || "", "utf8").toString("base64").replace(/.{1,76}/g, "$&\r\n").trimEnd(),
      ``,
      `--${boundary}`,
      `Content-Type: text/html; charset=UTF-8`,
      `Content-Transfer-Encoding: base64`,
      ``,
      Buffer.from(html || "", "utf8").toString("base64").replace(/.{1,76}/g, "$&\r\n").trimEnd(),
      ``,
      `--${boundary}--`,
    ].join("\r\n");

    const p = smtp.expectReply();
    socket.write(`${dotStuff(body)}\r\n.\r\n`);
    await p;
    await smtp.cmd("QUIT").catch(() => {});
  } finally {
    socket.destroy();
  }
}

async function sendViaWebhook({ url, secret, to, subject, html, text }) {
  const endpoint = new URL(String(url || "").trim());
  if (endpoint.protocol !== "https:") throw new Error("ALERT_WEBHOOK_URL must use HTTPS");
  const res = await fetch(endpoint.toString(), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      token: String(secret || "").trim(),
      to,
      subject,
      html,
      text,
    }),
    signal: AbortSignal.timeout(20000),
  });
  const out = await res.text();
  if (!res.ok) {
    throw new Error(`Alert webhook HTTP ${res.status}: ${out.slice(0, 200)}`);
  }
  if (/^\s*</.test(out) && /sign in|accounts\.google|error/i.test(out)) {
    throw new Error("Alert webhook returned HTML error/login page — ensure Apps Script Web App is deployed with 'Anyone' access.");
  }
}

export async function sendAlertEmail({ subject, html, text }) {
  const to = normalizeEmailAddress(process.env.ALERT_EMAIL_TO || "korovasa758@gmail.com");
  const smtpUser = (process.env.ALERT_SMTP_USER || to).trim();
  const smtpPass = (process.env.ALERT_SMTP_PASS || "").trim();
  const webhookUrl = (process.env.ALERT_WEBHOOK_URL || "").trim();
  const webhookToken = (process.env.ALERT_WEBHOOK_TOKEN || "").trim();

  if (smtpPass) {
    await sendViaGmailSmtp({ to, user: smtpUser, pass: smtpPass, subject, html, text });
    return { transport: "gmail-smtp", to };
  }
  if (webhookUrl) {
    await sendViaWebhook({ url: webhookUrl, secret: webhookToken, to, subject, html, text });
    return { transport: "webhook", to };
  }
  throw new Error(
    "No email transport configured: set ALERT_SMTP_PASS (Gmail App Password) or ALERT_WEBHOOK_URL in GitHub Secrets."
  );
}

async function runCli() {
  const emergency = process.argv.includes("--emergency");
  const payloadArg = process.argv.find((a) => a.startsWith("--file="));
  if (payloadArg) {
    const raw = JSON.parse(await readFile(payloadArg.slice(7), "utf8"));
    const res = await sendAlertEmail(raw);
    console.log(`Email sent via ${res.transport} to ${res.to}`);
    return;
  }
  if (emergency) {
    const runUrl =
      process.env.GITHUB_SERVER_URL && process.env.GITHUB_REPOSITORY && process.env.GITHUB_RUN_ID
        ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`
        : "";
    const subject = "🚨 طارئ: فشل نظام مراقبة كوروفا نفسه (system-monitor.yml)";
    const text = [
      "تنبيه من الحارس الذاتي لنظام المراقبة:",
      "تعطّل تشغيل Workflow المراقبة نفسه (system-monitor.yml) قبل أن يكمل الفحص.",
      runUrl ? `رابط التشغيل: ${runUrl}` : "",
      `الوقت (UTC): ${new Date().toISOString()}`,
    ]
      .filter(Boolean)
      .join("\n");
    const html = `
      <div dir="rtl" style="font-family:Arial,sans-serif;max-width:640px;margin:auto;padding:20px;border:2px solid #dc2626;border-radius:10px">
        <h2 style="color:#dc2626;margin-top:0">🚨 خلل في نظام مراقبة كوروفا نفسه</h2>
        <p>فشل تشغيل <code>system-monitor.yml</code> قبل إكمال الفحص، وهذا التنبيه وصلك من خطوة الطوارئ المستقلة.</p>
        ${runUrl ? `<p><a href="${runUrl}" style="background:#dc2626;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none;display:inline-block">افتح سجل الخطأ على GitHub</a></p>` : ""}
        <p style="color:#6b7280;font-size:12px">UTC: ${new Date().toISOString()}</p>
      </div>`;
    const res = await sendAlertEmail({ subject, html, text });
    console.log(`Emergency email sent via ${res.transport} to ${res.to}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  runCli().catch((err) => {
    console.error(err?.message || String(err));
    process.exit(1);
  });
}
