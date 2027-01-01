/**
 * T-1576：飞书里刚记完沟通，接着回一句「记错了，是某某」：不当新沟通记，只回一句怎么改。
 * 只认本人单聊里自己打的一条短文字（转发、图片、群里的不算），且 30 分钟内刚由飞书写进过一条；别的一律照旧。
 */
import { 读沟通原文 } from "@/lib/pack-read";
import { 包库 } from "@/lib/pack-db";
import { 分段查 } from "@/lib/sql-chunk";
import type { SessionUser } from "@/lib/auth";
import { 读卡片态, 待办还在话 } from "@/packs/feishu/lib/feishu-card-flow";
import { 撤销剩余们 } from "@/packs/feishu/lib/feishu-undo-window";
import { 卡片撤销窗口分钟 } from "@/lib/enterprise/follow-perm";
import { 读事件边信息 } from "@/packs/feishu/lib/feishu-reply-name";
import { 回执客户名 } from "@/packs/feishu/lib/feishu-receipt-names";
import { 回执, type 回执发送 } from "@/packs/feishu/lib/feishu-receipt";
import { 读自己打的字 } from "@/packs/feishu/lib/feishu-typed-text";

const prisma = 包库("飞书");

const 刚写毫秒 = 30 * 60_000;
const 最长 = 40;
/** 错了 / 不是这位 后面要断开（标点、结尾、「是…」「应该…」「刚才…」）才算：「搞错了型号」「不是这个客户的问题」是正经沟通 */
const 说记错 = /^(不好意思|抱歉)?[，,\s]*(刚才|刚刚)?(那条|这条|上一条)?[，,\s]*((记|搞|弄|选)错(了?(客户|人)了?|了)|不是(这|那)(位|家|个)?(客户)?)(?=$|[\s，,。.！!；;：:、~～]|是|应该|刚才|刚刚|那条|这条|上一条)/;

export const 像说记错 = (文: string): boolean => {
  const t = 文.trim();
  return [...t].length <= 最长 && 说记错.test(t);
};

/** 「记错了」后面还带着别的话：可能是正经沟通（「记错了，要的是 200 件」），说清这句没记、怎么记 */
function 没记这句(文: string): string {
  const 头 = 说记错.exec(文.trim())?.[0] ?? "";
  const 余 = 文.trim().slice(头.length).replace(/^[\s，,。.！!；;：:、~～]+|[\s，,。.！!；;：:、~～]+$/g, "");
  // 「是某某」多半在说对的客户，前半句已经叫重发了，只说没记、不再教怎么发；也可能是正经内容（「是下周三交货」），不能不说
  if (/^(应该)?是/.test(余)) return "。您刚发的这句没有记成沟通";
  return 余 ? `。您刚发的这句没有记成沟通，要记的话去掉开头的「${头.trim()}」再发一次` : "";
}

const 选列 = { id: true, status: true, customerId: true, followUpId: true, draftJson: true, updatedAt: true } as const;

/** 引用的是哪条入站行：引用我们发的卡（卡片消息号），或引用自己发的原话（那条的消息号）。只在本人的行里找 */
async function 引用的行(本行id: string, 发送人号: string, 引用: string) {
  const 们 = await prisma.inboundCommunicationIngest.findMany({
    where: { channel: "feishu", senderExternalId: 发送人号, id: { not: 本行id }, OR: [{ externalMessageId: 引用 }, { draftJson: { contains: 引用 } }] },
    orderBy: { updatedAt: "desc" },
    take: 5,
    select: { ...选列, externalMessageId: true },
  });
  return 们.find((r) => r.externalMessageId === 引用 || 读卡片态(r.draftJson)?.消息号 === 引用) ?? null;
}

/** 比刚写进去的那条更晚、还等着挑客户或确认的 */
async function 没处理的卡(本行id: string, 发送人号: string, 晚于: number): Promise<{ 有卡: boolean } | null> {
  const 们 = await prisma.inboundCommunicationIngest.findMany({
    where: { channel: "feishu", senderExternalId: 发送人号, status: "draft", followUpId: null, id: { not: 本行id }, updatedAt: { gt: new Date(晚于) } },
    orderBy: { updatedAt: "desc" },
    take: 20,
    select: { draftJson: true },
  });
  const 中 = 们.map((r) => 读卡片态(r.draftJson)).find((态) => !态?.终);
  return 中 === undefined ? null : { 有卡: !!中?.消息号 };
}

const 重发 = "把原话加上对的客户名重新发一次";

