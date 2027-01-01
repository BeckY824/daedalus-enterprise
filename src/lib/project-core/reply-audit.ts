/** 改指定回复时间的操作日志带上旧值和新值（T-1214）：改之前调一次记下旧值，改完拿 变了 调返回的函数要那半句 */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 时刻转北京墙钟, 回复键们 } from "./time-fields";

export async function 回复留痕(projectId: string, patch: { 指定回复开始?: unknown; 指定回复结束?: unknown } | null | undefined) {
  const 要 = patch?.指定回复开始 !== undefined || patch?.指定回复结束 !== undefined;
  const 读 = () => 看全部(() => prisma.project.findUnique({ where: { id: String(projectId ?? "") }, select: { replyStartAt: true, replyEndAt: true } }));
  const 旧 = 要 ? await 读() : null;
  const 话 = (p: Awaited<ReturnType<typeof 读>>) => `开始 ${时刻转北京墙钟(p?.replyStartAt) ?? "—"}、结束 ${时刻转北京墙钟(p?.replyEndAt) ?? "—"}`;
  return async (变了: string[]) => (旧 && 回复键们.some((k) => 变了.includes(k)) ? `（指定回复时间原来 ${话(旧)}；现在 ${话(await 读())}）` : "");
}
