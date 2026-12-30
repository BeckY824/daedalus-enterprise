/**
 * 飞书入站直写的回执（5.1）：各分支回给发送人的话、同一条只回一次、发送失败不影响写入、开关关不回。
 * 用假发送函数（不连飞书），模型与写入用注入替身。不写死日期。
 */
import "./helpers/ent-off"; // 照没开企业版写的
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";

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
vi.mock("next/headers", () => ({
  cookies: async () => {
    throw new Error("请求已结束");
  },
}));
vi.mock("@/lib/business", () => ({ getBusiness: async () => ({}) }));
let 取文字抛 = false;
vi.mock("@/packs/feishu/lib/feishu-extract", async (原) => {
  const m = await 原<typeof import("@/packs/feishu/lib/feishu-extract")>();
  return {
    ...m,
    事件取文字: (...a: Parameters<typeof m.事件取文字>) => {
      if (取文字抛) throw new Error("取文字炸了");
      return m.事件取文字(...a);
    },
  };
});
vi.mock("@/lib/agent/paste-autofill", () => ({
  粘贴直写后续: async () => ({}),
}));

import { 处理入站消息 } from "@/packs/feishu/lib/feishu-direct";
import { 清回执记录 } from "@/packs/feishu/lib/feishu-receipt";
import {
  回执已写入,
  回执待挑话,
  回执AI没跑完话,
  回执未绑成员话,
  回执标题,
  回执没取到文字话,
} from "@/packs/feishu/lib/feishu-receipt-text";
import {
  不支持文件话,
  过大话,
  编码不支持话,
  type 飞书接口,
} from "@/packs/feishu/lib/feishu-extract";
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
      externalMessageId: `r${++seq}`,
      senderExternalId: sender,
      rawContent,
      status: "pending",
    },
  });
const 建客户 = (name: string) =>
  prisma.customer.create({ data: { name, phone: "", salesOwnerId: 我 } });

type 发出 = { openId: string; 标题: string; 正文: string; 链接: string | null; uuid: string };
let 发们: 发出[] = [];
const 假发 = async (openId: string, m: Omit<发出, "openId">) => {
  发们.push({ openId, ...m });
};
const 写成功 = async (
  _u: unknown,
  c: Proposal,
): Promise<ApplyResult> => ({
  ok: true,
  message: "已记",
  撤销: {
    kind: "add_followup",
    customerId: (c as { customerId: string }).customerId,
    id: "fu_r",
  },
});
const 原链接 = process.env.ENT_PUBLIC_URL;

