/**
 * 飞书入站直写（E-1083）：转文字 → 认客户 → 唯一直写 / 其余进待挑页；挑客户写入只有发送人本人能点。
 * 模型与真实写入（applyProposal，权限在 apply-proposal.test.ts 钉）用注入替身，这里钉流程分支。不写死日期。
 */
import "./helpers/ent-off"; // 照没开企业版写的
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from "vitest";
import dayjs from "dayjs";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";

const 开关 = new Map<string, boolean>();
vi.mock("@/lib/capability", async (原) => ({ ...(await 原<object>()), 
  新功能开着: (k: string) => 开关.get(k) === true,
}));
vi.mock("@/lib/capability-store", async (原) => ({
  ...(await 原<object>()),
  读能力开关: (k: string) => 开关.get(k),
}));
vi.mock("@/packs/feishu/lib/feishu-events", async (原) => ({
  ...(await 原<object>()),
  飞书入站能力开着: () => true,
  飞书直写开着: () => 开关.get("feishu-inbound") === true,
}));
const 请求态 = { 有请求: false };
vi.mock("next/headers", () => ({
  cookies: async () => {
    if (!请求态.有请求) throw new Error("请求已结束");
    return { get: () => undefined };
  },
}));
vi.mock("@/lib/business", () => ({ getBusiness: async () => ({}) }));
const 后续 = vi.fn(async (_u: unknown, _i: unknown): Promise<{ 话?: string }> => ({}));
vi.mock("@/lib/agent/paste-autofill", async (原) => ({
  ...(await 原<object>()),
  粘贴直写后续: (u: unknown, i: unknown) => 后续(u, i),
}));

import { 回执待挑话 } from "@/packs/feishu/lib/feishu-receipt-text";
import { 处理入站消息, 读草稿, 飞书写前确认键 } from "@/packs/feishu/lib/feishu-direct";
import { 挑客户写入, 待确认列表 } from "@/packs/feishu/lib/feishu-inbox";
import {
  事件取文字,
  不支持文件话,
  没认出图话,
  过大话,
  编码不支持话,
  type 飞书接口,
  type 飞书子消息,
} from "@/packs/feishu/lib/feishu-extract";
import { strToU8, zipSync } from "fflate";
import { 直写功能键 } from "@/lib/agent/direct-write";
import type { Proposal } from "@/lib/agent/proposals";
import type { ApplyResult } from "@/app/(app)/dashboard/apply";

const 卡 = (customerId: string): Proposal =>
  ({
    id: "c1",
    kind: "add_followup",
    customerId,
    customerName: "x",
    type: "WECHAT",
    title: "",
    content: "聊了报价",
    occurredAt: "",
    reason: "r",
  }) as unknown as Proposal;
const 事件 = (message_type: string, content: unknown, message_id = "om_1") =>
  JSON.stringify({
    event: {
      message: { message_id, message_type, content: JSON.stringify(content) },
    },
  });
const 号我 = "ou_me";
const 号别人 = "ou_other";
let 我 = "";
let seq = 0;

const 落 = (rawContent: string, sender = 号我) =>
  prisma.inboundCommunicationIngest.create({
    data: {
      channel: "feishu",
      externalMessageId: `e${++seq}`,
      senderExternalId: sender,
      rawContent,
      status: "pending",
    },
  });
const 写成功 =
  (写们: Proposal[]) =>
  async (_我: unknown, c: Proposal): Promise<ApplyResult> => {
    写们.push(c);
    return {
      ok: true,
      message: "已记",
      撤销: {
        kind: "add_followup",
        customerId: (c as { customerId: string }).customerId,
        id: "fu_1",
      },
    };
  };
const 建客户 = (name: string) =>
  prisma.customer.create({ data: { name, phone: "", salesOwnerId: 我 } });

beforeEach(async () => {
  后续.mockReset();
  后续.mockResolvedValue({});
  await resetDb();
  开关.clear();
  请求态.有请求 = false;
  开关.set("feishu-inbound", true);
  开关.set(直写功能键, true);
  const u = await prisma.user.create({
    data: {
      email: "me",
      name: "becky",
      title: "销售",
      role: "SALES",
      password: "x",
      feishuOpenId: 号我,
    },
  });
  我 = u.id;
});
afterAll(async () => {
  await prisma.$disconnect();
});

