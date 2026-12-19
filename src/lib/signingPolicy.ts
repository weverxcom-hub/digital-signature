/**
 * Who may create a signature.
 *
 * Until now an admin could press "Sign" on behalf of any signatory, so the
 * official named on the QR never approved anything. That is not an
 * electronic signature: BAU's rules require the official's own approval.
 * Proxy signing is therefore OFF. The official-approval flow (PIN + OTP)
 * replaces it in the next stage.
 *
 * TTE_IZINKAN_ATAS_NAMA=1 turns proxy signing back on, for local testing
 * only. Never set it on the production project.
 */
export const PROXY_SIGNING_DISABLED_MESSAGE =
  "Tanda tangan atas nama pejabat dimatikan. Pejabat menandatangani sendiri dari akun pejabatnya (PIN + kode Telegram).";

export function proxySigningEnabled(
  env: Record<string, string | undefined> = process.env
): boolean {
  return env.TTE_IZINKAN_ATAS_NAMA === "1";
}
