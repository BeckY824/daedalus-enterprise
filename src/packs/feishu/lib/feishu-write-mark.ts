import { 查一条操作 } from "@/lib/pack-write/notice";
import { 读人员, 读沟通原文 } from "@/lib/pack-read";
import { randomUUID } from "node:crypto";
import { 公海名打码 } from "@/lib/pool-phone-mask";
import { 名字打码器 } from "@/lib/biz-core/name-mask";
import { 包库 } from "@/lib/pack-db";
import { recordAudit } from "@/lib/audit";
import { 全进程上下文, 全进程一份 } from "@/lib/process-als";

const prisma = 包库("飞书");

/**
 * 飞书消息写成跟进时的「令号」（T-0440 第三轮）：每次占位（draft → processing）发一个随机令号，连同占位时刻存在 draftJson 顶层（写令）。
 * 这一次写的每一步（记编号、标已写入、退回待写）都只认这个令号：慢过 2 分钟被放回待写、又被第二次点了的那一次，从此什么都提交不了。
 * 记号带着 { 入站id, 用户id, 令 } 走进程内的异步上下文（全进程只一份，Next 按入口各载一份也读得到）；前端传不进来，别处调 saveFollowUp 时是空的、行为一字不变。
 */
export type 写记号 = { 入站id: string; 用户id: string; 令: string };
export const 写入记号 = 全进程上下文<写记号>("飞书写入记号");

/** 处理中且没记上编号：占位满这么久才当没写成放回待写（写成的话编号和跟进是同一个事务，早就记上了） */
export const 处理中闲置毫秒 = 2 * 60_000;

