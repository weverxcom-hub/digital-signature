import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";

export type AuditAction =
  | "CREATE"
  | "UPDATE"
  | "DELETE"
  | "SIGN"
  | "SIGN_REVOKE"
  | "EMBED_PDF"
  | "BIND_DOCUMENT"
  | "LOGIN"
  | "PROFILE_UPDATE"
  | "PROFILE_LOGO_UPLOAD"
  | "PROFILE_LOGO_REMOVE"
  | "USER_CREATE"
  | "OFFICIAL_ACCOUNT_LINK"
  | "OFFICIAL_ACTIVATE"
  | "TELEGRAM_LINK"
  | "TELEGRAM_UNLINK"
  | "PIN_SET"
  | "PIN_RESET"
  | "PIN_FAIL"
  | "PIN_LOCK"
  | "OTP_SENT"
  | "OTP_FAIL"
  | "SIGN_DECLINE"
  | "DOCUMENT_UPLOAD";

export async function logAudit(params: {
  action: AuditAction;
  entityType: string;
  entityId: string;
  userId?: string | null;
  metadata?: Record<string, unknown>;
}) {
  try {
    await prisma.auditLog.create({
      data: {
        action: params.action,
        entityType: params.entityType,
        entityId: params.entityId,
        userId: params.userId ?? null,
        metadata:
          (params.metadata as Prisma.InputJsonValue | undefined) ??
          Prisma.JsonNull,
      },
    });
  } catch (err) {
    console.error("[audit] failed to record audit log", err);
  }
}
