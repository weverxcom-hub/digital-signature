import { prisma } from "@/lib/prisma";
import { sha256Hex } from "@/lib/secrets";
import { ActivateForm } from "./ActivateForm";

export const metadata = { title: "Aktivasi akun pejabat" };
export const dynamic = "force-dynamic";

export default async function ActivatePage(props: { params: Promise<{ token: string }> }) {
  const { token } = await props.params;
  const user =
    token.length >= 20 && token.length <= 200
      ? await prisma.user.findUnique({
          where: { activationTokenHash: sha256Hex(token) },
          select: { name: true, email: true, activationExpiresAt: true, active: true },
        })
      : null;
  const valid = Boolean(user && user.active && user.activationExpiresAt && user.activationExpiresAt > new Date());
  return (
    <ActivateForm
      token={token}
      valid={valid}
      name={valid ? user!.name : null}
      email={valid ? user!.email : null}
    />
  );
}
