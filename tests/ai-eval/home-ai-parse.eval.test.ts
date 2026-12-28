/**
 * AI 评估集 1/3：首页 AI 解析（T-0087）。
 *
 * 录放夹具：「模型吐出的工具参数」是固定输入（全部编造：编造号码、编造公司名），不调真实大模型、不走网络；
 * 这里只测拿到模型参数之后的确定性后处理：buildProposal（收联系方式、号码不当名字、枚举 / 时间校验）和 missingFields（还差什么才能确认）。
 * 模型本身「会不会把原话拆对」无法确定性测，不在此集。
 * 不写日历日期、不读真实今天：日期一律按注入基准 + N 天推算。
 */
import { describe, expect, it } from "vitest";
import { 日串 } from "./时钟基准";
import { buildProposal, missingFields, 线索号码上限, 线索号码行, type Proposal } from "@/lib/agent/proposals";

const 业务 = {
  sources: ["转介绍", "官网注册", "其他"],
  fields: { school: "公司", grade: "职位", major: "行业" },
  grades: ["创始人 / 老板", "高管", "其他"],
};
const 客户 = { id: "c1", name: "编造客户" };
const 建 = (kind: Parameters<typeof buildProposal>[1], args: Record<string, unknown>) => buildProposal("p1", kind, 客户, args, 业务);
const 线索 = (args: Record<string, unknown>) => {
  const r = 建("add_lead", { reason: "用户要求新建线索", ...args });
  if (!r.ok) throw new Error(`本该成立却被拒：${r.error}`);
  const p = r.proposal;
  if (p.kind !== "add_lead") throw new Error("不是线索卡");
  return p as Extract<Proposal, { kind: "add_lead" }>;
};
const 拒 = (kind: Parameters<typeof buildProposal>[1], args: Record<string, unknown>) => {
  const r = 建(kind, args);
  if (r.ok) throw new Error("本该被拒却成立了");
  return r.error;
};

