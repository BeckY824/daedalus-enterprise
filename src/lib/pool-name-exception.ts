import { 分片 } from "@/lib/sql-chunk";

/** 公海里「名字是号码型」的例外 id：正常名字留给 Prisma 的 contains，只有这两小撮要单独处理（E-772） */
export type 公海名例外 = {
  /** 在公海、名字是号码型、又被片段命中：要从 contains 的结果里排除 */
  排除: string[];
  /** 在公海、整号相等：并进来 */
  并入: string[];
};

/** `NOT id in [...]`，每 500 个一段，段间是「都不在」；键默认 id（项目按客户排除时传 customerId） */
export function 排除id们(ids: readonly string[], 键: "id" | "customerId" = "id"): { NOT: Record<string, unknown>[] } | Record<string, never> {
  if (!ids.length) return {};
  const 段们: Record<string, unknown>[] = [];
  for (const 段 of 分片(ids)) 段们.push({ [键]: { in: 段 } });
  return { NOT: 段们 };
}

/** `OR id in [...]` 的各段；键默认 id */
export function 并入id们(ids: readonly string[], 键: "id" | "customerId" = "id"): Record<string, unknown>[] {
  const 段们: Record<string, unknown>[] = [];
  for (const 段 of 分片(ids)) 段们.push({ [键]: { in: 段 } });
  return 段们;
}
