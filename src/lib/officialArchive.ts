import { prisma } from "./prisma";

/**
 * An archive as one official may act on it: they must be a required signer,
 * and the archive must be open for signing. Returns a reason when not.
 */
export async function loadArchiveForOfficial(archiveId: string, signatoryId: string) {
  const archive = await prisma.archive.findUnique({
    where: { id: archiveId },
    include: {
      document: { select: { sha256: true } },
      requiredSignatories: true,
      signatures: { where: { revokedAt: null }, select: { signatoryId: true } },
    },
  });
  if (!archive) return { error: "Arsip tidak ditemukan.", status: 404 } as const;
  const req = archive.requiredSignatories.find((r) => r.signatoryId === signatoryId);
  if (!req) return { error: "Anda bukan penandatangan arsip ini.", status: 403 } as const;
  if (archive.signatures.some((s) => s.signatoryId === signatoryId)) {
    return { error: "Anda sudah menandatangani arsip ini.", status: 409 } as const;
  }
  if (archive.status === "REVOKED") return { error: "Arsip ini sudah dicabut.", status: 409 } as const;
  if (!archive.document) return { error: "PDF belum diunggah admin.", status: 409 } as const;
  return { archive, required: req, documentSha256: archive.document.sha256 } as const;
}