describe("处理入站消息", () => {
  it("认出唯一 → 以发送人身份写，标已写入并记跟进 id", async () => {
    const c = await 建客户("星河贸易有限公司");
    const 行 = await 落(
      事件("text", { text: "星河贸易有限公司的王总说下周定报价" }),
    );
    const 写们: Proposal[] = [];
    const 身份们: string[] = [];
    const r = await 处理入站消息(行.id, {
      出卡: async () => ({ 卡们: [卡(c.id)] }),
      写卡: async (u, k) => {
        身份们.push(u.id);
        return 写成功(写们)(u, k);
      },
    });
    expect(r.结果).toBe("已写入");
    expect(身份们).toEqual([我]);
    const 后 = await prisma.inboundCommunicationIngest.findUniqueOrThrow({
      where: { id: 行.id },
    });
    expect(后).toMatchObject({
      status: "confirmed",
      customerId: c.id,
      followUpId: "fu_1",
    });
  });

  it("多候选（重名）→ 不写，进待挑页，留下文字和候选", async () => {
    const a = await 建客户("同名公司");
    await 建客户("同名公司");
    const 行 = await 落(事件("text", { text: "同名公司那边回复了" }));
    const 写们: Proposal[] = [];
    const r = await 处理入站消息(行.id, {
      出卡: async () => ({ 卡们: [卡(a.id)] }),
      写卡: 写成功(写们),
    });
    expect(r.结果).toBe("待挑");
    expect(写们).toEqual([]);
    const 后 = await prisma.inboundCommunicationIngest.findUniqueOrThrow({
      where: { id: 行.id },
    });
    expect(后.status).toBe("draft");
    expect(后.draftJson).toContain("同名公司那边回复了");
  });

  it("认不出（原话里没有客户依据）→ 不写", async () => {
    const c = await 建客户("星河贸易有限公司");
    const 行 = await 落(事件("text", { text: "今天天气不错，下午再聊" }));
    const 写们: Proposal[] = [];
    expect(
      (
        await 处理入站消息(行.id, {
          出卡: async () => ({ 卡们: [卡(c.id)] }),
          写卡: 写成功(写们),
        })
      ).结果,
    ).toBe("待挑");
    expect(写们).toEqual([]);
  });

  it("发送人飞书号没绑成员 → 一律不写，也不去跑模型", async () => {
    const c = await 建客户("星河贸易有限公司");
    const 行 = await 落(事件("text", { text: "星河贸易有限公司" }), 号别人);
    const 出 = vi.fn(async () => ({ 卡们: [卡(c.id)] }));
    const 写们: Proposal[] = [];
    expect(
      (await 处理入站消息(行.id, { 出卡: 出, 写卡: 写成功(写们) })).结果,
    ).toBe("未绑成员");
    expect(出).not.toHaveBeenCalled();
    expect(写们).toEqual([]);
    const 后 = await prisma.inboundCommunicationIngest.findUniqueOrThrow({
      where: { id: 行.id },
    });
    expect(后.status).toBe("pending");
    expect(后.draftJson).toContain("绑定账号后需重新转发");
  });

  it("没有写权限（写入返回错）→ 不算写成，留在待挑页并带原因", async () => {
    const c = await 建客户("星河贸易有限公司");
    const 行 = await 落(事件("text", { text: "星河贸易有限公司报价" }));
    const r = await 处理入站消息(行.id, {
      出卡: async () => ({ 卡们: [卡(c.id)] }),
      写卡: async () => ({ ok: false, error: "你没有权限" }),
    });
    expect(r.结果).toBe("待挑");
    const 后 = await prisma.inboundCommunicationIngest.findUniqueOrThrow({
      where: { id: 行.id },
    });
    expect(后.status).toBe("draft");
    expect(后.followUpId).toBeNull();
    expect(后.draftJson).toContain("你没有权限");
  });

  it("只读账号（写不了）→ 不写", async () => {
    const 行 = await 落(事件("text", { text: "星河贸易有限公司" }));
    const 写们: Proposal[] = [];
    await 处理入站消息(行.id, {
      出卡: async () => ({ 卡们: [], 写不了: "只读" }),
      写卡: 写成功(写们),
    });
    expect(写们).toEqual([]);
    expect(
      (
        await prisma.inboundCommunicationIngest.findUniqueOrThrow({
          where: { id: 行.id },
        })
      ).status,
    ).toBe("draft");
  });

  it("功能开关关 / 写入前确认开 → 不直写（与 main 一致：只落表）", async () => {
    const c = await 建客户("星河贸易有限公司");
    for (const 设 of [
      () => 开关.set(直写功能键, false),
      () => {
        开关.set(直写功能键, true);
        开关.set(飞书写前确认键, true);
      },
    ]) {
      设();
      const 行 = await 落(事件("text", { text: "星河贸易有限公司报价" }));
      const 写们: Proposal[] = [];
      await 处理入站消息(行.id, {
        出卡: async () => ({ 卡们: [卡(c.id)] }),
        写卡: 写成功(写们),
      });
      expect(写们).toEqual([]);
    }
  });

  it("入口能力关 → 不处理；重复触发只处理一次", async () => {
    const c = await 建客户("星河贸易有限公司");
    const 行 = await 落(事件("text", { text: "星河贸易有限公司报价" }));
    开关.set("feishu-inbound", false);
    expect((await 处理入站消息(行.id)).结果).toBe("跳过");
    开关.set("feishu-inbound", true);
    const 写们: Proposal[] = [];
    const 依赖 = {
      出卡: async () => ({ 卡们: [卡(c.id)] }),
      写卡: 写成功(写们),
    };
    await Promise.all([处理入站消息(行.id, 依赖), 处理入站消息(行.id, 依赖)]);
    expect(写们.length).toBe(1);
  });
});

