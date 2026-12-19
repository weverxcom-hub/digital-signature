import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { logAudit } from "@/lib/audit";
import { sha256Hex } from "@/lib/secrets";
import { rateLimitByIp } from "@/lib/rateLimit";

const schema = z.object({
  token: z.string().min(20).max(200),
  password: z.string().min(10, "Kata sandi minimal 10 karakter.").max(200),
});

/** An official sets their own password from the one-time activation link. */
export async function POST(req: Request) {
  const rl = await rateLimitByIp(req, "activateAccount");
  if (rl) return rl;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    const msg = parsed.error.issues[0]?.message || "Data tidak valid.";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
  const tokenHash = sha256Hex(parsed.data.token);
  const user = await prisma.user.findUnique({ where: { activationTokenHash: tokenHash } });
  if (!user || !user.activationExpiresAt || user.activationExpiresAt < new Date() || !user.active) {
    return NextResponse.json({ error: "Tautan aktivasi tidak berlaku atau sudah kedaluwarsa. Minta tautan baru ke admin." }, { status: 410 });
  }
  const password = await bcrypt.hash(parsed.data.password, 12);
  // Single use: the token hash is cleared in the same update, and the
  // WHERE on the hash makes a concurrent second use update nothing.
  const updated = await prisma.user.updateMany({
    where: { id: user.id, activationTokenHash: tokenHash },
    data: { password, activationTokenHash: null, activationExpiresAt: null, activatedAt: new Date() },
  });
  if (updated.count !== 1) {
    return NextResponse.json({ error: "Tautan aktivasi sudah dipakai." }, { status: 410 });
  }
  await logAudit({ action: "OFFICIAL_ACTIVATE", entityType: "User", entityId: user.id, userId: user.id });
  return NextResponse.json({ ok: true, email: user.email });
}
