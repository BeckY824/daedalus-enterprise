/**
 * 本人自己打的一段话里写了客户全名（T-1679）：模型没给出客户时由系统认，只出要人点的「写入」卡，从不直写。
 * 条件：纯文字（不是聊天包 / 文件，也没有带时间行的粘贴聊天）；看得到的全部客户里（含同事、公海），原文点到的全名（长名吞掉短名）只有一位，
 * 这位本人负责、不在公海、名字三个字以上且是强依据名；再过 直写总闸（确认）。任一条不满足原样返回。
 */
import { 读客户 } from "@/lib/pack-read";
import { 包库 } from "@/lib/pack-db";
import { 分段查 } from "@/lib/sql-chunk";
import type { Proposal } from "@/lib/agent/proposals";
import { 原话里的强依据名, type 认客户结果 } from "@/lib/agent/direct-write";
import { 在公海的客户们 } from "@/lib/enterprise/phone-mask";
import { 宽松键, 直写总闸, 归位到定客户 } from "@/packs/feishu/lib/feishu-who";

const prisma = 包库("飞书");

const 页 = 2000;
const 最多页 = 10;
/** 粘贴的多人聊天：「名字 时:分」单独一行，下面跟着话。本人的话以时:分结尾（「约了明天 14:30」）不算 */
const 聊天头 = /^[^\n，。：:；！？,!?;]{1,30}[ \t]\d{1,2}[:：]\d{2}(?::\d{2})?[ \t]*\r?\n\s*\S/m;

async function 点到的唯一全名(我id: string, 原文: string) {
  const 文键 = 宽松键(原文);
  const 中: { id: string; 名: string; 键: string }[] = [];
  let 游标: string | undefined;
  for (let i = 0; i < 最多页; i++) {
    const 批 = await 读客户("飞书").customer.findMany({ where: { deletedAt: null }, select: { id: true, name: true, shortName: true }, orderBy: { id: "asc" }, take: 页, ...(游标 ? { cursor: { id: 游标 }, skip: 1 } : {}) });
    for (const c of 批) for (const 名 of [c.name, c.shortName ?? ""]) {
      const 键 = 宽松键(名);
      if ([...键].length >= 2 && 文键.includes(键)) 中.push({ id: c.id, 名: c.name, 键 });
    }
    if (批.length < 页) {
      // 整个落在更长名字里的短名不算
      const 露 = 中.filter((x) => 文键.split(x.键).length > 中.filter((y) => y.键.length > x.键.length && y.键.includes(x.键)).reduce((n, y) => Math.max(n, 文键.split(y.键).length), 1));
      const ids = new Set(露.map((x) => x.id));
      return ids.size === 1 ? 露[0] : null;
    }
    游标 = 批[批.length - 1].id;
  }
  return null;
}

export async function 认全名(入: { 判: 认客户结果; 出: { 卡们: Proposal[] }; 文: string; 我: { id: string; name: string }; 纯文字: boolean }): Promise<认客户结果> {
  const { 判, 出, 文, 我 } = 入;
  if (!入.纯文字 || (判.状态 !== "没认出" && 判.状态 !== "多候选") || (判.状态 === "没认出" && 判.原因 === "关")) return 判;
  if (聊天头.test(文)) return 判;
  try {
    const 中 = await 点到的唯一全名(我.id, 文);
    if (!中) return 判;
    const c = await 读客户("飞书").customer.findFirst({ where: { id: 中.id, salesOwnerId: 我.id, deletedAt: null }, select: { id: true, name: true, shortName: true, customerNo: true } });
    if (!c || [...宽松键(c.name)].length < 3 || !原话里的强依据名(文, c, []).includes(c.name)) return 判;
    if ((await 在公海的客户们([c.id])).has(c.id)) return 判;
    // 模型给了另一位查得到的客户：不改判，出选人卡，两位都列上
    const 跟进们 = 出.卡们.filter((x) => x.kind === "add_followup");
    const 另 = await 分段查(跟进们.map((x) => x.customerId).filter((id) => id !== c.id), (段) => 读客户("飞书").customer.findMany({ where: { id: { in: 段 }, deletedAt: null }, select: { id: true } }));
    if (另.length) return { 状态: "多候选", 候选: [...new Set([...另.map((x) => x.id), c.id, ...(判.状态 === "多候选" ? 判.候选 : [])])].slice(0, 5) };
    const 闸 = await 直写总闸({ 我, 客户id: c.id, 来源: { 种: "文本", 原文: 文 }, 确认: true });
    if (!闸.过) return 判;
    // 归位只留一张跟进卡：同一位给了两张以上，要点先并到一起
    if (跟进们.length > 1) {
      const 并 = [...new Set(跟进们.map((x) => String((x as { content?: string }).content ?? "").trim()).filter(Boolean))].join("\n").slice(0, 2000);
      出.卡们 = 出.卡们.filter((x) => x.kind !== "add_followup" || x === 跟进们[0]).map((x) => (x === 跟进们[0] ? ({ ...x, content: 并 } as Proposal) : x));
    }
    出.卡们 = 归位到定客户(出.卡们, { id: c.id, 名: c.name }, 文).卡们;
    const 卡 = 出.卡们.find((x) => x.kind === "add_followup")!;
    return { 状态: "要确认", 客户id: c.id, 卡id: 卡.id };
  } catch {
    return 判;
  }
}