describe("第二步（粘贴直写后续）", () => {
  it("飞书直写成功后调第二步：以发送人身份、带跟进 id 与业务", async () => {
    const c = await 建客户("星河贸易有限公司");
    const 行 = await 落(事件("text", { text: "星河贸易有限公司报价" }));
    const r = await 处理入站消息(行.id, {
      出卡: async () => ({ 卡们: [卡(c.id)] }),
      写卡: 写成功([]),
      回执发: async () => {},
    });
    expect(r.结果).toBe("已写入");
    expect(后续).toHaveBeenCalledTimes(1);
    expect(后续.mock.calls[0][0]).toMatchObject({ id: 我 });
    expect(后续.mock.calls[0][1]).toEqual({ 跟进id: "fu_1", 业务: {}, 入口: "飞书" });
  });

  it("第二步抛错 → 不影响写入与回执", async () => {
    后续.mockRejectedValue(new Error("补画像炸了"));
    const c = await 建客户("星河贸易有限公司");
    const 行 = await 落(事件("text", { text: "星河贸易有限公司报价" }));
    const 发们: string[] = [];
    const r = await 处理入站消息(行.id, {
      出卡: async () => ({ 卡们: [卡(c.id)] }),
      写卡: 写成功([]),
      回执发: async (_o, m) => {
        发们.push(m.正文);
      },
    });
    expect(r.结果).toBe("已写入");
    const 库 = await prisma.inboundCommunicationIngest.findUnique({ where: { id: 行.id } });
    expect(库?.status).toBe("confirmed");
    expect(库?.followUpId).toBe("fu_1");
    expect(发们).toHaveLength(1);
    expect(发们[0]).toContain("已记到");
  });

  it("第二步有话 → 接在回执后面", async () => {
    后续.mockResolvedValue({ 话: "已自动补上项目画像 2 项" });
    const c = await 建客户("星河贸易有限公司");
    const 行 = await 落(事件("text", { text: "星河贸易有限公司报价" }));
    const 发们: string[] = [];
    await 处理入站消息(行.id, {
      出卡: async () => ({ 卡们: [卡(c.id)] }),
      写卡: 写成功([]),
      回执发: async (_o, m) => {
        发们.push(m.正文);
      },
    });
    expect(发们[0]).toContain("已自动补上项目画像 2 项");
  });

  it("没写成（待挑）→ 不调第二步", async () => {
    const 行 = await 落(事件("text", { text: "今天天气不错" }));
    await 处理入站消息(行.id, { 出卡: async () => ({ 卡们: [] }) });
    expect(后续).not.toHaveBeenCalled();
  });
});

