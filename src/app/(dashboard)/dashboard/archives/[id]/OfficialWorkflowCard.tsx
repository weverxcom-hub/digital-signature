"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/Card";

type Official = {
  id: string;
  name: string;
  position: string;
  accountReady: boolean;
  telegramLinked: boolean;
  pinSet: boolean;
  signed: boolean;
  declinedAt: string | null;
  declineReason: string | null;
};

/** Admin side of stage 2: the PDF officials sign, and where each one stands. */
export function OfficialWorkflowCard({
  archiveId,
  locked,
  document,
  officials,
}: {
  archiveId: string;
  locked: boolean;
  document: { sha256: string; fileName: string; size: number; uploadedAt: string } | null;
  officials: Official[];
}) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);

  async function upload() {
    if (!file) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch(`/api/archives/${archiveId}/document`, { method: "POST", body: fd });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Unggah gagal.");
      toast.success("PDF tersimpan. Pejabat diberi tahu lewat Telegram.");
      setFile(null);
      router.refresh();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Tanda tangan pejabat</CardTitle>
        <CardDescription>
          Pejabat membaca PDF ini lalu menandatangani sendiri dengan PIN + kode Telegram. Admin tidak bisa menandatangani.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <div className="space-y-2">
          <p className="font-medium">PDF surat</p>
          {document ? (
            <div className="space-y-1">
              <a href={`/api/archives/${archiveId}/document`} target="_blank" rel="noreferrer" className="text-teal-700 underline">
                {document.fileName}
              </a>{" "}
              <span className="text-slate-500">
                ({Math.round(document.size / 1024)} KB, {new Date(document.uploadedAt).toLocaleString("id-ID")})
              </span>
              <p className="break-all font-mono text-xs text-slate-500">SHA-256 {document.sha256}</p>
            </div>
          ) : (
            <p className="text-amber-700">Belum ada PDF. Pejabat belum bisa menandatangani.</p>
          )}
          {locked ? (
            <p className="text-xs text-slate-500">PDF terkunci karena sudah ada tanda tangan aktif.</p>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="file"
                accept="application/pdf"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                className="text-sm"
              />
              <Button size="sm" disabled={!file || busy} onClick={upload}>
                {busy ? "Mengunggah…" : document ? "Ganti PDF" : "Unggah PDF"}
              </Button>
              <span className="text-xs text-slate-500">Maks. 4 MB. Mengganti PDF menghapus penolakan sebelumnya.</span>
            </div>
          )}
        </div>

        {officials.length === 0 ? (
          <p className="text-amber-700">Arsip ini belum punya penandatangan wajib.</p>
        ) : (
          <ul className="divide-y divide-slate-100 rounded border border-slate-200">
            {officials.map((o) => (
              <li key={o.id} className="space-y-1 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{o.name}</span>
                  <span className="text-slate-500">{o.position}</span>
                  {o.signed ? (
                    <Badge variant="success">sudah tanda tangan</Badge>
                  ) : o.declinedAt ? (
                    <Badge variant="danger">menolak</Badge>
                  ) : (
                    <Badge variant="warning">menunggu</Badge>
                  )}
                  {!o.signed && !(o.accountReady && o.telegramLinked && o.pinSet) && (
                    <Badge>
                      belum siap: {[!o.accountReady && "akun", !o.telegramLinked && "Telegram", !o.pinSet && "PIN"].filter(Boolean).join(", ")}
                    </Badge>
                  )}
                </div>
                {o.declinedAt && !o.signed && (
                  <p className="text-red-700">Alasan: “{o.declineReason}” ({new Date(o.declinedAt).toLocaleString("id-ID")})</p>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
