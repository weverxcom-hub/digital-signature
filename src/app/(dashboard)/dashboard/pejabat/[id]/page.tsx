import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getOfficial } from "@/lib/official";
import { buildVerifyUrl } from "@/lib/signature";
import { getOrCreateOrganizationProfile } from "@/lib/profile";
import { Badge } from "@/components/ui/Badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { SignPanel } from "./SignPanel";

export const dynamic = "force-dynamic";

export default async function OfficialArchivePage(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const ctx = await getOfficial();
  if (!ctx) redirect("/login");
  const s = ctx.signatory;
  const req = await prisma.archiveRequiredSignatory.findFirst({
    where: { archiveId: id, signatoryId: s.id },
    include: {
      archive: {
        select: {
          id: true,
          number: true,
          subject: true,
          description: true,
          issuedAt: true,
          status: true,
          document: { select: { sha256: true, fileName: true, size: true, uploadedAt: true } },
          signatures: { where: { signatoryId: s.id, revokedAt: null }, select: { token: true, signedAt: true } },
          requiredSignatories: {
            orderBy: { createdAt: "asc" },
            select: { signatory: { select: { id: true, name: true, position: true } }, declinedAt: true },
          },
        },
      },
    },
  });
  if (!req) notFound();
  const a = req.archive;
  const mine = a.signatures[0] ?? null;
  const profile = await getOrCreateOrganizationProfile();
  const others = await prisma.archiveSignature.findMany({
    where: { archiveId: a.id, revokedAt: null },
    select: { signatoryId: true },
  });
  const signedIds = new Set(others.map((o) => o.signatoryId));

  return (
    <div className="space-y-6">
      <Link href="/dashboard/pejabat" className="text-sm text-teal-700 underline">← Kembali</Link>
      <Card>
        <CardHeader>
          <CardTitle>{a.number}</CardTitle>
          <p className="text-sm text-slate-700">{a.subject}</p>
          <p className="text-xs text-slate-500">
            Tanggal surat {new Date(a.issuedAt).toLocaleDateString("id-ID", { dateStyle: "long" })}
          </p>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          {a.description && <p className="whitespace-pre-wrap text-slate-700">{a.description}</p>}
          <div>
            <p className="font-medium">Penandatangan</p>
            <ul className="mt-1 space-y-1">
              {a.requiredSignatories.map((r) => (
                <li key={r.signatory.id} className="flex flex-wrap items-center gap-2">
                  <span>{r.signatory.name} — {r.signatory.position}</span>
                  {signedIds.has(r.signatory.id) ? (
                    <Badge variant="success">sudah</Badge>
                  ) : r.declinedAt ? (
                    <Badge variant="danger">menolak</Badge>
                  ) : (
                    <Badge variant="warning">belum</Badge>
                  )}
                </li>
              ))}
            </ul>
          </div>

          {a.document ? (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-medium">PDF yang ditandatangani</p>
                <a href={`/api/archives/${a.id}/document`} target="_blank" rel="noreferrer" className="text-teal-700 underline">
                  Buka PDF di tab baru
                </a>
              </div>
              <iframe
                title="PDF surat"
                src={`/api/archives/${a.id}/document#view=FitH`}
                className="hidden h-[70vh] w-full rounded border border-slate-200 md:block"
              />
              <p className="break-all font-mono text-xs text-slate-500">SHA-256 {a.document.sha256}</p>
            </div>
          ) : (
            <p className="rounded border border-slate-200 bg-slate-50 p-3 text-slate-600">PDF belum diunggah admin.</p>
          )}

          {mine ? (
            <div className="rounded border border-emerald-300 bg-emerald-50 p-3 text-emerald-800">
              Anda menandatangani pada {new Date(mine.signedAt).toLocaleString("id-ID")}.{" "}
              <a className="underline" href={buildVerifyUrl(mine.token, profile.verifyBaseUrl)} target="_blank" rel="noreferrer">
                Lihat halaman verifikasi
              </a>
            </div>
          ) : req.declinedAt ? (
            <div className="rounded border border-red-300 bg-red-50 p-3 text-red-800">
              Anda menolak pada {new Date(req.declinedAt).toLocaleString("id-ID")}: “{req.declineReason}”. Menunggu admin mengunggah PDF perbaikan.
            </div>
          ) : a.document && a.status !== "REVOKED" ? (
            <SignPanel
              archiveId={a.id}
              ready={Boolean(s.telegramChatId && s.pinHash)}
            />
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