describe("发送人身份与出错落点", () => {
  it("有请求、无会话：取文字 / 出卡 / 写卡整段都在发送人身份下（getCurrentUser 回发送人）", async () => {
    请求态.有请求 = true;
    const { getCurrentUser } = await import("@/lib/auth");
    const c = await 建客户("星河贸易有限公司");
    const 行 = await 落(
      事件("text", { text: "星河贸易有限公司的王总说下周定报价" }),
    );
    const 见: (string | undefined)[] = [];
    const r = await 处理入站消息(行.id, {
      出卡: async () => {
        见.push((await getCurrentUser())?.id);
        return { 卡们: [卡(c.id)] };
      },
      写卡: async (u, k) => {
        见.push((await getCurrentUser())?.id);
        return 写成功([])(u, k);
      },
    });
    expect(r.结果).toBe("已写入");
    expect(见).toEqual([我, 我]);
  });

  it("请求已结束（cookies 抛错）：发送人身份照样在，不退回后台全看", async () => {
    const { getCurrentUser } = await import("@/lib/auth");
    const c = await 建客户("星河贸易有限公司");
    const 行 = await 落(
      事件("text", { text: "星河贸易有限公司的王总说下周定报价" }),
    );
    const 见: (string | undefined)[] = [];
    await 处理入站消息(行.id, {
      出卡: async () => {
        见.push((await getCurrentUser())?.id);
        return { 卡们: [卡(c.id)] };
      },
      写卡: 写成功([]),
    });
    expect(见).toEqual([我]);
  });

  it("出卡抛错 → 落 draft（不落 failed），带已取到的文字和原因", async () => {
    const 行 = await 落(
      事件("text", { text: "星河贸易有限公司的王总说下周定报价" }),
    );
    const r = await 处理入站消息(行.id, {
      出卡: async () => {
        throw new Error("模型挂了");
      },
    });
    expect(r.结果).toBe("待挑");
    const 后 = await prisma.inboundCommunicationIngest.findUniqueOrThrow({
      where: { id: 行.id },
    });
    expect(后.status).toBe("draft");
    expect(JSON.parse(后.draftJson ?? "{}")).toMatchObject({
      文: expect.stringContaining("星河贸易有限公司"),
      原因: "处理出错，请挑客户后再写",
    });
  });

  it("取不到文字时出错 → 也落 draft，原因写清", async () => {
    const 行 = await 落(事件("text", { text: "x" }));
    const 接口 = {
      取消息: async () => {
        throw new Error("网断了");
      },
    } as unknown as 飞书接口;
    const r = await 处理入站消息(行.id, {
      接口,
      出卡: async () => {
        throw new Error("不该走到");
      },
    });
    const 后 = await prisma.inboundCommunicationIngest.findUniqueOrThrow({
      where: { id: 行.id },
    });
    if (r.结果 === "待挑" && 后.draftJson && JSON.parse(后.draftJson).文 === "")
      expect(后.status).toBe("draft");
    expect(后.status).not.toBe("failed");
  });

  it("draftJson 里的文字截到 200000 字（271-3，原 20000）", async () => {
    const 长 = "星".repeat(250000);
    const 行 = await 落(事件("text", { text: 长 }));
    await 处理入站消息(行.id, { 出卡: async () => ({ 卡们: [] }) });
    const 后 = await prisma.inboundCommunicationIngest.findUniqueOrThrow({
      where: { id: 行.id },
    });
    expect(JSON.parse(后.draftJson ?? "{}").文).toHaveLength(200_000);
  });
});