export type 令态 = { 令: string; 时: number };
const 解 = (s: string | null): Record<string, unknown> => {
  try {
    const j = s ? (JSON.parse(s) as unknown) : null;
    return j && typeof j === "object" && !Array.isArray(j) ? (j as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};
export function 读令(draftJson: string | null): 令态 | null {
  const w = 解(draftJson).写令 as Partial<令态> | undefined;
  return w && typeof w.令 === "string" && w.令 && typeof w.时 === "number" ? { 令: w.令, 时: w.时 } : null;
}
export const 带令 = (draftJson: string | null, 令: 令态): string => JSON.stringify({ ...解(draftJson), 写令: 令 });
export const 新令 = (现在: number): 令态 => ({ 令: randomUUID(), 时: 现在 });

/** 占位：draft → processing，同时发令号。条件更新（状态还是 draft、draftJson 还是读到的那份才成），读写之间被别的点击改了就重读重试几次；占不到返回 null */
export async function 占位(id: string): Promise<令态 | null> {
  for (let i = 0; i < 3; i++) {
    const 行 = await prisma.inboundCommunicationIngest.findUnique({ where: { id }, select: { status: true, draftJson: true } });
    if (!行 || 行.status !== "draft") return null;
    const 令 = 新令(Date.now());
    const r = await prisma.inboundCommunicationIngest.updateMany({ where: { id, status: "draft", draftJson: 行.draftJson }, data: { status: "processing", draftJson: 带令(行.draftJson, 令) } });
    if (r.count === 1) return 令;
  }
  return null;
}

/** 这一次的令号还认不认：处理中、没记编号、draftJson 里还是这个令号（令号是随机 uuid，按包含判） */
export const 令条件 = (id: string, 令: string) => ({ id, status: "processing", followUpId: null, draftJson: { contains: 令 } });

type 记事务 = { inboundCommunicationIngest: { updateMany: (a: { where: { id: string; status: string; followUpId: null; draftJson: { contains: string } }; data: { followUpId: string } }) => Promise<{ count: number }> } };
/**
 * 在写跟进的事务里调：有记号就把这条新跟进的编号记到入站行（还在处理中、没编号、令号一致才记）；没记号什么都不做。
 * 改到的不是 1 行 = 这一次已被放回待写 / 被别的一次接走：抛错，跟进整笔回滚（不会写出第二条）
 */
export async function 记入站编号(tx: 记事务, 用户id: string, 跟进id: string): Promise<void> {
  const 记 = 写入记号.getStore();
  if (!记 || 记.用户id !== 用户id) return;
  const { id, status, followUpId, draftJson } = 令条件(记.入站id, 记.令);
  const r = await tx.inboundCommunicationIngest.updateMany({ where: { id, status, followUpId, draftJson }, data: { followUpId: 跟进id } });
  if (r.count !== 1) throw new Error("这条消息已被另一次点击处理");
}

/** 补写 ai_apply 留痕（撤销认它）：已有就不重复写。写跟进成功、收尾出错没来得及写时用 */
const 补中 = 全进程一份("补中@feishu-write-mark.ts", () => new Map<string, Promise<void>>());
export function 补写入留痕(我: { id: string }, 跟进id: string, 客户名: string): Promise<void> {
  // 同一进程里两个请求同时补：排在同一条链上，后到的看得到先到的写的那条，只补一条
  const 键 = `${我.id}:${跟进id}`;
  const 前 = 补中.get(键) ?? Promise.resolve();
  const 本 = 前.catch(() => {}).then(() => 补一条(我, 跟进id, 客户名));
  补中.set(键, 本);
  void 本.then(() => {}, () => {}).then(() => { if (补中.get(键) === 本) 补中.delete(键); });
  return 本;
}
async function 补一条(我: { id: string }, 跟进id: string, 客户名: string): Promise<void> {
  const 已有 = await 查一条操作("飞书", prisma, {
    where: { action: "ai_apply", entity: "Ai", entityId: "add_followup", userId: 我.id, detail: { contains: `"跟进":${JSON.stringify(跟进id)}` } },
    select: { id: true },
  });
  if (已有) return;
  const 人 = await 读人员("飞书").user.findUnique({ where: { id: 我.id }, select: { id: true, name: true } });
  if (!人) throw new Error("找不到记录人");
  const 号 = await recordAudit({ user: 人, action: "ai_apply", entity: "Ai", entityId: "add_followup", summary: `已记了${客户名}的一条跟进（飞书消息，写成后收尾出错，按编号补记留痕）`, detail: { 对象: 客户名, 来源: "飞书补记", 跟进: 跟进id } });
  if (!号) throw new Error("留痕没写上");
}


export type 认结果 =
  | { 种: "认到"; 看不到: boolean; 客户id: string | null; 客户名: string | null; 项目id: string | null; 项目名: string | null }
  | { 种: "没有" }
  | { 种: "查不了" };

/**
 * 按入站行上的跟进编号认「已经写成」的那条：编号是写跟进的同一个事务里记的，所以有编号 = 一定写成了、没编号 = 没写成。
 * 有编号但带范围的读看不到那条跟进（写成后客户转给了别人）≠ 没编号：认到、标已写入，只是看不到（话里只说已记过）。
 * 认到：补写 ai_apply 留痕（已有不重复，撤销认它）、入站行标已写入（只按这个编号改，不动别的）。查库出错 = 「查不了」，调用方留在处理中。
 */
export async function 按编号认(me: { id: string }, id: string): Promise<认结果> {
  try {
    const 行 = await prisma.inboundCommunicationIngest.findUnique({ where: { id }, select: { followUpId: true } });
    if (!行?.followUpId) return { 种: "没有" };
    const 编号 = 行.followUpId;
    const f = await 读沟通原文("飞书").followUp.findFirst({ where: { id: 编号, ownerId: me.id }, select: { id: true, customerId: true, customer: { select: { name: true, pool: { select: { customerId: true } } } } } });
    if (!f) {
      await prisma.inboundCommunicationIngest.updateMany({ where: { id, status: "processing", followUpId: 编号 }, data: { status: "confirmed" } });
      return { 种: "认到", 看不到: true, 客户id: null, 客户名: null, 项目id: null, 项目名: null };
    }
    const 项 = await 读沟通原文("飞书").followUpProject.findFirst({ where: { followUpId: f.id }, select: { projectId: true, project: { select: { name: true } } } });
    await 补写入留痕(me, f.id, f.customer?.name ?? "");
    const 打 = await 名字打码器(me.id); // 发送人电话是「藏」、同一条重复处理时，回执里的名字也打
    await prisma.inboundCommunicationIngest.updateMany({ where: { id, status: "processing", followUpId: f.id }, data: { status: "confirmed", customerId: f.customerId, projectId: null } });
    return { 种: "认到", 看不到: false, 客户id: f.customerId, 客户名: 打.名(公海名打码(f.customer?.name ?? null, !!f.customer?.pool), f.customerId), 项目id: 项?.projectId ?? null, 项目名: 打.名(项?.project?.name ?? null, f.customerId) };
  } catch {
    return { 种: "查不了" };
  }
}

/** 认到后给人的话：和这次点的客户 / 项目一样 = 「已记」；不一样写明实际记到哪位、哪个项目；没权看只说已记过 */
export function 认到话(认: Extract<认结果, { 种: "认到" }>, 点的客户id: string, 点的项目id?: string): string {
  if (认.看不到) return "这条消息已经记过了";
  const 客户不同 = !!认.客户id && 认.客户id !== 点的客户id;
  const 项目不同 = 认.项目id !== null && !!点的项目id && 认.项目id !== 点的项目id;
  if (!客户不同 && !项目不同) return "已记";
  return `这条消息已经记过了：记在${认.客户名 ? `「${认.客户名}」` : "另一位客户"}${认.项目名 ? `的项目「${认.项目名}」` : ""}名下，不再重复写`;
}

/**
 * 挂附件的库里占位（231A，跨进程）：c2 上有好几个服务进程，进程内排队只防同一进程。
 * 占位记在入站行 draftJson 顶层的 挂令（不加库表）；条件更新（draftJson 还是读到的那份才成），别处占着且没满 2 分钟就占不到。
 * 返回释放函数（只认自己的令）；占不到返回 null。
 */
export const 挂位闲置毫秒 = 2 * 60_000;
export async function 占挂位(id: string, 现在: number, 库: typeof prisma = prisma): Promise<(() => Promise<void>) | null> {
  for (let i = 0; i < 4; i++) {
    const 行 = await 库.inboundCommunicationIngest.findUnique({ where: { id }, select: { draftJson: true } });
    if (!行) return async () => {}; // 没有这条入站行（不该有）：没什么可占的，不拦
    const 旧 = 解(行.draftJson).挂令 as Partial<令态> | undefined;
    if (旧 && typeof 旧.时 === "number" && 现在 - 旧.时 < 挂位闲置毫秒) return null;
    const 令 = 新令(现在);
    const r = await 库.inboundCommunicationIngest.updateMany({ where: { id, draftJson: 行.draftJson }, data: { draftJson: JSON.stringify({ ...解(行.draftJson), 挂令: 令 }) } });
    if (r.count === 1) {
      return async () => {
        for (let j = 0; j < 4; j++) {
          const 现 = await 库.inboundCommunicationIngest.findUnique({ where: { id }, select: { draftJson: true } });
          if (!现?.draftJson || !现.draftJson.includes(令.令)) return;
          const { 挂令: _x, ...余 } = 解(现.draftJson); void _x;
          if ((await 库.inboundCommunicationIngest.updateMany({ where: { id, draftJson: 现.draftJson }, data: { draftJson: JSON.stringify(余) } })).count === 1) return;
        }
      };
    }
  }
  return null;
}
