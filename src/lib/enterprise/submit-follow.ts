/**
 * T-1218 记沟通断网再点不重复：四条写入带提交号（复用 T-1214 submit-once，记在 UserPref）。
 * 同一人同一号再来认回上次的结果，什么都不再写。号由表单按「人填的内容」生成，改了内容就是新号。
 * 不放 "use server" 文件：这里收 userId。
 */
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma";
import { requireUser } from "@/lib/auth";
import { 认记号, 读记下的, 事务里记, 记回执, 占号办, 不一样 } from "@/lib/submit-once";

type 沟通上回 =
  | { ok: true; id: string; 已认回: true; 待办id?: string; 下次计划id?: string; 领取了?: true; AI复核中?: true; 挂到?: string }
  | { ok: false; error: string };

/** 客户上记沟通（saveFollowUp）：只有新记的认号。记 在业务那个事务里调，撞了同一号整笔回滚，再用 再认 拿先到那份的结果 */
export async function 沟通认号(userId: string, x: { 提交号?: string; id?: string; customerId: string; type: string; title?: string | null; content: string; projectId?: string | null; 没联系上?: boolean; 再联系时间?: string | null; 已接通?: boolean }) {
  const m = x.id ? null : 认记号(userId, x.提交号, { 哪条: "记沟通", customerId: x.customerId, type: x.type, title: x.title, content: x.content, projectId: x.projectId, 没联系上: x.没联系上, 再联系时间: x.再联系时间, 已接通: x.已接通 });
  const 再认 = async (): Promise<沟通上回 | null> => {
    const 上 = m ? await 读记下的(m) : null;
    if (!上) return null;
    return 不一样(m!, 上) ?? { ...(上.回执 as object | undefined), ok: true as const, id: 上.followUpId!, 已认回: true as const };
  };
  return {
    上回: await 再认(),
    再认,
    记: async (tx: Prisma.TransactionClient, followUpId: string) => { if (m) await 事务里记(tx, m, { followUpId }); },
    交回: async <T,>(r: T): Promise<T> => { if (m) await 记回执(m, r); return r; },
  };
}

/** 项目上记沟通：阶段、录音编号不是人填的（关框重开阶段可能变了），不比；发生时间比到分钟 */
export async function 带号记沟通<R extends { ok: boolean }>(
  input: { 提交号?: string; 卡号?: string; 阶段?: string; 录音id?: string; occurredAt?: string; 下一步版?: string } | undefined,
  projectId: string, 其余: unknown, 做: () => Promise<R>,
) {
  if (!input?.提交号) return 做();
  const me = await requireUser();
  // 下一步版（T-1472）不算内容：第一次其实存成了，重试时页面拿到的版已经变了，还是同一条
  const { 提交号, 卡号: _卡号, 阶段: _阶段, 录音id: _录音, 下一步版: _版, occurredAt, ...内容 } = input;
  const m = 认记号(me.id, 提交号, { 哪条: "记沟通项目", projectId, 内容, 时: String(occurredAt).slice(0, 16), 其余 });
  return m ? 占号办(m, projectId, 做) : 做();
}

/** 待办、计划新建：和记号同一个事务。已有 = 认回上次建的那条（调用方不再记操作日志） */
export async function 建一次(userId: string, 号: unknown, 内容: unknown, 建: (db: Prisma.TransactionClient) => Promise<{ id: string }>): Promise<{ ok: true; id: string; 已有?: true } | { ok: false; error: string }> {
  const m = 认记号(userId, 号, 内容);
  if (!m) return { ok: true, id: (await 建(prisma)).id };
  const 认 = async () => {
    const 上 = await 读记下的(m);
    return 上 ? 不一样(m, 上) ?? { ok: true as const, id: 上.回执 as string, 已有: true as const } : null;
  };
  const 先 = await 认();
  if (先) return 先;
  try {
    return await prisma.$transaction(async (tx) => {
      const { id } = await 建(tx);
      await 事务里记(tx, m, { 回执: id });
      return { ok: true as const, id };
    });
  } catch (e) {
    const 后 = await 认();
    if (后) return 后;
    throw e;
  }
}