beforeEach(async () => {
  await resetDb();
  开关.clear();
  取文字抛 = false;
  发们 = [];
  清回执记录();
  开关.set("feishu-inbound", true);
  开关.set(直写功能键, true);
  delete process.env.ENT_PUBLIC_URL;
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
afterEach(() => {
  if (原链接 === undefined) delete process.env.ENT_PUBLIC_URL;
  else process.env.ENT_PUBLIC_URL = 原链接;
});
afterAll(async () => {
  await prisma.$disconnect();
});

describe("飞书入站回执：打码、开关、出错话术、不阻塞", () => {
  it("客户名夹号码（不在公海）→ 回执正文是打码后的", async () => {
    const c = await 建客户("星河13812345678贸易");
    const 行 = await 落(事件("text", { text: "星河13812345678贸易的王总说下周定报价" }));
    await 处理入站消息(行.id, {
      出卡: async () => ({ 卡们: [卡(c.id)] }),
      写卡: 写成功,
      回执发: 假发,
    });
    expect(发们).toHaveLength(1);
    expect(发们[0].正文).toContain("已记到");
    expect(发们[0].正文).not.toContain("13812345678");
    expect(发们[0].标题).not.toContain("13812345678");
  });

  it("先入队、再关直写开关、再执行 → 跳过，不写不回", async () => {
    const c = await 建客户("星河贸易有限公司");
    const 行 = await 落(事件("text", { text: "星河贸易有限公司报价" }));
    开关.set("feishu-inbound", false); // 入站能力仍开着（替身恒 true），只关直写
    const 写们: Proposal[] = [];
    const r = await 处理入站消息(行.id, {
      出卡: async () => ({ 卡们: [卡(c.id)] }),
      写卡: async (_u, k) => {
        写们.push(k);
        return 写成功(_u, k);
      },
      回执发: 假发,
    });
    expect(r.结果).toBe("跳过");
    expect(写们).toEqual([]);
    expect(发们).toEqual([]);
    const 库 = await prisma.inboundCommunicationIngest.findUnique({ where: { id: 行.id } });
    expect(库?.status).toBe("pending");
  });

  it("出错：出卡出错 → AI 没跑完；没取到文字 → 请重新转发", async () => {
    const 行1 = await 落(事件("text", { text: "星河贸易有限公司报价" }));
    await 处理入站消息(行1.id, {
      出卡: async () => {
        throw new Error("模型挂了");
      },
      回执发: 假发,
    });
    expect(发们.map((x) => x.正文)).toEqual([回执AI没跑完话]);

    发们 = [];
    取文字抛 = true;
    const 行2 = await 落(事件("text", { text: "x" }, "om_x"));
    await 处理入站消息(行2.id, { 回执发: 假发 });
    expect(发们.map((x) => x.正文)).toEqual([回执没取到文字话]);
    expect(发们[0].标题).toBe(回执标题);
  });

  it("出错且落 draft 的更新也失败 → 不回", async () => {
    const 行 = await 落(事件("text", { text: "星河贸易有限公司报价" }));
    const 真 = prisma.inboundCommunicationIngest.updateMany.bind(
      prisma.inboundCommunicationIngest,
    );
    let n = 0;
    const 探 = vi
      .spyOn(prisma.inboundCommunicationIngest, "updateMany")
      .mockImplementation(((a: never) =>
        ++n === 1 ? 真(a) : Promise.reject(new Error("库挂了"))) as never);
    try {
      await 处理入站消息(行.id, {
        出卡: async () => {
          throw new Error("模型挂了");
        },
        回执发: 假发,
      });
    } finally {
      探.mockRestore();
    }
    expect(发们).toEqual([]);
  });

  it("读成员抛错 → 不按待挑回", async () => {
    const 行 = await 落(事件("text", { text: "星河贸易有限公司报价" }));
    const 探 = vi
      .spyOn(prisma.user, "findFirst")
      .mockRejectedValue(new Error("库挂了"));
    try {
      await 处理入站消息(行.id, { 回执发: 假发 });
    } finally {
      探.mockRestore();
    }
    expect(发们).toEqual([]);
  });

  it("发送卡住不阻塞：回执发起后不等结果，处理入站消息照样返回", async () => {
    const c = await 建客户("星河贸易有限公司");
    const 行 = await 落(事件("text", { text: "星河贸易有限公司报价" }));
    const r = await 处理入站消息(行.id, {
      出卡: async () => ({ 卡们: [卡(c.id)] }),
      写卡: 写成功,
      回执发: () => new Promise(() => {}), // 永不返回
    });
    expect(r.结果).toBe("已写入");
  });
});

describe("飞书入站回执", () => {
  it("认出唯一并写成：回「已记到客户（项目）」，只发一次，发给发送人", async () => {
    const c = await 建客户("星河贸易有限公司");
    const 行 = await 落(事件("text", { text: "星河贸易有限公司的王总说下周定报价" }));
    const 依赖 = {
      出卡: async () => ({ 卡们: [卡(c.id)] }),
      写卡: 写成功,
      回执发: 假发,
    };
    await 处理入站消息(行.id, 依赖);
    await 处理入站消息(行.id, 依赖); // 重复触发
    expect(发们).toHaveLength(1);
    expect(发们[0]).toMatchObject({
      openId: 号我,
      标题: 回执标题,
      正文: 回执已写入("星河贸易有限公司", null),
      链接: null,
      uuid: expect.stringContaining(行.id),
    });
    expect(发们[0].正文).toBe(
      "已记到「星河贸易有限公司」的跟进。要撤销请到系统里该条跟进点撤销。",
    );
  });

  it("跟进挂了项目 → 回执带项目名（括号里）", async () => {
    const c = await 建客户("星河贸易有限公司");
    const 项目 = await prisma.project.create({
      data: { name: "二期扩容", customerId: c.id, ownerId: 我, creatorId: 我 },
    });
    const 行 = await 落(事件("text", { text: "星河贸易有限公司的王总说下周定报价" }));
    await 处理入站消息(行.id, {
      出卡: async () => ({ 卡们: [卡(c.id)] }),
      写卡: async (_u, k): Promise<ApplyResult> => {
        const f = await prisma.followUp.create({
          data: { type: "WECHAT", title: "", content: "x", customer: { connect: { id: c.id } }, owner: { connect: { id: 我 } } },
        });
        await prisma.followUpProject.create({
          data: { followUpId: f.id, projectId: 项目.id, node: "线索" },
        });
        return { ok: true, message: "已记", 撤销: { kind: "add_followup", customerId: (k as { customerId: string }).customerId, id: f.id } };
      },
      回执发: 假发,
    });
    expect(发们.map((x) => x.正文)).toEqual([
      "已记到「星河贸易有限公司」的跟进（二期扩容）。要撤销请到系统里该条跟进点撤销。",
    ]);
  });

  it("多候选 → 回待挑话；配了站点地址带「飞书消息」页链接，没配不带", async () => {
    const a = await 建客户("同名公司");
    await 建客户("同名公司");
    const 行 = await 落(事件("text", { text: "同名公司那边回复了" }));
    await 处理入站消息(行.id, {
      出卡: async () => ({ 卡们: [卡(a.id)] }),
      写卡: 写成功,
      回执发: 假发,
    });
    expect(发们).toHaveLength(1);
    expect(发们[0].正文).toBe(回执待挑话);
    expect(发们[0].链接).toBeNull();

    process.env.ENT_PUBLIC_URL = "https://crm.example.test/";
    const 行2 = await 落(事件("text", { text: "同名公司那边又回复了" }, "om_2"));
    await 处理入站消息(行2.id, {
      出卡: async () => ({ 卡们: [卡(a.id)] }),
      写卡: 写成功,
      回执发: 假发,
    });
    expect(发们).toHaveLength(2);
    expect(发们[1].链接).toBe("https://crm.example.test/feishu-inbox");
  });

  it("认不出客户 → 回待挑话", async () => {
    const c = await 建客户("星河贸易有限公司");
    const 行 = await 落(事件("text", { text: "今天天气不错，下午再聊" }));
    await 处理入站消息(行.id, {
      出卡: async () => ({ 卡们: [卡(c.id)] }),
      写卡: 写成功,
      回执发: 假发,
    });
    expect(发们.map((x) => x.正文)).toEqual([回执待挑话]);
  });

  it("出错（出卡抛错）→ 回「AI 没跑完，没有写入」", async () => {
    const 行 = await 落(事件("text", { text: "星河贸易有限公司报价" }));
    await 处理入站消息(行.id, {
      出卡: async () => {
        throw new Error("模型挂了");
      },
      回执发: 假发,
    });
    expect(发们.map((x) => x.正文)).toEqual([回执AI没跑完话]);
  });

  it("只读账号（写不了）→ 回真话（只能查看、没有写入）", async () => {
    const 行 = await 落(事件("text", { text: "星河贸易有限公司" }));
    await 处理入站消息(行.id, {
      出卡: async () => ({ 卡们: [], 写不了: "只读" }),
      回执发: 假发,
    });
    expect(发们.map((x) => x.正文)).toEqual(["你的账号只能查看，这条没有写入。"]);
  });

  it("写入没成功（无权限）→ 回「认出是…但没写入：原因」，不报已记", async () => {
    const c = await 建客户("星河贸易有限公司");
    const 行 = await 落(事件("text", { text: "星河贸易有限公司报价" }));
    await 处理入站消息(行.id, {
      出卡: async () => ({ 卡们: [卡(c.id)] }),
      写卡: async () => ({ ok: false, error: "你没有权限" }),
      回执发: 假发,
    });
    expect(发们.map((x) => x.正文)).toEqual(["认出是「星河贸易有限公司」，但没写入：你没有权限"]);
  });

  it("未绑成员 → 回未绑话，发给消息里的飞书号", async () => {
    const 行 = await 落(事件("text", { text: "星河贸易有限公司" }), 号别人);
    const r = await 处理入站消息(行.id, { 回执发: 假发 });
    expect(r.结果).toBe("未绑成员");
    expect(发们).toHaveLength(1);
    expect(发们[0]).toMatchObject({ openId: 号别人, 正文: 回执未绑成员话 });
  });

  it("不支持 / 过大 / 编码不支持 → 各回对应原因", async () => {
    const 案例: [string, unknown, 飞书接口["取资源"] | null, string][] = [
      ["file", { file_key: "f", file_name: "合同.pdf" }, null, 不支持文件话],
      ["file", { file_key: "f", file_name: "a.txt" }, async () => "过大", 过大话],
      [
        "file",
        { file_key: "f", file_name: "a.txt" },
        async () => new Uint8Array([0xc4, 0xe3, 0xba, 0xc3]),
        编码不支持话,
      ],
    ];
    let i = 0;
    for (const [类型, 内容, 取资源, 话] of 案例) {
      const 接口: 飞书接口 = {
        取消息: async () => [],
        取资源: 取资源 ?? (async () => null),
      };
      const 行 = await 落(事件(类型, 内容, `om_x${++i}`));
      await 处理入站消息(行.id, { 接口, 回执发: 假发 });
      // 230：txt 编码读不了时原件也留下，回执改说「没读出文字，原件已留下，请到飞书消息页挑客户写入」，不再叫人复制文字；其余两条没有原件，原话不变
      if (话 === 编码不支持话) expect(发们.at(-1)?.正文).toBe("没读出文字，原件已留下，请到「飞书消息」页挑客户写入。");
      else if (话 === 不支持文件话) expect(发们.at(-1)?.正文).toBe("没取下来，请再发一次"); // 230 第 4 条：没取下来的不说「类型不支持」
      else expect(发们.at(-1)?.正文).toBe(话);
    }
    expect(发们).toHaveLength(3);
  });

  it("发送失败只记日志，不影响落表和写入", async () => {
    const c = await 建客户("星河贸易有限公司");
    const 行 = await 落(事件("text", { text: "星河贸易有限公司的王总说下周定报价" }));
    const 警 = vi.spyOn(console, "warn").mockImplementation(() => {});
    const r = await 处理入站消息(行.id, {
      出卡: async () => ({ 卡们: [卡(c.id)] }),
      写卡: 写成功,
      回执发: async () => {
        throw new Error("飞书挂了");
      },
    });
    expect(r.结果).toBe("已写入");
    const 后 = await prisma.inboundCommunicationIngest.findUniqueOrThrow({
      where: { id: 行.id },
    });
    expect(后).toMatchObject({ status: "confirmed", followUpId: "fu_r" });
    expect(警).toHaveBeenCalled();
    警.mockRestore();
  });

  it("飞书直写开关关 → 不处理也不回", async () => {
    const c = await 建客户("星河贸易有限公司");
    const 行 = await 落(事件("text", { text: "星河贸易有限公司报价" }));
    开关.set("feishu-inbound", false);
    const r = await 处理入站消息(行.id, {
      出卡: async () => ({ 卡们: [卡(c.id)] }),
      写卡: 写成功,
      回执发: 假发,
    });
    expect(r.结果).toBe("跳过");
    expect(发们).toEqual([]);
  });
});
