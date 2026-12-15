/**
 * 5.3 沟通无感录入 · 多通道入站采集底座（迁移 20261205160000-inbound-communication-ingest）。
 *
 * - 阶段二已规划接入：feishu（飞书）、web_voice（网页语音）、mobile_voice（手机语音）
 * - 阶段三预留占位：wechat（个人微信）、whatsapp（WhatsApp）、oem_card（录音卡）
 * - 幂等写入：按 externalMessageId 先查后写，并发撞上唯一索引（P2002 / UNIQUE constraint）时兜底读回已有行
 */
import type { InboundCommunicationIngest } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 入站通道们, 是入站通道, 是入站状态, type 入站状态, type 入站通道, type 阶段二入站通道 } from "./inbound-constants";
export * from "./inbound-constants";

export type 入站写入参数 = {
  channel: 入站通道;
  externalMessageId: string;
  /** 换键之前落的行用的号（飞书收消息以前按 event_id 落）：查重时一起认 */
  旧外部号?: string;
  senderExternalId: string;
  rawContent: string;
  attachmentRef?: string | null;
  receivedAt?: Date;
  status?: 入站状态;
  customerId?: string | null;
  projectId?: string | null;
};

export type 入站写入结果 = {
  新建: boolean;
  记录: InboundCommunicationIngest;
};

const 是唯一冲突 = (e: unknown): boolean =>
  (e as { code?: string } | null)?.code === "P2002" ||
  /UNIQUE constraint failed/i.test(String((e as Error | null)?.message ?? e));

/**
 * 幂等写入一条入站采集记录：
 *   1. 先按 externalMessageId 查重，避免常规回调重试在日志里刷 prisma:error
 *   2. 多进程 / 并发同时通过查重时，靠 InboundCommunicationIngest_externalMessageId_key 唯一索引兜底，撞键读回首条
 */
export async function 落入站消息(p: 入站写入参数): Promise<入站写入结果> {
  if (!是入站通道(p.channel)) throw new Error(`不支持的入站通道：${String(p.channel)}`);
  const 外部id = p.externalMessageId.trim();
  if (!外部id) throw new Error("外部消息 id 不能为空");
  const 状态 = p.status ?? "pending";
  if (!是入站状态(状态)) throw new Error(`不支持的入站状态：${String(状态)}`);

  const 旧号 = p.旧外部号?.trim();
  const 已有 = await prisma.inboundCommunicationIngest.findFirst({
    where: { OR: [{ externalMessageId: 外部id }, { externalMessageId: 旧号 || 外部id }] },
  });
  if (已有) return { 新建: false, 记录: 已有 };

  try {
    const 记录 = await prisma.inboundCommunicationIngest.create({
      data: {
        channel: p.channel,
        externalMessageId: 外部id,
        senderExternalId: p.senderExternalId.trim(),
        rawContent: p.rawContent,
        attachmentRef: p.attachmentRef ?? null,
        ...(p.receivedAt ? { receivedAt: p.receivedAt } : {}),
        status: 状态,
        customerId: p.customerId ?? null,
        projectId: p.projectId ?? null,
      },
    });
    return { 新建: true, 记录 };
  } catch (e) {
    if (是唯一冲突(e)) {
      const 撞上 = await prisma.inboundCommunicationIngest.findUnique({
        where: { externalMessageId: 外部id },
      });
      if (撞上) return { 新建: false, 记录: 撞上 };
    }
    throw e;
  }
}
