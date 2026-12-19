"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/Button";
import { Input, Label, Textarea } from "@/components/ui/Input";

async function post(url: string, body: unknown) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Gagal.");
  return data;
}

/** PIN → Telegram code → signed; or decline with a reason. */
export function SignPanel({ archiveId, ready }: { archiveId: string; ready: boolean }) {
  const router = useRouter();
  const [mode, setMode] = useState<"choose" | "pin" | "otp" | "decline">("choose");
  const [agree, setAgree] = useState(false);
  const [pin, setPin] = useState("");
  const [otp, setOtp] = useState("");
  const [challengeId, setChallengeId] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!ready) {
    return (
      <p className="rounded border border-amber-300 bg-amber-50 p-3 text-amber-800">
        Tautkan Telegram dan buat PIN dulu di{" "}
        <Link href="/dashboard/pejabat" className="underline">halaman utama</Link>.
      </p>
    );
  }

  return (
    <div className="space-y-3 rounded border border-slate-200 p-4">
      {mode === "choose" && (
        <>
          <label className="flex items-start gap-2">
            <input type="checkbox" className="mt-1" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
            <span>Saya sudah membaca PDF di atas dan menyetujui isinya.</span>
          </label>
          <div className="flex flex-wrap gap-2">
            <Button disabled={!agree} onClick={() => setMode("pin")}>Tanda tangani</Button>
            <Button variant="outline" onClick={() => setMode("decline")}>Tolak</Button>
          </div>
        </>
      )}

      {mode === "pin" && (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              const d = await post(`/api/pejabat/archives/${archiveId}/sign/start`, { pin });
              setChallengeId(d.challengeId);
              setPin("");
              setMode("otp");
              toast.success("Kode dikirim ke Telegram Anda.");
            });
          }}
        >
          <div>
            <Label htmlFor="signPin">PIN</Label>
            <Input id="signPin" inputMode="numeric" type="password" autoComplete="off" maxLength={6} value={pin} onChange={(e) => setPin(e.target.value)} className="w-36" />
          </div>
          <Button type="submit" disabled={busy || pin.length !== 6}>Kirim kode</Button>
          <Button type="button" variant="ghost" onClick={() => setMode("choose")}>Batal</Button>
        </form>
      )}

      {mode === "otp" && (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              await post(`/api/pejabat/archives/${archiveId}/sign/confirm`, { challengeId, otp });
              toast.success("Surat sudah Anda tandatangani.");
              router.refresh();
            });
          }}
        >
          <div>
            <Label htmlFor="signOtp">Kode dari Telegram (5 menit)</Label>
            <Input id="signOtp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={otp} onChange={(e) => setOtp(e.target.value)} className="w-36" />
          </div>
          <Button type="submit" disabled={busy || otp.length !== 6}>Tanda tangani sekarang</Button>
          <Button type="button" variant="ghost" onClick={() => { setMode("pin"); setOtp(""); }}>Minta kode baru</Button>
        </form>
      )}

      {mode === "decline" && (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              await post(`/api/pejabat/archives/${archiveId}/decline`, { reason });
              toast.success("Penolakan terkirim ke admin.");
              router.refresh();
            });
          }}
        >
          <Label htmlFor="reason">Alasan menolak (dibaca admin)</Label>
          <Textarea id="reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
          <div className="flex gap-2">
            <Button type="submit" variant="destructive" disabled={busy || reason.trim().length < 5}>Kirim penolakan</Button>
            <Button type="button" variant="ghost" onClick={() => setMode("choose")}>Batal</Button>
          </div>
        </form>
      )}
    </div>
  );
}
