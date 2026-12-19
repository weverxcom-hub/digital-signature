import { notFound } from "next/navigation";
import { SAFE_SIGNATORY_SELECT } from "@/lib/signatorySelect";
import { prisma } from "@/lib/prisma";
import { getOrCreateOrganizationProfile } from "@/lib/profile";
import { buildVerifyUrl } from "@/lib/signature";
import { pickPrimarySignature } from "@/lib/archiveSignature";
import { ArchiveDetailClient } from "./ArchiveDetailClient";
import { proxySigningEnabled } from "@/lib/signingPolicy";
import { OfficialWorkflowCard } from "./OfficialWorkflowCard";

export const dynamic = "force-dynamic";

export default async function ArchiveDetailPage(
  props: {
    params: Promise<{ id: string }>;
  }
) {
  const params = await props.params;
  const [archive, signatories, profile] = await Promise.all([
    prisma.archive.findUnique({
      where: { id: params.id },
      include: {
        signatures: { orderBy: { signedAt: "desc" } },
        requiredSignatories: {
          orderBy: { createdAt: "asc" },
          include: {
            signatory: {
              select: { id: true, name: true, position: true, unit: true },
            },
          },
        },
        createdBy: { select: { id: true, name: true, email: true } },
      },
    }),
    prisma.signatory.findMany({
      where: { deletedAt: null, active: true },
      orderBy: { name: "asc" },
      select: SAFE_SIGNATORY_SELECT,
    }),
    getOrCreateOrganizationProfile(),
  ]);
  if (!archive) notFound();

  const primary = pickPrimarySignature(archive.signatures);
  const verifyUrl = primary
    ? buildVerifyUrl(primary.token, profile.verifyBaseUrl)
    : null;

  const [doc, workflow] = await Promise.all([
    prisma.archiveDocument.findUnique({
      where: { archiveId: archive.id },
      select: { sha256: true, fileName: true, size: true, uploadedAt: true },
    }),
    prisma.archiveRequiredSignatory.findMany({
      where: { archiveId: archive.id },
      orderBy: { createdAt: "asc" },
      select: {
        declinedAt: true,
        declineReason: true,
        signatory: {
          select: {
            id: true,
            name: true,
            position: true,
            userId: true,
            telegramLinkedAt: true,
            pinSetAt: true,
            user: { select: { activatedAt: true } },
          },
        },
      },
    }),
  ]);
  const activeSigned = new Set(
    archive.signatures.filter((s) => !s.revokedAt).map((s) => s.signatoryId)
  );

  return (
    <div className="space-y-6">
    <OfficialWorkflowCard
      archiveId={archive.id}
      locked={activeSigned.size > 0}
      document={doc ? { ...doc, uploadedAt: doc.uploadedAt.toISOString() } : null}
      officials={workflow.map((w) => ({
        id: w.signatory.id,
        name: w.signatory.name,
        position: w.signatory.position,
        accountReady: Boolean(w.signatory.user?.activatedAt),
        telegramLinked: Boolean(w.signatory.telegramLinkedAt),
        pinSet: Boolean(w.signatory.pinSetAt),
        signed: activeSigned.has(w.signatory.id),
        declinedAt: w.declinedAt ? w.declinedAt.toISOString() : null,
        declineReason: w.declineReason,
      }))}
    />
    <ArchiveDetailClient
      archive={JSON.parse(JSON.stringify(archive))}
      signatories={signatories}
      verifyUrl={verifyUrl}
      canProxySign={proxySigningEnabled()}
      profile={{
        name: profile.name,
        shortName: profile.shortName,
        logoUrl: profile.logoUrl,
        logoMimeType: profile.logoMimeType,
        logoUpdatedAt: profile.logoUpdatedAt
          ? profile.logoUpdatedAt.toISOString()
          : null,
        primaryColor: profile.primaryColor,
      }}
    />
    </div>
  );
}
