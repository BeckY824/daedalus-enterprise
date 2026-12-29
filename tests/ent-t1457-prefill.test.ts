/** T-1457：粘贴聊天、拍名片填表的规则（只填空格、我方的号不填、客户名写单位） */
import { describe, expect, it } from "vitest";
import { 抽聊天, 填进稿, 填完话, 可能是另一个人, 撤名片, 记一笔, type 认出 } from "@/lib/enterprise/wizard-prefill";
import { 名片认出 } from "@/lib/enterprise/wizard-prefill-card";
import type { 字段 } from "@/lib/card-scan/parse";
import type { 稿 } from "@/app/(app)/projects/new/wizard-draft-type";

const 空稿 = (): 稿 => ({
  phone: "", 联系人: { name: "", position: "", phone: "", email: "", wechat: "" },
  客户: { name: "", school: "", remark: "" },
  项目: { name: "", ownerId: "", amount: null, currency: "CNY", remark: "" },
  跟进: { type: "", content: "", occurredAt: "" },
});
const 同事 = ["销售甲"];

describe("粘贴聊天", () => {
  it("抽出公司、电话、微信", () => {
    const r = 抽聊天("我们是编造公司的，电话 139 0000 0001，微信号：bianzao_01", 同事);
    expect(r).toMatchObject({ 公司: "编造公司", 微信: "bianzao_01", 电话们: [{ kind: "phone", value: "13900000001" }], 没认准: false });
  });
  it("微信同号、座机另算", () => {
    const r = 抽聊天("编造设备有限公司\n手机13900000001 微信同号\n座机 010-00000000", 同事);
    expect(r.公司).toBe("编造设备有限公司");
    expect(r.微信).toBe("13900000001");
    expect(r.电话们.map((x) => x.kind)).toEqual(["phone", "landline"]);
  });
  it("同事说的号不填", () => {
    const r = 抽聊天("销售甲 10:00\n我电话 13900000002\n客户乙 10:01\n好的", 同事);
    expect(r.电话们).toEqual([]);
    expect(填完话(r, [])).toBe("没认准，请自己填");
  });
  it("两个手机号分不清是谁的，不填", () => {
    const r = 抽聊天("13900000001\n13900000002", 同事);
    expect(r.电话们).toEqual([]);
    expect(r.没认准).toBe(true);
  });
  it("没有联系方式的话：说没认出，稿不动", () => {
    const r = 抽聊天("你们公司的报价收到了，下周再说", 同事);
    const d = { ...空稿(), phone: "13900000009" };
    const 出 = 填进稿(d, r, true);
    expect(出.稿).toEqual(d);
    expect(填完话(r, 出.已填)).toBe("没认出能填的");
  });
});

describe("只填空着的格", () => {
  const 认: 认出 = { 公司: "编造公司", 联系人: "王小明", 电话们: [{ kind: "phone", value: "13900000001" }, { kind: "phone", value: "13900000002" }], 微信: "bianzao_01" };
  it("两个电话：第一个进主号，其余和微信进更多号码", () => {
    const { 稿: d, 已填 } = 填进稿(空稿(), 认, true);
    expect(d).toMatchObject({ phone: "13900000001", 号码类型: "手机号", 客户: { name: "编造公司" }, 联系人: { name: "王小明" } });
    expect(d.更多号码).toEqual([{ kind: "phone", value: "13900000002" }, { kind: "wechat", value: "bianzao_01" }]);
    expect(已填).toEqual(["客户名称", "联系人", "电话", "微信"]);
    expect(填进稿(d, 认, true).已填).toEqual([]);
  });
  it("客户名已有字不覆盖", () => {
    const 原 = 空稿();
    原.客户.name = "原来的名字";
    const { 稿: d, 已填 } = 填进稿(原, 认, true);
    expect(d.客户.name).toBe("原来的名字");
    expect(已填).not.toContain("客户名称");
  });
  it("只认出电话只填电话", () => {
    const r: 认出 = { 电话们: [{ kind: "phone", value: "13900000001" }] };
    expect(填完话(r, 填进稿(空稿(), r, true).已填)).toBe("已填：电话，请核对");
  });
  it("像人名的不进客户名", () => {
    const { 稿: d } = 填进稿(空稿(), { 公司: "王小明", 电话们: [] }, true);
    expect(d.客户.name).toBe("");
    expect(d.联系人.name).toBe("王小明");
  });
  it("第一行选了微信类型：电话不塞进微信格", () => {
    const { 稿: d } = 填进稿({ ...空稿(), 号码类型: "微信" }, 认, true);
    expect(d.phone).toBe("bianzao_01");
    expect(d.更多号码?.map((x) => x.kind)).toEqual(["phone", "phone"]);
  });
});