describe("首页 AI 解析评估：新线索（add_lead）", () => {
  it("01 完整一条：名称 + 联系人 + 手机", () => {
    const p = 线索({ name: "星河示例有限公司", contact: "示例甲", numbers: [{ type: "手机", value: "13800000001" }] });
    expect([p.name, p.contact]).toEqual(["星河示例有限公司", "示例甲"]);
    expect(p.联系方式).toEqual([{ kind: "phone", value: "13800000001" }]);
    expect(missingFields(p)).toEqual([]);
  });

  it("02 多号码：手机 + 微信 + 邮箱各成一行，顺序不变", () => {
    const p = 线索({ name: "示例乙公司", numbers: [{ type: "phone", value: "13800000002" }, { type: "wechat", value: "demo_wx_02" }, { type: "email", value: "a@example.test" }] });
    expect(p.联系方式).toEqual([{ kind: "phone", value: "13800000002" }, { kind: "wechat", value: "demo_wx_02" }, { kind: "email", value: "a@example.test" }]);
  });

  it("03 多号码：同类型两个手机都留（不去重不合并）", () => {
    const p = 线索({ name: "示例丙", numbers: [{ type: "phone", value: "13800000003" }, { type: "phone", value: "13800000004" }] });
    expect(p.联系方式?.map((x) => x.value)).toEqual(["13800000003", "13800000004"]);
  });

  it("04 外国号（+ 开头）：当手机留原样，不被截成国内号", () => {
    const p = 线索({ name: "Demo Trading Ltd", numbers: [{ type: "phone", value: "+4915100000005" }] });
    expect(p.联系方式).toEqual([{ kind: "phone", value: "+4915100000005" }]);
  });

  it("05 外国号 + WhatsApp 类型别名 → 记成手机", () => {
    const p = 线索({ name: "Demo Imports", numbers: [{ type: "WhatsApp", value: "+12025550106" }] });
    expect(p.联系方式).toEqual([{ kind: "phone", value: "+12025550106" }]);
  });

  it("06 无名字：只给了号码 → 名称、联系人留空，缺项 = 名称（让人在卡上补）", () => {
    const p = 线索({ numbers: [{ type: "phone", value: "13800000007" }] });
    expect([p.name, p.contact]).toEqual(["", ""]);
    expect(missingFields(p)).toEqual(["名称"]);
  });

  it("07 无名字：模型把手机号填进名称 → 当没填", () => {
    const p = 线索({ name: "13800000008", numbers: [{ type: "phone", value: "13800000008" }] });
    expect(p.name).toBe("");
    expect(missingFields(p)).toEqual(["名称"]);
  });

  it("08 无名字：名称写成带分隔符的号 → 当没填", () => {
    const p = 线索({ name: "138 0000 0009", numbers: [{ type: "phone", value: "13800000009" }] });
    expect(p.name).toBe("");
  });

  it("09 无名字：模型把邮箱填进名称 → 当没填", () => {
    const p = 线索({ name: "b@example.test", numbers: [{ type: "email", value: "b@example.test" }] });
    expect(p.name).toBe("");
  });

  it("10 无名字：模型把微信号填进名称（和卡上微信号相同，不分大小写）→ 当没填", () => {
    const p = 线索({ name: "Demo_WX_10", numbers: [{ type: "wechat", value: "demo_wx_10" }] });
    expect(p.name).toBe("");
  });

  it("11 联系人姓名填成号码 → 联系人当没填，名称照留", () => {
    const p = 线索({ name: "示例丁公司", contact: "13800000011", numbers: [{ type: "phone", value: "13800000011" }] });
    expect([p.name, p.contact]).toEqual(["示例丁公司", ""]);
  });

  it("12 只有备注：没名字没号码 → 缺名称；备注原样保留", () => {
    const p = 线索({ remark: "展会上递了名片，说下月再联系" });
    expect(p.remark).toBe("展会上递了名片，说下月再联系");
    expect(p.联系方式).toBeUndefined();
    expect(missingFields(p)).toEqual(["名称"]);
  });

  it("13 只有备注：备注超长只留前 2000 字", () => {
    expect(线索({ remark: "示".repeat(2500) }).remark.length).toBe(2000);
  });

  it("14 名称超长只留前 60 字", () => {
    expect(线索({ name: "编".repeat(100) }).name.length).toBe(60);
  });

  it("15 老格子（phone + whatsapp）没有联系方式数组 → 算号码行时电话、WhatsApp 都当手机", () => {
    const p = 线索({ name: "示例戊", phone: "13800000015", whatsapp: "+4915100000015" });
    expect(线索号码行(p)).toEqual([{ kind: "phone", value: "13800000015" }, { kind: "phone", value: "+4915100000015" }]);
  });

  it("16 空号码行被丢掉，不产生空联系方式", () => {
    const p = 线索({ name: "示例己", numbers: [{ type: "phone", value: "" }, { type: "phone", value: "13800000016" }] });
    expect(p.联系方式).toEqual([{ kind: "phone", value: "13800000016" }]);
  });

  it("17 号码类型不认得（Telegram）→ 拒，让模型重说", () => {
    expect(拒("add_lead", { reason: "x", name: "示例庚", numbers: [{ type: "Telegram", value: "@demo" }] })).toMatch(/不认得/);
  });

  it("18 numbers 不是数组 → 拒", () => {
    expect(拒("add_lead", { reason: "x", name: "示例辛", numbers: "13800000018" })).toMatch(/数组/);
  });

  it(`19 联系方式超过上限（${线索号码上限}）→ 拒`, () => {
    const numbers = Array.from({ length: 线索号码上限 + 1 }, (_, i) => ({ type: "phone", value: `1380000${String(i).padStart(4, "0")}` }));
    expect(拒("add_lead", { reason: "x", name: "示例壬", numbers })).toMatch(/最多/);
  });

  it("20 没给 reason → 拒（任何卡都要说明理由）", () => {
    expect(拒("add_lead", { name: "示例癸" })).toMatch(/reason/);
  });

  it("21 状态不合法 → 拒", () => {
    expect(拒("add_lead", { reason: "x", name: "示例子", status: "火星状态" })).toMatch(/status/);
  });

  it("22 来源：没给 → 其他；列表外照收；列表内原样", () => {
    expect(线索({ name: "a1" }).source).toBe("其他");
    expect(线索({ name: "a2", source: "朋友圈广告" }).source).toBe("朋友圈广告");
    expect(线索({ name: "a3", source: "转介绍" }).source).toBe("转介绍");
  });

  it("23 下一步时间：只给日期补 08:30；解析不了 → 拒", () => {
    const 日 = 日串(3);
    expect(线索({ name: "n1", nextAt: 日 }).nextAt).toBe(`${日} 08:30`);
    expect(拒("add_lead", { reason: "x", name: "n2", nextAt: "下周某天" })).toMatch(/nextAt/);
  });

  it("24 待确认格：只留认得的格子，去重；有待确认就不能确认", () => {
    const p = 线索({ name: "示例丑", 待确认: ["phone", "phone", "不存在的格", 5] });
    expect(p.待确认).toEqual(["phone"]);
    expect(missingFields(p)).toEqual(["确认「电话」"]);
  });
});

describe("首页 AI 解析评估：其它卡的后处理", () => {
  it("25 改状态：不合法的状态拒", () => {
    expect(拒("set_status", { reason: "x", to: "已飞升" })).toMatch(/不是合法状态/);
  });

  it("26 补跟进：类型不认得拒；时间解析不了拒；不给时间补「现在」", () => {
    expect(拒("add_followup", { reason: "x", type: "托梦沟通", content: "聊了" })).toMatch(/type/);
    expect(拒("add_followup", { reason: "x", type: "电话沟通", occurredAt: "昨天晚上", content: "聊了" })).toMatch(/occurredAt/);
    const r = 建("add_followup", { reason: "x", type: "电话沟通", content: "聊了报价" });
    expect(r.ok && r.proposal.kind === "add_followup" && r.proposal.occurredAt).toBeTruthy();
  });

  it("27 补跟进：沟通内容为空 → 缺「沟通内容」", () => {
    const r = 建("add_followup", { reason: "x", type: "电话沟通", content: "   " });
    expect(r.ok && missingFields(r.proposal)).toEqual(["沟通内容"]);
  });

  it("28 改资料：不存在的字段拒；空 changes 拒", () => {
    expect(拒("update_customer", { reason: "x", changes: { 火星字段: "1" } })).toMatch(/没有「火星字段」/);
    expect(拒("update_customer", { reason: "x", changes: {} })).toMatch(/空的/);
  });
});
