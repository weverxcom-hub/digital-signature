import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import bcrypt from "bcryptjs";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { authOptions, isAdmin } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { logAudit } from "@/lib/audit";
import { randomToken, sha256Hex } from "@/lib/secrets";
import { getOrCreateOrganizationProfile } from "@/lib/profile";

const ACTIVATION_HOURS = 72;

const schema = z.object({
  email: z.string().email().max(200).optional(),
  // Re-issue the link for an account that is already active (password
  // reset). The old password stops working immediately.
  reset: z.boolean().optional(),
});

/**
 * Create (or re-issue) the official's login for this Signatory. Returns a
 * one-time activation URL, shown once to the admin, who passes it to the
 * official. The admin never sets or sees the password.
 */
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const session = await getServerSession(authOptions);
  if (!session?.user || !isAdmin(session.user.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Email tidak valid." }, { status: 400 });
  }
  const signatory = await prisma.signatory.findUnique({
    where: { id },
    include: { user: true },
  });
  if (!signatory || signatory.deletedAt) {
    return NextResponse.json({ error: "Penandatangan tidak ditemukan." }, { status: 404 });
  }

  const token = randomToken();
  const tokenHash = sha256Hex(token);
  const expiresAt = new Date(Date.now() + ACTIVATION_HOURS * 3600_000);
  // Unusable until activation: a bcrypt hash of random bytes nobody knows.
  const lockedPassword = await bcrypt.hash(randomToken(), 12);

  let userId: string;
  try {
    if (signatory.user) {
      if (signatory.user.activatedAt && !parsed.data.reset) {
        return NextResponse.json(
          { error: "Akun pejabat ini sudah aktif. Centang reset untuk membuat tautan baru." },
          { status: 409 }
        );
      }
      const u = await prisma.user.update({
        where: { id: signatory.user.id },
        data: {
          password: lockedPassword,
          activationTokenHash: tokenHash,
          activationExpiresAt: expiresAt,
          activatedAt: null,
        },
      });
      userId = u.id;
    } else {
      const email = parsed.data.email?.toLowerCase();
      if (!email) {
        return NextResponse.json({ error: "Email pejabat wajib diisi." }, { status: 400 });
      }
      const u = await prisma.$transaction(async (tx) => {
        const created = await tx.user.create({
          data: {
            email,
            name: signatory.name,
            password: lockedPassword,
            role: "SIGNER",
            activationTokenHash: tokenHash,
            activationExpiresAt: expiresAt,
          },
        });
        await tx.signatory.update({ where: { id: signatory.id }, data: { userId: created.id } });
        return created;
      });
      userId = u.id;
    }
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      return NextResponse.json({ error: "Email itu sudah dipakai akun lain." }, { status: 409 });
    }
    throw err;
  }

  await logAudit({
    action: "OFFICIAL_ACCOUNT_LINK",
    entityType: "Signatory",
    entityId: signatory.id,
    userId: session.user.id,
    metadata: { officialUserId: userId, reset: Boolean(parsed.data.reset), expiresAt: expiresAt.toISOString() },
  });

  const profile = await getOrCreateOrganizationProfile();
  const origin = (profile.verifyBaseUrl || process.env.NEXTAUTH_URL || new URL(req.url).origin).replace(/\/$/, "");
  return NextResponse.json({
    activationUrl: `${origin}/aktivasi/${token}`,
    expiresAt: expiresAt.toISOString(),
  });
}