describe("拍名片", () => {
  const 名片 = (x: Partial<字段>): 字段 => ({
    name: "", nameAlt: [], company: "", companyAlt: [], title: "", email: "", website: "", wechat: "", address: "",
    phones: [], 剩下: [], 待核: [], ...x,
  }) as 字段;
  const 号 = (e164: string, 类: 字段["phones"][number]["类"]) => ({ e164, 类, 核实: true, 原文: e164 });

  it("只认出电话：只填电话", () => {
    const r = 填进稿(空稿(), 名片认出(名片({ phones: [号("+8613900000001", "手机")] })), true);
    expect(r.稿.phone).toBe("13900000001");
    expect(r.已填).toEqual(["电话"]);
    expect(r.稿.客户.name).toBe("");
  });
  it("手机排第一、传真不要、其余进更多号码；邮箱不填", () => {
    const { 稿: d } = 填进稿(空稿(), 名片认出(名片({
      name: "王小明", company: "编造设备有限公司", email: "a@example.com",
      phones: [号("+861000000000", "座机"), 号("+861000000001", "传真"), 号("+8613900000001", "手机"), 号("+8613900000002", "手机")],
    })), true);
    expect(d.客户.name).toBe("编造设备有限公司");
    expect(d.联系人.name).toBe("王小明");
    expect(d.联系人.email).toBe("");
    expect(d.phone).toBe("13900000001");
    expect(d.更多号码).toEqual([{ kind: "phone", value: "13900000002" }, { kind: "landline", value: "+861000000000" }]);
  });
  it("只有 WhatsApp 号：不当手机号", () => {
    const { 稿: d } = 填进稿(空稿(), 名片认出(名片({ company: "编造公司", phones: [号("+8613900000003", "WhatsApp")] })), true);
    expect(d.phone).toBe("");
    expect(d.联系人.name).toBe("");
    expect(d.更多号码).toEqual([{ kind: "whatsapp", value: "13900000003" }]);
  });
});

describe("一张表单只收一个人的名片", () => {
  const 甲: 认出 = { 联系人: "编造甲", 电话们: [{ kind: "phone", value: "13900001234" }] };
  const 乙: 认出 = { 联系人: "编造乙", 电话们: [{ kind: "phone", value: "13900005678" }] };
  const 收 = (d: 稿, 认: 认出) => 记一笔(d, 填进稿(d, 认, true).稿, 认);
  const 改名 = (d: 稿, name: string): 稿 => ({ ...d, 联系人: { ...d.联系人, name } });

  it("收过甲、把姓名改成乙：再拍乙、再拍甲都先问；没改过名再拍甲照旧填", () => {
    const d = 收(空稿(), 甲);
    expect(可能是另一个人(d, 甲)).toBe(false);
    expect(可能是另一个人(改名(d, "编造乙"), 乙)).toBe(true);
    expect(可能是另一个人(改名(d, "编造乙"), 甲)).toBe(true);
    // 没收过名片、姓名是手填的：对得上就填
    expect(可能是另一个人(改名(空稿(), "编造乙"), 乙)).toBe(false);
  });

  it("换成乙：甲的号码不留，手填的姓名让给乙；新的一张没认出姓名就留着手填的", () => {
    for (const d of [改名(收(空稿(), 甲), "手填名"), 改名(空稿(), "手填名")]) {
      const 换后 = 收(撤名片(d, 乙), 乙);
      expect(换后.联系人.name).toBe("编造乙");
      expect(换后.phone).toBe("13900005678");
      expect(JSON.stringify(换后)).not.toContain("13900001234");
      expect(撤名片(d, { 电话们: 乙.电话们 }).联系人.name).toBe("手填名");
    }
  });

  it("粘贴甲的聊天也算甲的：先粘后拍、先拍后粘，换成乙都不留甲的微信；先粘甲再拍甲仍直接填", () => {
    const 聊: 认出 = { 微信: "jiawx123456", 电话们: [] };
    const 粘 = (d: 稿) => 记一笔(d, 填进稿(d, 聊, true).稿, 聊, "粘贴记");
    expect(可能是另一个人(粘(空稿()), 甲)).toBe(false);
    for (const d of [粘(收(空稿(), 甲)), 收(粘(空稿()), 甲)]) {
      expect(JSON.stringify([d.phone, d.更多号码, d.联系人])).toMatch(/13900001234.*jiawx123456|jiawx123456.*13900001234/);
      const 换后 = JSON.stringify(收(撤名片(d, 乙), 乙));
      expect(换后).not.toContain("jiawx123456");
      expect(换后).not.toContain("13900001234");
      expect(换后).toContain("13900005678");
    }
  });
});
