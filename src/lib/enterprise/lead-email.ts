/** 线索转客户带邮箱（T-1064）：邮箱已被别的客户（含联系人、公海）占着就不带过去。判断同手动改客户邮箱（lib/enterprise/customer-extra-save.ts） */
import type { Prisma } from "@/generated/prisma";
import { 看全部, type 谁 } from "../team-scope";
import { 有规矩 } from "@/lib/house-rules";
import { 档案号撞着 } from "./customer-phone-db";

export const 邮箱没带话 = "邮箱已被别的客户使用，没有带过去";

/** 在写事务里调，调之前事务里要先写过（拿到写锁）。读我 = 读的我()，事务外先取好（它要读库）。除了 = 这次刚建的那位 */
export async function 线索邮箱占着(tx: Prisma.TransactionClient, 邮箱: string | null, 我: string, 读我: 谁 | null, 除了 = ""): Promise<boolean> {
  if (!有规矩("线索分配") || !邮箱?.trim()) return false;
  return 看全部(async () => (await 档案号撞着(tx, 除了, null, { email: 邮箱 }, 我, 读我)) !== null);
}
