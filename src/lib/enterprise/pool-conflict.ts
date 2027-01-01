/** 撞的是公海那一行的主键（customerPool.customerId）：先到的那次已经放回公海。别的表的唯一约束照旧抛（同 repeat-inquiry.ts 序号撞了） */
export function 公海行撞了(e: unknown): boolean {
  if (!e || typeof e !== "object" || (e as { code?: unknown }).code !== "P2002") return false;
  const meta = (e as { meta?: { modelName?: unknown } }).meta;
  if (typeof meta?.modelName === "string" && meta.modelName !== "CustomerPool") return false;
  return JSON.stringify(meta ?? "").includes("customerId");
}