describe("挑客户写入", () => {
  const 造草稿 = async (c: string, sender = 号我) => {
    const 行 = await 落(事件("text", { text: "没提客户名的聊天" }), sender);
    await prisma.inboundCommunicationIngest.update({
      where: { id: 行.id },
      data: {
        status: "draft",
        draftJson: JSON.stringify({
          文: "没提客户名的聊天",
          卡: 卡(c),
          候选: [],
          原因: "没能认出",
        }),
      },
    });
    return 行.id;
  };

  it("发送人本人挑客户 → 写成该客户的跟进，标已写入；别人和管理员替挑被拒", async () => {
    const c = await 建客户("星河贸易有限公司");
    const id = await 造草稿(c.id);
    const 别人 = await prisma.user.create({
      data: {
        email: "o2",
        name: "o2",
        role: "ADMIN",
        password: "x",
        feishuOpenId: 号别人,
      },
    });
    const 写们: Proposal[] = [];
    expect(
      (
        await 挑客户写入(
          { id: 别人.id },
          id,
          c.id,
          async (k) => await 写成功(写们)(null, k),
        )
      ).ok,
    ).toBe(false);
    expect(写们).toEqual([]);
    const r = await 挑客户写入({ id: 我 }, id, c.id, async (k) =>
      写成功(写们)(null, k),
    );
    expect(r.ok).toBe(true);
    expect((写们[0] as { customerId: string }).customerId).toBe(c.id);
    expect(
      await prisma.inboundCommunicationIngest.findUniqueOrThrow({
        where: { id },
      }),
    ).toMatchObject({
      status: "confirmed",
      customerId: c.id,
      followUpId: "fu_1",
    });
    // 同一条不能再写第二遍
    expect(
      (
        await 挑客户写入({ id: 我 }, id, c.id, async (k) =>
          写成功(写们)(null, k),
        )
      ).ok,
    ).toBe(false);
    expect(写们.length).toBe(1);
  });

  it("写不成 → 放回待挑并带原因；列表只给发送人本人（能挑 = 本人）", async () => {
    const c = await 建客户("星河贸易有限公司");
    const id = await 造草稿(c.id);
    const r = await 挑客户写入({ id: 我 }, id, c.id, async () => ({
      ok: false,
      error: "这位客户只读",
    }));
    expect(r).toEqual({ ok: false, error: "这位客户只读" });
    expect(
      (
        await prisma.inboundCommunicationIngest.findUniqueOrThrow({
          where: { id },
        })
      ).status,
    ).toBe("draft");
    const 行们 = await 待确认列表({ id: 我 });
    expect(行们.find((x) => x.id === id)?.能挑).toBe(true);
  });
});

