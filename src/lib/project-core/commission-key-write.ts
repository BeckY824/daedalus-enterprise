/** 按人提成比例的写认不认，从 team-scope.ts 搬出 */
import { 按人提成比例键, 提成公式键 } from "@/lib/project-core/rate-keys";

/** 比例写 只放这两个键：where.key（和 upsert 的 create.key）都得是 按人提成比例键 或都是 提成公式键；没带键、带的是条件对象（in / startsWith 等）的写一律不放 */
export function 是按人提成比例的写(args: unknown): boolean {
  const a = (args ?? {}) as { where?: { key?: unknown }; create?: { key?: unknown } };
  return (a.where?.key === 按人提成比例键 || a.where?.key === 提成公式键) && (a.create === undefined || a.create.key === a.where.key);
}
