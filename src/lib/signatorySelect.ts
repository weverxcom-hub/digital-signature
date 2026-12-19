import type { Prisma } from "@prisma/client";

/**
 * Signatory fields that are safe to send to a browser. Never return a whole
 * Signatory row: it holds the PIN hash/salt and the Telegram link code hash.
 */
export const SAFE_SIGNATORY_SELECT = {
  id: true,
  name: true,
  position: true,
  unit: true,
  nip: true,
  active: true,
  deletedAt: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.SignatorySelect;

/** Safe fields plus the official-account status the admin needs to see. */
export const ADMIN_SIGNATORY_SELECT = {
  ...SAFE_SIGNATORY_SELECT,
  userId: true,
  telegramLinkedAt: true,
  pinSetAt: true,
  pinLockedUntil: true,
  user: { select: { email: true, activatedAt: true, activationExpiresAt: true, active: true } },
} satisfies Prisma.SignatorySelect;

type AdminSignatoryRow = Prisma.SignatoryGetPayload<{ select: typeof ADMIN_SIGNATORY_SELECT }>;

/** Flatten a row for the admin page: account status flags, no secrets. */
export function toAdminSignatoryView(rows: AdminSignatoryRow[], now: number = Date.now()) {
  return rows.map(({ user, telegramLinkedAt, pinSetAt, pinLockedUntil, userId, ...s }) => ({
    ...s,
    account: {
      hasUser: Boolean(userId),
      email: user?.email ?? null,
      activated: Boolean(user?.activatedAt),
      activationPending: Boolean(
        user && !user.activatedAt && user.activationExpiresAt && user.activationExpiresAt.getTime() > now
      ),
      telegramLinked: Boolean(telegramLinkedAt),
      pinSet: Boolean(pinSetAt),
      pinLocked: Boolean(pinLockedUntil && pinLockedUntil.getTime() > now),
    },
  }));
}
