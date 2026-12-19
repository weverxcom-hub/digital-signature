import type { Prisma, Signatory } from "@prisma/client";
import { computeSignatureHmac, generateSignatureToken } from "./signature";
import { deriveArchiveStatus } from "./archiveSignature";

export class SignError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

/**
 * Create one signature inside an existing (serializable) transaction and
 * recompute the archive status. Shared by the official PIN+OTP flow and the
 * test-only proxy route so both write identical records.
 */
export async function createSignatureInTx(
  tx: Prisma.TransactionClient,
  params: {
    archiveId: string;
    signatory: Signatory;
    signedById: string;
    method: "PIN_OTP" | null;
    documentSha256: string | null;
  }
) {
  const archive = await tx.archive.findUnique({
    where: { id: params.archiveId },
    include: { signatures: true, requiredSignatories: true },
  });
  if (!archive) throw new SignError("Arsip tidak ditemukan.", 404);
  const s = params.signatory;
  if (archive.signatures.some((x) => x.signatoryId === s.id && !x.revokedAt)) {
    throw new SignError("Pejabat ini sudah menandatangani arsip ini.", 409);
  }

  const token = generateSignatureToken();
  const signedAt = new Date();
  const hmac = computeSignatureHmac(
    {
      archiveId: archive.id,
      number: archive.number,
      subject: archive.subject,
      issuedAt: archive.issuedAt,
      signatoryId: s.id,
      signatoryName: s.name,
      signatoryPosition: s.position,
      signedAt,
    },
    token
  );
  const created = await tx.archiveSignature.create({
    data: {
      archiveId: archive.id,
      signatoryId: s.id,
      signatoryName: s.name,
      signatoryPosition: s.position,
      signatoryUnit: s.unit,
      token,
      hmac,
      signedById: params.signedById,
      signedAt,
      method: params.method,
      documentSha256: params.documentSha256,
    },
  });
  // Signing clears this official's earlier decline, if any.
  await tx.archiveRequiredSignatory.updateMany({
    where: { archiveId: archive.id, signatoryId: s.id },
    data: { declinedAt: null, declineReason: null, declinedById: null },
  });
  await recomputeArchiveStatus(tx, archive.id);
  return created;
}

export async function recomputeArchiveStatus(tx: Prisma.TransactionClient, archiveId: string) {
  const [signatures, required] = await Promise.all([
    tx.archiveSignature.findMany({ where: { archiveId } }),
    tx.archiveRequiredSignatory.findMany({ where: { archiveId } }),
  ]);
  const status = deriveArchiveStatus(
    signatures,
    required.map((r) => r.signatoryId),
    required.filter((r) => r.declinedAt).map((r) => r.signatoryId)
  );
  await tx.archive.update({ where: { id: archiveId }, data: { status } });
  return status;
}
