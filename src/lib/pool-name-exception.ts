import { 分片 } from "@/lib/sql-chunk";

/** 公海里「名字是号码型」的例外 id：正常名字留给 Prisma 的 contains，只有这两小撮要单独处理（E-772） */
export type 公海名例外 = {
  /** 在公海、名字是号码型、又被片段命中：要从 contains 的结果里排除 */
  排除: string[];
  /** 在公海、整号相等：并进来 */
  并入: string[];
};

/** `NOT id in [...]`，每 500 个一段，段间是「都不在」 */
export function 排除id们(ids: readonly string[]): { NOT: { id: { in: string[] } }[] } | Record<string, never> {
  return ids.length ? { NOT: 分片(ids).map((p) => ({ id: { in: p } })) } : {};
}

/** `OR id in [...]` 的各段 */
export function 并入id们(ids: readonly string[]): { id: { in: string[] } }[] {
  return 分片(ids).map((p) => ({ id: { in: p } }));
}