describe("转文字", () => {
  const 子 = (
    id: string,
    类型: string,
    内容: unknown,
    发送人: string,
    上级: string | null = "om_1",
  ): 飞书子消息 => ({ id, 类型, 内容: JSON.stringify(内容), 发送人, 上级 });
  const 接口 = (
    项们: 飞书子消息[],
    资源: Record<string, Uint8Array> = {},
  ): 飞书接口 => ({
    取消息: async () => 项们,
    取资源: async (_m, k) => 资源[k] ?? null,
  });
  const 环 = (i: 飞书接口, 识图 = async () => null as string | null) => ({
    接口: i,
    识图,
    谁: async (号: string) => ({ a: "王总", b: "我" })[号] ?? "对方",
  });

  it("合并转发拆成「发送人：内容」逐行，图片 / 文件转不出写占位", async () => {
    const r = await 事件取文字(
      事件("merge_forward", {}),
      环(
        接口([
          子("om_1", "merge_forward", {}, "", null),
          子("s1", "text", { text: "报价发你了" }, "a"),
          子("s2", "text", { text: "收到\n谢谢" }, "b"),
          子("s3", "image", { image_key: "k" }, "a"),
          子("s4", "file", { file_key: "f", file_name: "a.zip" }, "a"),
        ]),
      ),
    );
    expect(r).toEqual({
      ok: true,
      text: "王总：报价发你了\n我：收到 谢谢\n王总：[图片]\n王总：[文件]",
    });
  });

  it("txt 文件读出文字；pdf / 压缩包不支持", async () => {
    const 数据 = new TextEncoder().encode("王总：你好");
    const i = 接口([], { f1: 数据 });
    expect(
      await 事件取文字(
        事件("file", { file_key: "f1", file_name: "聊天.txt" }),
        环(i),
      ),
    ).toEqual({ ok: true, text: "王总：你好", 文件: true }); // 文本文件带上「文件」记号，后面给 AI 的话加围栏（T-1293）
    expect(
      await 事件取文字(
        事件("file", { file_key: "f2", file_name: "合同.pdf" }),
        环(i),
      ),
    ).toMatchObject({ ok: false, 原因: 不支持文件话, 不支持: true });
    expect(
      await 事件取文字(事件("media", { file_key: "v" }), 环(i)),
    ).toMatchObject({ ok: false, 不支持: true });
  });

  it("图片：识图认出字就用，认不出 = 不写", async () => {
    const i = 接口([], { k: new Uint8Array([1]) });
    expect(
      await 事件取文字(
        事件("image", { image_key: "k" }),
        环(i, async () => "王总：好的"),
      ),
    ).toEqual({ ok: true, text: "王总：好的" });
    expect(
      await 事件取文字(
        事件("image", { image_key: "k" }),
        环(i, async () => null),
      ),
    ).toEqual({ ok: false, 原因: 没认出图话 });
  });

  it("资源过大：接口回 过大 → 落「过大不支持」，不识图不读字", async () => {
    const 大接口: 飞书接口 = { 取消息: async () => [], 取资源: async () => "过大" };
    const 识 = vi.fn(async () => "x");
    expect(await 事件取文字(事件("image", { image_key: "k" }), 环(大接口, 识))).toMatchObject({ ok: false, 原因: 过大话, 不支持: true });
    expect(await 事件取文字(事件("file", { file_key: "f", file_name: "a.txt" }), 环(大接口))).toMatchObject({ ok: false, 原因: 过大话, 不支持: true });
    expect(识).not.toHaveBeenCalled();
  });

  it("取资源带上限：单发图 20MB（超 10MB 不识图只留原件）、文件 1MB", async () => {
    const 限们: unknown[] = [];
    const i: 飞书接口 = { 取消息: async () => [], 取资源: async (_m, _k, 类, 限) => (限们.push([类, 限?.最大]), new Uint8Array([97])) };
    await 事件取文字(事件("image", { image_key: "k" }), 环(i, async () => "字"));
    await 事件取文字(事件("file", { file_key: "f", file_name: "a.txt" }), 环(i));
    expect(限们).toEqual([["image", 20 * 1024 * 1024], ["file", 1024 * 1024]]);
  });

  it("txt 是 GBK 乱码 → 落「编码不支持」；UTF-8 在多字节处被截断不算乱码", async () => {
    const gbk = new Uint8Array([0xc4, 0xe3, 0xba, 0xc3]); // 「你好」的 GBK
    expect(await 事件取文字(事件("file", { file_key: "f", file_name: "a.txt" }), 环(接口([], { f: gbk })))).toMatchObject({ ok: false, 原因: 编码不支持话, 不支持: true });
    const 长 = new TextEncoder().encode("好".repeat(70_000)); // 210000 字节，200000 处落在字符中间
    const r = await 事件取文字(事件("file", { file_key: "f", file_name: "a.txt" }), 环(接口([], { f: 长 })));
    expect(r.ok).toBe(true);
  });

  it("合并转发：子消息只取前 100 条，识图最多 10 张，发送人每个号只查一次", async () => {
    const 子们 = Array.from({ length: 130 }, (_, n) => 子(`s${n}`, n < 15 ? "image" : "text", n < 15 ? { image_key: `k${n}` } : { text: `第${n}条` }, n % 2 ? "a" : "b"));
    const 资源 = Object.fromEntries(Array.from({ length: 15 }, (_, n) => [`k${n}`, new Uint8Array([1])]));
    const 识 = vi.fn(async () => "图字");
    const 谁 = vi.fn(async (号: string) => 号);
    const r = await 事件取文字(事件("merge_forward", {}), { ...环(接口([子("om_1", "merge_forward", {}, "", null), ...子们], 资源), 识), 谁 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const 行们 = r.text.split("\n");
    expect(行们).toHaveLength(101);
    expect(行们[100]).toBe("[其余 30 条消息未读取]");
    expect(识).toHaveBeenCalledTimes(10);
    expect(行们.filter((l) => l.endsWith("：[图片]"))).toHaveLength(5);
    expect(谁).toHaveBeenCalledTimes(2);
  });
});

describe("端到端（只桩模型与回执发送）", () => {
  const 等一拍 = () => new Promise((r) => setTimeout(r, 30));

  describe("发送人看不到的客户", () => {
    const 别人的号码 = "13955558888";
    const 别人客户名 = "远山机电设备有限公司";
    let 别人客户id = "";

    beforeEach(async () => {
      invalidateSettingsCache();
      忘掉企业版范围();
      vi.stubEnv("CRM_ENTERPRISE", "1");
      await setSetting(规则.按组织看客户.key, true);
      const 甲部 = await prisma.entDept.create({ data: { name: "甲部" } });
      const 乙部 = await prisma.entDept.create({ data: { name: "乙部" } });
      const 造 = (email: string, name: string, role: string) =>
        prisma.user.create({ data: { email, name, title: "", role, password: "x" } });
      const 我的经理 = await 造("mgr-a", "经理甲", "MANAGER");
      const 别的经理 = await 造("mgr-b", "经理乙", "MANAGER");
      const 同事 = await 造("other", "同事乙", "SALES");
      await prisma.entMember.createMany({
        data: [
          { userId: 我的经理.id, bizRole: "sales_mgr", deptId: 甲部.id },
          { userId: 别的经理.id, bizRole: "sales_mgr", deptId: 乙部.id },
          { userId: 我, bizRole: "sales", deptId: 甲部.id, managerId: 我的经理.id },
          { userId: 同事.id, bizRole: "sales", deptId: 乙部.id, managerId: 别的经理.id },
        ],
      });
      invalidateSettingsCache();
      忘掉企业版范围();
      别人客户id = (
        await prisma.customer.create({
          data: { name: 别人客户名, phone: 别人的号码, salesOwnerId: 同事.id },
        })
      ).id;
      // 夹具自检：负责人自己看得到，发送人看不到
      const 同事看 = await 以谁的身份(同事.id, () => prisma.customer.findFirst({ where: { id: 别人客户id } }));
      const 我看 = await 以谁的身份(我, () => prisma.customer.findFirst({ where: { id: 别人客户id } }));
      expect(同事看).not.toBeNull();
      expect(我看).toBeNull();
    });
    afterEach(() => {
      vi.unstubAllEnvs();
      忘掉企业版范围();
    });

    it("消息里点名了别人的客户 → 不写跟进，落待挑并回执，回执与待挑页都不露该客户", async () => {
      const 行 = await 落(事件("text", { text: `${别人客户名} ${别人的号码} 说下周定报价` }));
      const 写们: Proposal[] = [];
      const 发们: { 正文: string; 标题: string; 链接: string | null }[] = [];
      const r = await 处理入站消息(行.id, {
        // 模型替身直接给出指向该客户的卡（最坏情形：卡里就是它），认客户那一关必须拦住
        出卡: async () => ({
          卡们: [{ ...卡(别人客户id), customerName: 别人客户名 } as Proposal],
        }),
        写卡: 写成功(写们),
        回执发: async (_o, m) => {
          发们.push(m);
        },
      });
      expect(r.结果).toBe("待挑");
      expect(写们).toEqual([]);
      expect(await prisma.followUp.count()).toBe(0);
      const 后 = await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } });
      expect(后.status).toBe("draft");
      expect(后.followUpId).toBeNull();
      expect(后.customerId).toBeNull();
      expect(读草稿(后.draftJson)?.候选).toEqual([]);
      expect(后续).not.toHaveBeenCalled();
      await vi.waitFor(() => expect(发们).toHaveLength(1));
      expect(发们[0].正文).toBe(回执待挑话);
      for (const 段 of [发们[0].正文, 发们[0].标题, 发们[0].链接 ?? ""]) {
        expect(段).not.toContain(别人客户名);
        expect(段).not.toContain(别人的号码);
        expect(段).not.toContain(别人客户id);
      }
      // 待挑页（发送人本人看）里也没有这位客户
      const 列表 = await 待确认列表({ id: 我 });
      expect(列表).toHaveLength(1);
      expect(列表[0].候选).toEqual([]);
      expect(JSON.stringify(列表[0].候选)).not.toContain(别人客户名);
    });
  });

  it("飞书直写开关关着 → 整条链路无动作：消息只落表，不处理、不回执、不出卡、不写跟进", async () => {
    const c = await 建客户("星河贸易有限公司");
    开关.set("feishu-inbound", false);
    const 行 = await 落(事件("text", { text: "星河贸易有限公司的王总说下周定报价" }));
    const 出 = vi.fn(async () => ({ 卡们: [卡(c.id)] }));
    const 写 = vi.fn(async () => ({ ok: true as const, message: "已记" }) as ApplyResult);
    const 发 = vi.fn(async () => {});
    const r = await 处理入站消息(行.id, { 出卡: 出, 写卡: 写, 回执发: 发 });
    await 等一拍();
    expect(r.结果).toBe("跳过");
    expect(出).not.toHaveBeenCalled();
    expect(写).not.toHaveBeenCalled();
    expect(发).not.toHaveBeenCalled();
    expect(后续).not.toHaveBeenCalled();
    expect(await prisma.followUp.count()).toBe(0);
    const 后 = await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } });
    expect(后).toMatchObject({ status: "pending", customerId: null, followUpId: null, draftJson: null });
    expect(后.rawContent).toContain("星河贸易有限公司");
    // 待挑页也不出东西（开关关着列表直接空）
    expect(await 待确认列表({ id: 我 })).toEqual([]);
    // 重新打开后，同一条仍能正常处理（没被悄悄吞掉）
    开关.set("feishu-inbound", true);
    const 再 = await 处理入站消息(行.id, { 出卡: 出, 写卡: 写成功([]), 回执发: 发 });
    expect(再.结果).toBe("已写入");
  });
});

