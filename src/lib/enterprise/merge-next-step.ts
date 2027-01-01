/** T-1430：并项目时下一步计划带到留下的项目、撤回时改回（project-merge.ts 在它的事务里调；不带 "use server"） */
import type { Prisma } from "@/generated/prisma";
import { 拦下, 刚被改过话 } from "@/lib/enterprise/customer-merge";
import { 下一步有效时刻 } from "@/lib/project-core/next-step-time";
import { 下一步文字上限 } from "@/lib/project-core/project-fields";

type 两格 = { nextStepText: string | null; nextStepAt: Date | null };
/** 合并单明细里记的两格（时间存 ISO 串） */
export type 下一步值 = { 文字: string | null; 时间: string | null };
export type 下一步带过 = { 原: 下一步值; 写: 下一步值 };

const 值 = (p: 两格): 下一步值 => ({ 文字: p.nextStepText, 时间: p.nextStepAt?.toISOString() ?? null });
const 有 = (p: 两格) => !!p.nextStepText || !!p.nextStepAt;
const 时 = (d: Date | string | null) => 下一步有效时刻(d)?.getTime() ?? null;
const 截 = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** 「留下的；并掉的（原「名」）」，合起来不超过字数上限：超了两句各截，短的那句用不完的让给长的 */
function 两句(留: string, 并: string, 名: string): string {
  const 尾 = `（原「${截(名, 16)}」）`;
  const 可用 = 下一步文字上限 - 尾.length - 1;
  const 半 = Math.floor(可用 / 2);
  const 留长 = Math.max(半, 可用 - 并.length);
  const 留截 = 截(留, 留长);
  return `${留截}；${截(并, 可用 - 留截.length)}${尾}`;
}

/** 合并要写到留下项目上的值；不用动返回 undefined */
function 合并下一步(A: 两格, B: 两格 & { name: string }): 下一步带过 | undefined {
  if (!有(B)) return;
  const 文字 = A.nextStepText && B.nextStepText && A.nextStepText !== B.nextStepText
    ? 两句(A.nextStepText, B.nextStepText, B.name || "未命名项目")
    : A.nextStepText || B.nextStepText;
  const [a, b] = [时(A.nextStepAt), 时(B.nextStepAt)];
  const 早 = a === null || (b !== null && b < a) ? B.nextStepAt : A.nextStepAt;
  const 写 = 值({ nextStepText: 文字, nextStepAt: 早 });
  const 原 = 值(A);
  return 写.文字 === 原.文字 && 时(写.时间) === 时(原.时间) ? undefined : { 原, 写 };
}

/** 合并时写：读过之后留下项目的这两格被别人改了就整笔不做。并掉项目上的两格不清（撤回时原样还在） */
export async function 带下一步(tx: Prisma.TransactionClient, A: 两格 & { id: string }, B: 两格 & { name: string }): Promise<下一步带过 | undefined> {
  const 带 = 合并下一步(A, B);
  if (!带) return;
  const n = await tx.project.updateMany({ where: { id: A.id, nextStepText: A.nextStepText, nextStepAt: A.nextStepAt }, data: { nextStepText: 带.写.文字, nextStepAt: 带.写.时间 } });
  if (!n.count) throw new 拦下(刚被改过话);
  return 带;
}

/** 两句合起来超过上限截短了：两句原文写进留下项目的操作日志，不丢字；没截过是空串 */
export const 截过话 = (带: 下一步带过 | undefined, A: { nextStepText: string | null }, B: { nextStepText: string | null }): string => {
  const [留, 并, 写] = [A.nextStepText ?? "", B.nextStepText ?? "", 带?.写.文字 ?? ""];
  return !留 || !并 || !写 || (写.includes(留) && 写.includes(并)) ? "" : `；下一步计划太长截短了，原来是「${留}」和「${并}」`;
};

/** 撤回时：两格还是合并写下的才改回；人改过的不动，返回 false */
export async function 还下一步(tx: Prisma.TransactionClient, A: 两格 & { id: string }, 带: 下一步带过): Promise<boolean> {
  if ((A.nextStepText ?? null) !== 带.写.文字 || 时(A.nextStepAt) !== 时(带.写.时间)) return false;
  await tx.project.update({ where: { id: A.id }, data: { nextStepText: 带.原.文字, nextStepAt: 带.原.时间 } });
  return true;
}
