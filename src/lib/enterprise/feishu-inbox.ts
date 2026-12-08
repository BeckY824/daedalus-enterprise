/**
 * 5.1 飞书机器人首通 · 「待确认」列表的读与两个动作（只收、只看，不写跟进 / 客户记录；写入另排一单）。
 *
 * 谁能看哪条（口径没覆盖，按现有权限函数保守定，待 Even 确认）：
 *   - 系统管理员：全部飞书入站条目；
 *   - 其他人：只看 ① 发送人的飞书 open_id 绑的是自己的；② 识别出的客户 / 项目落在自己看得见的范围里的
 *     （走带范围的 prisma，等于客户列表、项目列表同一套可见规则）。认不出发送人、也没识别出客户的，只有系统管理员看得到。
 * 两个动作：忽略（discarded）、标为已看（seen）；只改 InboundCommunicationIngest.status，不碰 FollowUp 等任何业务表。
 * 整体挂能力 feishu-inbound（飞书入站能力开着），关着一律当不存在。
 */
import { prisma } from "@/lib/prisma";
import { 分段查 } from "@/lib/sql-chunk";
import { 读组织 } from "@/lib/enterprise/org";
import { 是系统管理员of } from "@/lib/enterprise/org-core";
import { 飞书入站能力开着 } from "@/lib/enterprise/feishu-events";

/** 列表里出现的状态（已忽略的不再出现） */
export const 待确认列表状态们 = ["pending", "draft", "seen"] as const;
export const 列表上限 = 200;

export type 入站动作 = "忽略" | "已看";
const 动作目标状态: Record<入站动作, string> = { 忽略: "discarded", 已看: "seen" };
/** 每个动作允许从哪些状态改（已忽略的不能再改；已看不能再标已看） */
const 动作可从: Record<入站动作, readonly string[]> = {
  忽略: ["pending", "draft", "seen"],
  已看: ["pending", "draft"],
};

export type 入站行 = {
  id: string;
  发送人: string;
  时间: string;
  摘要: string;
  客户: { id: string; name: string } | null;
  项目: { id: string; name: string } | null;
  状态: string;
};

const 摘要上限 = 80;

/** 从事件原文取内容摘要：文本取正文，其余类型写类型名；解析不了就取原文头部 */
export function 入站摘要(rawContent: string): string {
  try {
    const ev = JSON.parse(rawContent) as { event?: { message?: { message_type?: string; content?: string } } };
    const msg = ev?.event?.message;
    if (msg) {
      const 类型 = msg.message_type ?? "";
      if (类型 === "text") {
        const c = JSON.parse(msg.content ?? "{}") as { text?: unknown };
        if (typeof c.text === "string" && c.text.trim()) return 截(c.text);
      }
      const 名: Record<string, string> = { image: "[图片]", audio: "[语音]", file: "[文件]", media: "[视频]", post: "[富文本]", merge_forward: "[合并转发]" };
      return 名[类型] ?? (类型 ? `[${类型}]` : "[消息]");
    }
  } catch {
    // 不是事件 JSON：当纯文本
  }
  return 截(rawContent);
}
const 截 = (s: string) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > 摘要上限 ? `${t.slice(0, 摘要上限)}…` : t;
};

type 当前人 = { id: string };

async function 是管理员(me: 当前人): Promise<boolean> {
  const org = await 读组织().catch(() => null);
  return Boolean(org && 是系统管理员of(org, me.id));
}

/** 能看的条目（含看得见的客户 / 项目名）。开关关着返回空，不查库 */
export async function 待确认列表(me: 当前人): Promise<入站行[]> {
  if (!飞书入站能力开着()) return [];
  const 管理员 = await 是管理员(me);
  const 我的 = await prisma.user.findUnique({ where: { id: me.id }, select: { feishuOpenId: true } });
  const 候选 = await prisma.inboundCommunicationIngest.findMany({
    where: { channel: "feishu", OR: 待确认列表状态们.map((status) => ({ status })) },
    orderBy: { receivedAt: "desc" },
    take: 管理员 ? 列表上限 : 列表上限 * 5,
  });
  // 范围内的客户 / 项目（带范围的 prisma：和客户列表、项目列表同一套可见规则）
  const 客户ids = [...new Set(候选.map((r) => r.customerId).filter((x): x is string => Boolean(x)))];
  const 项目ids = [...new Set(候选.map((r) => r.projectId).filter((x): x is string => Boolean(x)))];
  const 客户们 = await 分段查(客户ids, (段) => prisma.customer.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }));
  const 项目们 = await 分段查(项目ids, (段) => prisma.project.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }));
  const 客户表 = new Map(客户们.map((c) => [c.id, c]));
  const 项目表 = new Map(项目们.map((p) => [p.id, p]));
  const 我的id = 我的?.feishuOpenId?.trim() || null;
  const 出: 入站行[] = [];
  for (const r of 候选) {
    const 自己的 = Boolean(我的id) && r.senderExternalId === 我的id;
    const 客户 = r.customerId ? 客户表.get(r.customerId) ?? null : null;
    const 项目 = r.projectId ? 项目表.get(r.projectId) ?? null : null;
    if (!(管理员 || 自己的 || 客户 || 项目)) continue;
    出.push({
      id: r.id,
      发送人: r.senderExternalId || "—",
      时间: r.receivedAt.toISOString(),
      摘要: 入站摘要(r.rawContent) || "—",
      客户,
      项目,
      状态: r.status,
    });
    if (出.length >= 列表上限) break;
  }
  return 出;
}

/** 当前人能不能看这一条（动作前复核；和列表同一规则） */
async function 能看这条(me: 当前人, id: string): Promise<boolean> {
  const 行们 = await 待确认列表(me);
  return 行们.some((r) => r.id === id);
}

export type 入站动作结果 = { ok: true } | { ok: false; error: string };

/** 忽略 / 标为已看：只改入站表的状态，不写跟进、不动客户。看不到的条目一律当不存在 */
export async function 处理入站(me: 当前人, id: string, 动作: 入站动作): Promise<入站动作结果> {
  if (!飞书入站能力开着()) return { ok: false, error: "此功能未开放" };
  if (!(动作 in 动作目标状态)) return { ok: false, error: "不支持的操作" };
  if (!(await 能看这条(me, id))) return { ok: false, error: "这条消息不存在或你无权处理" };
  const r = await prisma.inboundCommunicationIngest.updateMany({
    where: { id, channel: "feishu", OR: 动作可从[动作].map((status) => ({ status })) },
    data: { status: 动作目标状态[动作] },
  });
  if (r.count === 0) return { ok: false, error: "这条消息已被处理，请刷新" };
  return { ok: true };
}