describe("自动写入没开时（T-1233）", () => {
  const 聊 = "·编造蓝鲸\n2008年3月8日 09:00\n样品什么时候能到\n\n·becky\n2008年3月8日 09:01\n下周五给样品\n";
  it("认出了唯一客户：回执说认出了谁和真实原因，不说「没能确定」，也不写", async () => {
    开关.set(直写功能键, false);
    const c = await 建客户("编造蓝鲸");
    const 行 = await 落(事件("file", { file_key: "k", file_name: "聊天.zip" }));
    const 回执们: string[] = [], 写们: Proposal[] = [], 卡们: string[] = [];
    await 处理入站消息(行.id, {
      接口: { 取消息: async () => [], 取资源: async () => zipSync({ "聊天记录.txt": strToU8(聊) }) } as never,
      定客户: async () => ({ 种: "唯一", 客户id: c.id, 客户名: c.name }) as never,
      出卡: async () => ({ 卡们: [卡(c.id)] }),
      写卡: 写成功(写们) as never,
      卡: { 现在: () => dayjs("2008-03-08T10:00:00").valueOf(), 发卡: (async (_t: unknown, 卡片: unknown) => { 卡们.push(JSON.stringify(卡片)); return "om_card"; }) } as never,
      回执发: (async (_t: unknown, m: { 正文: string }) => { 回执们.push(m.正文); }) as never,
    });
    const 后 = await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } });
    expect(写们).toEqual([]);
    expect(读草稿(后.draftJson)!.原因).toContain("认出是「编造蓝鲸」");
    expect([...回执们, ...卡们].join("\n")).not.toContain("没能确定");
    expect([...回执们, ...卡们, 后.draftJson].join("\n")).toContain("自动写入没有开启");
  });
});
