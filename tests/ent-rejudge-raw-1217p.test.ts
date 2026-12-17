/**
 * 1217p：改词表后全量重算，飞书来的沟通仍按原文判（E-1374 纪要变长变短都不改结果），AI「认真」结论翻不了按原文判的软无效；非飞书条照旧；原文批量读不 N+1。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 二期起键, 整词起键, 敷衍词键 } from "@/lib/enterprise/tri-state-quota";
import { 重算无效标记, 记无效标记 } from "@/lib/enterprise/meaningless-dup";
import { 指纹 } from "@/lib/enterprise/ai-judge";

describe("重算无效标记按飞书原文判", () => {
  let 乙 = "", 客户 = "";
  const 纪要 = "今天沟通了报价和交期，对方说下周回复，约了下周三再对一次样品";
  const 建 = async (content: string, 原文?: string, 带AI结论 = true) => {
    const f = await prisma.followUp.create({ data: { customerId: 客户, ownerId: 乙, type: "PHONE", title: "沟通", content, status: "已完成", occurredAt: new Date(0), createdAt: new Date(1000) } });
    if (原文 !== undefined) await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `m-${f.id}`, senderExternalId: "x", rawContent: "{}", status: "done", followUpId: f.id, draftJson: JSON.stringify({ 文: 原文, 总结: content }) } });
    if (带AI结论) await prisma.entFollowAiJudge.create({ data: { followUpId: f.id, status: "认真", hash: 指纹(content) } });
    return f.id;
  };
  const 无效行 = (id: string) => prisma.entFollowUpInvalid.findUnique({ where: { followUpId: id } });
  beforeEach(async () => {
    vi.stubEnv("CRM_ENTERPRISE", "1");
    await resetDb();
    invalidateSettingsCache();
    乙 = (await prisma.user.create({ data: { email: "乙", name: "乙", title: "", role: "SALES", password: "x" } })).id;
    客户 = (await prisma.customer.create({ data: { name: "客户甲", phone: "", salesOwnerId: 乙 } })).id;
    await setSetting(二期起键, new Date(0).toISOString());
    await setSetting(整词起键, new Date(0).toISOString());
    invalidateSettingsCache();
  });
  let 目录 = "";
  afterEach(() => { if (目录) rmSync(目录, { recursive: true, force: true }); 目录 = ""; });
  afterAll(async () => { await prisma.$disconnect(); });

  it("飞书条原文软无效、纪要像样、AI 认真：重算后仍无效；非飞书条 AI 认真仍有效", async () => {
    const 飞 = await 建(纪要, "好的 收到 谢谢");
    const 非 = await 建("好的收到谢谢");
    await setSetting(敷衍词键, ["好的", "收到", "谢谢", "新词"]);
    invalidateSettingsCache();
    await 重算无效标记(prisma);
    expect(await 无效行(飞)).not.toBeNull();
    expect(await 无效行(非)).toBeNull();
  });

  it("飞书条原文正常、纪要是敷衍：重算后有效（纪要变短不改结果）", async () => {
    const 飞 = await 建("好的收到谢谢", 纪要, false);
    await 重算无效标记(prisma);
    expect(await 无效行(飞)).toBeNull();
  });

  // 只挂附件「聊天原文.txt」、没有入站行：走读文件分支，文件真落在临时数据目录
  const 建附件条 = async (content: string, 文件字节: string | null) => {
    const id = await 建(content, undefined, false);
    const a = await prisma.attachment.create({ data: { followUpId: id, name: "聊天原文.txt", mime: "text/plain", size: 1, sha256: "x", tag: "聊天记录" } });
    目录 = mkdtempSync(join(tmpdir(), "rejudge-"));
    vi.stubEnv("CRM_DATA_DIR", 目录);
    if (文件字节 !== null) { mkdirSync(join(目录, "attachments")); writeFileSync(join(目录, "attachments", a.id), 文件字节); }
    return id;
  };

  it("只挂聊天原文.txt（无入站行）、原文敷衍、纪要像样：重算后仍无效", async () => {
    const 飞 = await 建附件条(纪要, "好的 收到 谢谢");
    await 重算无效标记(prisma);
    expect(await 无效行(飞)).not.toBeNull();
  });

  it("挂了聊天原文.txt 但文件读不到：按规则算有效（纪要像样有效；与保存路径 记无效标记 一致）", async () => {
    const 飞 = await 建附件条(纪要, null);
    await 重算无效标记(prisma);
    expect(await 无效行(飞)).toBeNull();
    await 记无效标记(prisma, 飞);
    expect(await 无效行(飞)).toBeNull();
  });
});