/** 是就落「已忽略」并回怎么改，返回 true；不适用返回 false。必须在发送人身份下调 */
export async function 挡记错(入: { 行: { id: string; senderExternalId: string; rawContent: string; attachmentRef: string | null }; 我: SessionUser; 现在: number; 发?: 回执发送 }): Promise<boolean> {
  const { 行, 我, 现在 } = 入;
  const 文 = 读自己打的字(行.rawContent, 行.attachmentRef);
  if (!文 || !像说记错(文)) return false;
  const { 会话, 引用 } = 读事件边信息(行.rawContent);
  if (会话 && 会话 !== "p2p") return false;
  // 隔天才挑客户的也算「刚写」，所以按写入时刻认，不按收到时刻；撤销过的那条沟通读不到了，按入站行最后一次改动算
  const 近 = await prisma.inboundCommunicationIngest.findMany({
    where: { channel: "feishu", senderExternalId: 行.senderExternalId, id: { not: 行.id }, status: { in: ["confirmed", "discarded"] }, followUpId: { not: null }, updatedAt: { gte: new Date(现在 - 刚写毫秒) } },
    orderBy: { updatedAt: "desc" },
    take: 20,
    select: 选列,
  });
  // 引用了某一条：只说那一条，多早都认；绝不拿最近那条顶替（会叫人撤掉记对的）
  const 引行 = 引用 ? await 引用的行(行.id, 行.senderExternalId, 引用) : null;
  const 们 = 引行?.followUpId && !近.some((r) => r.id === 引行.id) ? [...近, 引行] : 近;
  const 跟进 = new Map((await 分段查(们.map((r) => r.followUpId!), (段) => 读沟通原文("飞书").followUp.findMany({ where: { id: { in: 段 }, deletedAt: null }, select: { id: true, createdAt: true } }))).map((f) => [f.id, f.createdAt.getTime()]));
  const 写过们 = 们
    .map((r) => ({ r, 时: 跟进.get(r.followUpId!) ?? r.updatedAt.getTime(), 在: r.status === "confirmed" && 跟进.has(r.followUpId!) }))
    .filter((x) => 现在 - x.时 <= 刚写毫秒 || x.r.id === 引行?.id)
    .sort((a, b) => b.时 - a.时);
  const 刚 = (引行 && 写过们.find((x) => x.r.id === 引行.id)) ?? 写过们[0];
  const 引待挑 = 引行?.status === "draft" && !引行.followUpId ? { 有卡: !!读卡片态(引行.draftJson)?.消息号 } : null;
  if (!刚 && !引待挑) return false;
  // 没引用、而手上还有更晚的没处理的卡，说的多半是那张：不能叫人去撤记对的那条
  const 待挑 = 引用 || !刚 ? 引待挑 : await 没处理的卡(行.id, 行.senderExternalId, 刚.时);
  const 没认出 = !!引用 && !待挑 && 刚?.r.id !== 引行?.id;
  let 话 = `刚才那条已经撤销了，${重发}就行`;
  if (没认出) {
    话 = "没认出您引用的是哪一条，请到系统的飞书消息页找到那条再改";
  } else if (待挑) {
    话 = 待挑.有卡 ? "还有一张卡没处理，那条还没记进系统。请在那张卡上重新选客户" : "还有一条没处理，还没记进系统。请到系统的飞书消息页重新选客户";
  } else if (刚 && !刚.在 && 刚.r.status === "confirmed") {
    // 没撤销过、但本人读不到了（客户转走、或被别人删了）：不能说成已撤销，也不露客户名
    话 = "刚才那条您现在看不到了，可能客户已转走，请找销售管理核对，先不要重发";
  } else if (刚?.在) {
    const 态 = 读卡片态(刚.r.draftJson);
    const 名 = 刚.r.customerId ? await 回执客户名(刚.r.customerId).catch(() => "该客户") : "该客户";
    const 能撤 = (await 撤销剩余们(我, [刚.r], 现在)).has(刚.r.id);
    const 过时 = 现在 - 刚.时 > 卡片撤销窗口分钟 * 60_000;
    话 = `刚才那条记在「${名}」。` + (能撤
      ? `${态?.消息号 ? "在刚才那张卡上点「撤销这条跟进」" : "到系统的飞书消息页点「撤销」"}，再${重发}`
      // 本人 30 分钟内只能改内容、方式、时间，换不了客户（follow-perm 本人限时改 ③），所以指到销售管理
      : `${过时 ? `超过 ${卡片撤销窗口分钟} 分钟撤不了` : "它后来改动过，撤不了"}，请销售管理在系统里删掉，再${重发}`);
    const 待办 = 态 ? 待办还在话(态) : "";
    if (待办) 话 += `。${待办}`;
  }
  // 前半句可能已经带句号（待办还在话）
  const 尾 = 没记这句(文);
  话 = 尾 ? 话.replace(/。$/, "") + 尾 : 话;
  await prisma.inboundCommunicationIngest.updateMany({ where: { id: 行.id, status: "processing" }, data: { status: "discarded" } });
  await 回执(行.id, 行.senderExternalId, 话, { 发: 入.发 });
  return true;
}
