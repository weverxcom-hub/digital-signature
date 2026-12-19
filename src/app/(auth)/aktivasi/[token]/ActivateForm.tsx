"use client";

import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { Input, Label } from "@/components/ui/Input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/Card";

export function ActivateForm({
  token,
  valid,
  name,
  email,
}: {
  token: string;
  valid: boolean;
  name: string | null;
  email: string | null;
}) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (password.length < 10) return setError("Kata sandi minimal 10 karakter.");
    if (password !== confirm) return setError("Kedua kata sandi tidak sama.");
    setBusy(true);
    const res = await fetch("/api/activate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token, password }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(data.error || "Aktivasi gagal.");
    setDone(true);
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>Aktivasi akun pejabat</CardTitle>
          <CardDescription>
            {valid
              ? `Untuk ${name} (${email}). Buat kata sandi Anda sendiri; admin tidak mengetahuinya.`
              : "Tautan ini tidak berlaku, sudah dipakai, atau kedaluwarsa. Minta tautan baru ke admin."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {done ? (
            <div className="space-y-3 text-sm">
              <p className="text-emerald-700">Akun aktif. Silakan masuk dengan email dan kata sandi baru Anda.</p>
              <Link href="/login" className="font-medium text-teal-700 underline">
                Masuk
              </Link>
            </div>
          ) : valid ? (
            <form onSubmit={submit} className="space-y-4">
              <div>
                <Label htmlFor="pw">Kata sandi baru</Label>
                <Input id="pw" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
              </div>
              <div>
                <Label htmlFor="pw2">Ulangi kata sandi</Label>
                <Input id="pw2" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
              </div>
              {error && <p className="text-sm text-red-700">{error}</p>}
              <Button type="submit" disabled={busy} className="w-full">
                {busy ? "Menyimpan…" : "Aktifkan akun"}
              </Button>
            </form>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
