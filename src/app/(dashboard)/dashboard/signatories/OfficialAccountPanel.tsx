"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { Input } from "@/components/ui/Input";

export type OfficialAccount = {
  hasUser: boolean;
  email: string | null;
  activated: boolean;
  activationPending: boolean;
  telegramLinked: boolean;
  pinSet: boolean;
  pinLocked: boolean;
};

/** Admin view of one official's login: create, re-issue link, reset. */
export function OfficialAccountPanel({
  signatoryId,
  account,
  isSuperAdmin,
}: {
  signatoryId: string;
  account?: OfficialAccount;
  isSuperAdmin: boolean;
}) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState<{ url: string; expiresAt: string } | null>(null);
  if (!account) return null;

  async function post(path: string, body?: unknown) {
    setBusy(true);
    try {
      const res = await fetch(`/api/signatories/${signatoryId}/${path}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body ?? {}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || "Gagal.");
        return null;
      }
      return data;
    } finally {
      setBusy(false);
    }
  }

  async function issue(reset: boolean) {
    if (reset && !confirm("Buat tautan baru? Kata sandi lama pejabat langsung tidak berlaku.")) return;
    const data = await post("account", account!.hasUser ? { reset } : { email });
    if (data) {
      setLink({ url: data.activationUrl, expiresAt: data.expiresAt });
      router.refresh();
    }
  }

  return (
    <div className="mt-3 rounded-md border border-slate-200 bg-slate-50 p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">Akun pejabat:</span>
        {!account.hasUser && <Badge variant="warning">belum ada</Badge>}
        {account.hasUser && (
          <>
            <span className="text-slate-600">{account.email}</span>
            {account.activated ? (
              <Badge variant="success">aktif</Badge>
            ) : account.activationPending ? (
              <Badge variant="warning">menunggu aktivasi</Badge>
            ) : (
              <Badge variant="warning">tautan kedaluwarsa</Badge>
            )}
            <Badge variant={account.telegramLinked ? "success" : "warning"}>
              Telegram {account.telegramLinked ? "tertaut" : "belum"}
            </Badge>
            <Badge variant={account.pinSet ? "success" : "warning"}>
              PIN {account.pinSet ? "ada" : "belum"}
            </Badge>
            {account.pinLocked && <Badge variant="danger">PIN terkunci</Badge>}
          </>
        )}
      </div>

      {!account.hasUser ? (
        <div className="mt-2 flex flex-wrap gap-2">
          <Input
            type="email"
            placeholder="email pejabat (mis. nama@unigamalang.ac.id)"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="min-w-[240px] flex-1"
          />
          <Button size="sm" disabled={busy || !email} onClick={() => issue(false)}>
            Buat akun
          </Button>
        </div>
      ) : (
        <div className="mt-2 flex flex-wrap gap-2">
          {!account.activated && (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => issue(false)}>
              Buat ulang tautan aktivasi
            </Button>
          )}
          {account.activated && (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => issue(true)}>
              Reset kata sandi
            </Button>
          )}
          {isSuperAdmin && account.pinSet && (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={async () => {
                if (!confirm("Reset PIN pejabat ini? Ia harus membuat PIN baru lewat kode Telegram.")) return;
                if (await post("reset-pin")) {
                  toast.success("PIN direset.");
                  router.refresh();
                }
              }}
            >
              Reset PIN
            </Button>
          )}
          {isSuperAdmin && account.telegramLinked && (
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={async () => {
                if (!confirm("Lepas Telegram pejabat ini (mis. HP hilang)? PIN ikut dihapus.")) return;
                if (await post("unlink-telegram")) {
                  toast.success("Telegram dilepas.");
                  router.refresh();
                }
              }}
            >
              Lepas Telegram
            </Button>
          )}
        </div>
      )}

      {link && (
        <div className="mt-3 rounded border border-amber-300 bg-amber-50 p-3">
          <p className="font-medium text-amber-900">
            Tautan aktivasi (hanya ditampilkan sekali, berlaku sampai{" "}
            {new Date(link.expiresAt).toLocaleString("id-ID")}):
          </p>
          <div className="mt-1 flex flex-wrap gap-2">
            <Input readOnly value={link.url} className="min-w-[240px] flex-1 font-mono text-xs" onFocus={(e) => e.target.select()} />
            <Button
              size="sm"
              variant="outline"
              onClick={() => navigator.clipboard.writeText(link.url).then(() => toast.success("Disalin."))}
            >
              Salin
            </Button>
          </div>
          <p className="mt-1 text-xs text-amber-800">
            Kirim langsung ke pejabat (WhatsApp/email pribadi). Jangan dibuka sendiri: pejabat yang membuat kata sandinya.
          </p>
        </div>
      )}
    </div>
  );
}
