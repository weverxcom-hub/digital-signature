"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { Input, Label } from "@/components/ui/Input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/Card";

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

/** Telegram link and PIN set-up for the logged-in official. */
export function OfficialSetup({
  botReady,
  telegramLinked,
  pinSet,
  pinLockedMinutes,
}: {
  botReady: boolean;
  telegramLinked: boolean;
  pinSet: boolean;
  pinLockedMinutes: number;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [linkUrl, setLinkUrl] = useState<string | null>(null);
  const [relinkPin, setRelinkPin] = useState("");
  const [pinStep, setPinStep] = useState<"idle" | "otp">("idle");
  const [challengeId, setChallengeId] = useState("");
  const [currentPin, setCurrentPin] = useState("");
  const [otp, setOtp] = useState("");
  const [pin, setPin] = useState("");
  const [pin2, setPin2] = useState("");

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

  return (
    <Card>
      <CardHeader>
        <CardTitle>Kunci tanda tangan Anda</CardTitle>
        <CardDescription>
          Tanda tangan hanya bisa dibuat dengan PIN Anda dan kode yang dikirim ke Telegram Anda.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5 text-sm">
        {!botReady && (
          <p className="rounded border border-amber-300 bg-amber-50 p-3 text-amber-800">
            Bot Telegram belum dipasang di server. Hubungi admin.
          </p>
        )}

        <section className="space-y-2">
          <div className="flex items-center gap-2">
            <span className="font-medium">1. Telegram</span>
            <Badge variant={telegramLinked ? "success" : "warning"}>{telegramLinked ? "tertaut" : "belum"}</Badge>
          </div>
          {telegramLinked && pinSet && (
            <div className="flex flex-wrap items-end gap-2">
              <div>
                <Label htmlFor="relinkPin">PIN (untuk pindah ke Telegram lain)</Label>
                <Input id="relinkPin" inputMode="numeric" type="password" maxLength={6} value={relinkPin} onChange={(e) => setRelinkPin(e.target.value)} className="w-36" />
              </div>
            </div>
          )}
          <Button
            size="sm"
            variant={telegramLinked ? "outline" : "primary"}
            disabled={busy || !botReady}
            onClick={() =>
              run(async () => {
                const d = await post("/api/pejabat/telegram", telegramLinked && pinSet ? { pin: relinkPin } : {});
                setLinkUrl(d.url);
                window.open(d.url, "_blank", "noopener");
              })
            }
          >
            {telegramLinked ? "Pindah ke Telegram lain" : "Tautkan Telegram"}
          </Button>
          {linkUrl && (
            <p className="text-slate-600">
              Telegram terbuka di tab baru. Tekan <b>Start</b> di bot, lalu{" "}
              <button className="font-medium text-teal-700 underline" onClick={() => router.refresh()}>
                muat ulang halaman ini
              </button>
              . Tautan berlaku 10 menit:{" "}
              <a className="break-all text-teal-700 underline" href={linkUrl} target="_blank" rel="noreferrer">
                {linkUrl}
              </a>
            </p>
          )}
        </section>

        <section className="space-y-2">
          <div className="flex items-center gap-2">
            <span className="font-medium">2. PIN 6 angka</span>
            <Badge variant={pinSet ? "success" : "warning"}>{pinSet ? "ada" : "belum"}</Badge>
            {pinLockedMinutes > 0 && <Badge variant="danger">terkunci {pinLockedMinutes} menit</Badge>}
          </div>
          {pinStep === "idle" ? (
            <div className="flex flex-wrap items-end gap-2">
              {pinSet && (
                <div>
                  <Label htmlFor="curPin">PIN lama</Label>
                  <Input id="curPin" inputMode="numeric" type="password" maxLength={6} value={currentPin} onChange={(e) => setCurrentPin(e.target.value)} className="w-36" />
                </div>
              )}
              <Button
                size="sm"
                variant={pinSet ? "outline" : "primary"}
                disabled={busy || !telegramLinked}
                onClick={() =>
                  run(async () => {
                    const d = await post("/api/pejabat/pin/start", pinSet ? { currentPin } : {});
                    setChallengeId(d.challengeId);
                    setPinStep("otp");
                    toast.success("Kode dikirim ke Telegram Anda.");
                  })
                }
              >
                {pinSet ? "Ganti PIN" : "Buat PIN"}
              </Button>
              {!telegramLinked && <span className="text-slate-500">Tautkan Telegram dulu.</span>}
            </div>
          ) : (
            <form
              className="grid max-w-md gap-3 sm:grid-cols-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (pin !== pin2) return toast.error("Kedua PIN tidak sama.");
                run(async () => {
                  await post("/api/pejabat/pin", { challengeId, otp, pin });
                  toast.success("PIN tersimpan.");
                  setPinStep("idle");
                  setOtp("");
                  setPin("");
                  setPin2("");
                  setCurrentPin("");
                  router.refresh();
                });
              }}
            >
              <div>
                <Label htmlFor="otp">Kode Telegram</Label>
                <Input id="otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={otp} onChange={(e) => setOtp(e.target.value)} />
              </div>
              <div>
                <Label htmlFor="pin">PIN baru</Label>
                <Input id="pin" inputMode="numeric" type="password" maxLength={6} value={pin} onChange={(e) => setPin(e.target.value)} />
              </div>
              <div>
                <Label htmlFor="pin2">Ulangi PIN</Label>
                <Input id="pin2" inputMode="numeric" type="password" maxLength={6} value={pin2} onChange={(e) => setPin2(e.target.value)} />
              </div>
              <div className="flex gap-2 sm:col-span-3">
                <Button type="submit" size="sm" disabled={busy}>Simpan PIN</Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setPinStep("idle")}>Batal</Button>
              </div>
            </form>
          )}
          <p className="text-xs text-slate-500">Jangan pakai PIN yang mudah ditebak (123456, 111111, tanggal lahir).</p>
        </section>
      </CardContent>
    </Card>
  );
}
