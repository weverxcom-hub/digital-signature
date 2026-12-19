import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions, isAdmin } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { logAudit } from "@/lib/audit";
import { sha256Hex } from "@/lib/secrets";
import { rateLimitByUser } from "@/lib/rateLimit";
import { recomputeArchiveStatus } from "@/lib/signArchive";
import { sendTelegram, escapeHtml } from "@/lib/telegram";

// Vercel caps request bodies at ~4.5 MB; stay under it.
const MAX_BYTES = 4 * 1024 * 1024;

/**
 * Admin uploads the PDF the officials will read and sign. Replacing it is
 * allowed only while no active signature exists, and clears declines so
 * the officials review the corrected file.
 */
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const session = await getServerSession(authOptions);
  if (!session?.user || !isAdmin(session.user.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const rl = await rateLimitByUser(req, "documentUpload", session.user.id);
  if (rl) return rl;

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: "Unggahan tidak terbaca." }, { status: 400 });
  }
  const file = form.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Pilih berkas PDF." }, { status: 400 });
  }
  if (file.size === 0 || file.size > MAX_BYTES) {
    return NextResponse.json({ error: "Ukuran PDF harus di bawah 4 MB." }, { status: 400 });
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (Buffer.from(bytes.subarray(0, 5)).toString("latin1") !== "%PDF-") {
    return NextResponse.json({ error: "Berkas bukan PDF." }, { status: 400 });
  }
  const sha256 = sha256Hex(bytes);
  const fileName = (file.name || "dokumen.pdf").replace(/[^\w.\- ]+/g, "_").slice(0, 120);

  const archive = await prisma.archive.findUnique({
    where: { id },
    include: {
      signatures: { where: { revokedAt: null }, select: { id: true } },
      requiredSignatories: { include: { signatory: true } },
    },
  });
  if (!archive) return NextResponse.json({ error: "Arsip tidak ditemukan." }, { status: 404 });
  if (archive.signatures.length > 0) {
    return NextResponse.json(
      { error: "PDF terkunci karena sudah ada tanda tangan aktif. Cabut tanda tangan dulu bila PDF harus diganti." },
      { status: 409 }
    );
  }

  await prisma.$transaction(async (tx) => {
    await tx.archiveDocument.upsert({
      where: { archiveId: id },
      create: { archiveId: id, bytes, sha256, fileName, size: bytes.length, uploadedById: session.user.id },
      update: { bytes, sha256, fileName, size: bytes.length, uploadedById: session.user.id, uploadedAt: new Date() },
    });
    await tx.archive.update({ where: { id }, data: { documentSha256: sha256 } });
    await tx.archiveRequiredSignatory.updateMany({
      where: { archiveId: id },
      data: { declinedAt: null, declineReason: null, declinedById: null },
    });
    // Pending sign codes were bound to the old file: void them.
    await tx.otpChallenge.updateMany({
      where: { archiveId: id, usedAt: null },
      data: { usedAt: new Date() },
    });
    await recomputeArchiveStatus(tx, id);
  });

  await logAudit({
    action: "DOCUMENT_UPLOAD",
    entityType: "Archive",
    entityId: id,
    userId: session.user.id,
    metadata: { sha256, size: bytes.length, fileName },
  });

  const note = `📄 Surat menunggu tanda tangan Anda:\n<b>${escapeHtml(archive.number)}</b>\n${escapeHtml(archive.subject)}\nBuka aplikasi TTE untuk membaca dan menandatangani.`;
  await Promise.all(
    archive.requiredSignatories.map((r) => sendTelegram(r.signatory.telegramChatId, note))
  );

  return NextResponse.json({ sha256, size: bytes.length, fileName });
}

/** The PDF, for admins and for the officials required to sign it. */
export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const session = await getServerSession(authOptions);
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  if (!isAdmin(session.user.role)) {
    const allowed = await prisma.archiveRequiredSignatory.findFirst({
      where: {
        archiveId: id,
        signatory: { userId: session.user.id, active: true, deletedAt: null },
      },
      select: { id: true },
    });
    if (!allowed) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const doc = await prisma.archiveDocument.findUnique({ where: { archiveId: id } });
  if (!doc) return NextResponse.json({ error: "PDF belum diunggah." }, { status: 404 });
  return new NextResponse(Buffer.from(doc.bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${doc.fileName.replace(/"/g, "")}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Document-Sha256": doc.sha256,
    },
  });
}
