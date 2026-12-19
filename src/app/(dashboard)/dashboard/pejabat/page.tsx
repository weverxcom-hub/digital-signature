import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getOfficial } from "@/lib/official";
import { telegramConfigured } from "@/lib/telegram";
import { pinLockMinutesLeft } from "@/lib/pin";
import { Badge } from "@/components/ui/Badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/Card";
import { OfficialSetup } from "./OfficialSetup";

export const dynamic = "force-dynamic";
export const metadata = { title: "Tanda tangan saya" };

export default async function OfficialHome() {
  const ctx = await getOfficial();
  if (!ctx) redirect("/login");
  const s = ctx.signatory;
  const rows = await prisma.archiveRequiredSignatory.findMany({
    where: { signatoryId: s.id },
    orderBy: { createdAt: "desc" },
    take: 100,
    include: {
      archive: {
        select: {
          id: true,
          number: true,
          subject: true,
          issuedAt: true,
          status: true,
          document: { select: { uploadedAt: true } },
          signatures: { where: { signatoryId: s.id, revokedAt: null }, select: { signedAt: true } },
        },
      },
    },
  });
  const items = rows.map((r) => {
    const signed = r.archive.signatures[0]?.signedAt ?? null;
    const state = signed ? "signed" : r.declinedAt ? "declined" : r.archive.status === "REVOKED" ? "revoked" : r.archive.document ? "waiting" : "nodoc";
    return { id: r.archive.id, number: r.archive.number, subject: r.archive.subject, issuedAt: r.archive.issuedAt, state, signed };
  });
  const waiting = items.filter((i) => i.state === "waiting");
  const ready = Boolean(s.telegramChatId && s.pinHash);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold">Tanda tangan saya</h1>
        <p className="text-sm text-slate-600">
          {s.name} · {s.position}
          {s.unit ? ` · ${s.unit}` : ""}
        </p>
      </div>

      <OfficialSetup
        botReady={telegramConfigured()}
        telegramLinked={Boolean(s.telegramChatId)}
        pinSet={Boolean(s.pinHash)}
        pinLockedMinutes={pinLockMinutesLeft(s.pinLockedUntil)}
      />

      <Card>
        <CardHeader>
          <CardTitle>Menunggu tanda tangan ({waiting.length})</CardTitle>
          <CardDescription>
            {ready ? "Buka surat, baca PDF-nya, lalu tanda tangani atau tolak dengan alasan." : "Selesaikan Telegram dan PIN di atas sebelum menandatangani."}
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {items.length === 0 ? (
            <p className="p-6 text-sm text-slate-500">Belum ada surat untuk Anda.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {items.map((i) => (
                <li key={i.id}>
                  <Link href={`/dashboard/pejabat/${i.id}`} className="flex flex-wrap items-center justify-between gap-2 p-4 hover:bg-slate-50">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">{i.number}</p>
                      <p className="truncate text-sm text-slate-600">{i.subject}</p>
                    </div>
                    {i.state === "waiting" && <Badge variant="warning">perlu tanda tangan</Badge>}
                    {i.state === "signed" && <Badge variant="success">sudah ditandatangani</Badge>}
                    {i.state === "declined" && <Badge variant="danger">Anda tolak</Badge>}
                    {i.state === "revoked" && <Badge>dicabut</Badge>}
                    {i.state === "nodoc" && <Badge>PDF belum ada</Badge>}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
