/**
 * 5.3 沟通无感录入 · 多通道入站采集底座（迁移 20261205160000-inbound-communication-ingest）。
 *
 * - 阶段二已规划接入：feishu（飞书）、web_voice（网页语音）、mobile_voice（手机语音）
 * - 阶段三预留占位：wechat（个人微信）、whatsapp（WhatsApp）、oem_card（录音卡）
 * - 幂等写入：按 externalMessageId 先查后写，并发撞上唯一索引（P2002 / UNIQUE constraint）时兜底读回已有行
 */
import type { InboundCommunicationIngest } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";

export const 阶段二入站通道们 = ["feishu", "web_voice", "mobile_voice"] as const;
export const 占位入站通道们 = ["wechat", "whatsapp", "oem_card"] as const;
export const 入站通道们 = [...阶段二入站通道们, ...占位入站通道们] as const;

export type 阶段二入站通道 = (typeof 阶段二入站通道们)[number];
export type 占位入站通道 = (typeof 占位入站通道们)[number];
export type 入站通道 = (typeof 入站通道们)[number];

export const 入站通道名: Record<入站通道, string> = {
  feishu: "飞书",
  web_voice: "网页语音",
  mobile_voice: "手机语音",
  wechat: "个人微信",
  whatsapp: "WhatsApp",
  oem_card: "录音卡",
};

export const 入站状态们 = ["pending", "processing", "draft", "confirmed", "discarded", "failed", "seen"] as const;
export type 入站状态 = (typeof 入站状态们)[number];

export const 入站状态名: Record<入站状态, string> = {
  pending: "待处理",
  processing: "处理中",
  draft: "待确认草稿",
  confirmed: "已确认写入",
  discarded: "已丢弃",
  failed: "处理失败",
  seen: "已看",
};

export const 是入站通道 = (v: unknown): v is 入站通道 =>
  typeof v === "string" && (入站通道们 as readonly string[]).includes(v);

export const 是已接入入站通道 = (v: unknown): v is 阶段二入站通道 =>
  typeof v === "string" && (阶段二入站通道们 as readonly string[]).includes(v);

export const 是入站状态 = (v: unknown): v is 入站状态 =>
  typeof v === "string" && (入站状态们 as readonly string[]).includes(v);

export type 入站写入参数 = {
  channel: 入站通道;
  externalMessageId: string;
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

  const 已有 = await prisma.inboundCommunicationIngest.findUnique({
    where: { externalMessageId: 外部id },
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
