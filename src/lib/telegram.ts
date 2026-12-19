import { stringEqual } from "./secrets";

/**
 * Telegram Bot API helpers. The bot delivers one-time codes and notices to
 * officials; linking happens through a webhook (Vercel cannot long-poll).
 * TELEGRAM_API_BASE lets tests point at a local fake of the Bot API.
 */
export function telegramConfigured(): boolean {
  return Boolean(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_BOT_USERNAME);
}

export function botUsername(): string {
  return (process.env.TELEGRAM_BOT_USERNAME || "").replace(/^@/, "");
}

export function linkUrl(code: string): string {
  return `https://t.me/${botUsername()}?start=${code}`;
}

export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export async function sendTelegram(chatId: string | null | undefined, html: string): Promise<boolean> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token || !chatId) return false;
  const base = (process.env.TELEGRAM_API_BASE || "https://api.telegram.org").replace(/\/$/, "");
  try {
    const res = await fetch(`${base}/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text: html, parse_mode: "HTML", disable_web_page_preview: true }),
      signal: AbortSignal.timeout(8000),
    });
    return res.ok;
  } catch (err) {
    console.error("[telegram] send failed:", (err as Error).message);
    return false;
  }
}

/** True when the webhook request carries our secret token header. */
export function webhookAuthorised(headerValue: string | null): boolean {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!secret || !headerValue) return false;
  return stringEqual(headerValue, secret);
}

/** The link code from "/start CODE" (also "/start@BotName CODE"), else null. */
export function parseStartCode(text: string | undefined | null): string | null {
  if (!text) return null;
  const m = text.trim().match(/^\/start(?:@\w+)?\s+([A-Z2-9]{12})$/);
  return m ? m[1]! : null;
}
