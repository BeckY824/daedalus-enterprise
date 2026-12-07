/**
 * 客户列表补 7 个可选列（F-068）：联系人、业务线、行业、邮箱、微信、介绍人、归档档位。
 *   - 都在企业列定义里、都默认收着（老用户的列设置不受影响）；
 *   - 公海里的行邮箱 / 微信在服务端打公海码；
 *   - 主联系人姓名：多联系人取排第一的主联系人，没有联系人为空（列表写「—」）；介绍人只取已有客户的名字，不兜渠道名。
 */
import { it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { 成列表行 } from "@/app/(app)/customers/query";
import { 算可见列, 切换后存, 剔除不记住, 套不记住 } from "@/lib/list-select";
import { 主联系人姓名, 主联系人号码选 } from "@/lib/enterprise/primary-contact-phone";

beforeEach(() => { vi.stubEnv("CRM_ENTERPRISE", "1"); });

const 源 = readFileSync("src/app/(app)/customers/CustomersView.tsx", "utf8");
const 新列键 = ["contactName", "bizLine", "industry", "entEmail", "entWechat", "referrer", "archiveTier"];

it("7 个新列都在企业列定义里、默认收着、不和外贸列同名键冲突", () => {
  const 企业列段 = 源.slice(源.indexOf("const 企业列"), 源.indexOf("const 列表: 列<CustomerRow>[]"));
  for (const k of 新列键) expect(企业列段, k).toContain(`key: "${k}"`);
  expect(企业列段).toMatch(/\.\.\.列定义, 默认: false/);
  const 外贸段 = 源.slice(源.indexOf("const 外贸列"), 源.indexOf("const 企业列"));
  for (const k of ["entEmail", "entWechat", "contactName", "referrer"]) expect(外贸段).not.toContain(`key: "${k}"`);
  // 编号列（E-962）：不再常驻，可在「列」里勾，取消只管当次页面
  expect(源).toMatch(/key: "customerNo"[^\n]*不记住: true/);
  expect(源).not.toMatch(/key: "customerNo"[^\n]*常驻: true/);
});

it("主联系人姓名：多联系人取排第一的（主联系人优先已在查询排好）、没有联系人为空；查询带上 name", () => {
  expect(主联系人号码选.select.name).toBe(true);
  expect(主联系人号码选.take).toBe(1);
  expect(主联系人姓名([{ name: " 张三 ", phone: null }, { name: "李四", phone: null }])).toBe("张三");
  expect(主联系人姓名([])).toBe("");
  expect(主联系人姓名(undefined)).toBe("");
  expect(主联系人姓名([{ name: null, phone: "1" }])).toBe("");
});

const 行 = (pool: boolean) => ({
  id: "c1", name: "某客户", school: null, grade: null, major: "软件", followStatus: "", decisionStatus: "", custStatus: null,
  shortName: null, customerNo: 1, addrCountry: null, addrProvince: null, addrCity: null, addrDistrict: null, addrDetail: null,
  assignWay: null, customerType: null, customerAttr: null, expectedSignAt: null, expectedSignOn: null, lastFollowAt: null, remark: null,
  referrerCustomerId: "r1", bizLine: "内贸", archiveTier: "A1", channelId: "ch", touchpoint: null, salesOwnerId: "u", channelOwnerId: null,
  updatedAt: new Date(0), createdAt: new Date(0), salesOwner: { name: "销售" }, channelOwner: null, channel: { name: "某渠道" },
  referrerCustomer: { name: "介绍客户" }, attributionChannel: null, attributionCustomer: null, contracts: [], pool: pool ? { reason: "手动" } : null,
  extra: { email: "alice@example.com", wechat: "wxid_abcdef", country: null, whatsapp: null, source: null, level: null, website: null, alibabaId: null },
  contacts: [{ name: "王主管", phone: "13900001111", contactMethods: [] }],
}) as unknown as Parameters<typeof 成列表行>[0];

it("新列的值上了行：联系人、业务线、行业、介绍人（只取客户名）、归档档位；不顶 bizLine / archiveTier", () => {
  const r = 成列表行(行(false), (p) => p);
  expect(r).toMatchObject({ colContactName: "王主管", colBizLine: "内贸", colReferrerName: "介绍客户", colArchiveTier: "A1", major: "软件" });
  expect(r.extra).toMatchObject({ email: "alice@example.com", wechat: "wxid_abcdef" });
  expect(r).not.toHaveProperty("bizLine");
  expect(r).not.toHaveProperty("archiveTier");
});

it("介绍人没挂客户时为空，不兜渠道名；没联系人时联系人为空", () => {
  const x = 行(false) as unknown as { referrerCustomer: null; contacts: [] };
  x.referrerCustomer = null; x.contacts = [];
  const r = 成列表行(x as never, (p) => p);
  expect(r.colReferrerName).toBeNull();
  expect(r.colContactName).toBeNull();
  expect(r.referrerName).toBe("某渠道");
});

it("公海里的行：邮箱、微信在服务端打码，原值不出现", () => {
  const r = 成列表行(行(true), (p) => p);
  const 全 = JSON.stringify(r);
  expect(全).not.toContain("alice@example.com");
  expect(全).not.toContain("wxid_abcdef");
  expect(r.extra.email).not.toBe("alice@example.com");
  expect(r.extra.wechat).not.toBe("wxid_abcdef");
});

it("编号列（E-962）：取消勾选不进存储、重新算可见总在；其他列取消勾选照旧被记住", () => {
  const 可选 = [{ 键: "customerNo", 默认显示: true }, { 键: "phone", 默认显示: true }, { 键: "bizLine", 默认显示: false }];
  const 不记 = ["customerNo"];
  // 本次取消勾选编号：存的里不含它的任何记录
  const 存 = 剔除不记住(切换后存(["customerNo", "phone"], null, "customerNo", false), 不记);
  expect(存).not.toContain("-customerNo");
  expect(存).not.toContain("customerNo");
  // 老用户存储里本来没有 customerNo：读出来仍显示，本次隐藏才不在
  const 算 = 算可见列(可选.filter((c) => !不记.includes(c.键)), ["phone"]);
  expect(套不记住(算, 不记, new Set())).toContain("customerNo");
  expect(套不记住(算, 不记, new Set(["customerNo"]))).not.toContain("customerNo");
  // 存储里即使混进了编号的记录，重新算也总在
  expect(套不记住(["phone", "customerNo"], 不记, new Set())).toContain("customerNo");
  expect(套不记住(算可见列(可选, ["phone", "-customerNo"]), 不记, new Set())).toContain("customerNo");
  // 其他列取消勾选照旧记住
  expect(剔除不记住(切换后存(["phone", "customerNo"], null, "phone", false), 不记)).toEqual(["-phone"]);
  // 剔除只动不记住的列
  expect(剔除不记住(["phone", "-bizLine", "customerNo", "-customerNo"], 不记)).toEqual(["phone", "-bizLine"]);
});

it("DataList 接线：不记住的列进可选、切列不走存储", () => {
  const dl = readFileSync("src/components/DataList.tsx", "utf8");
  expect(dl).toMatch(/不记住键\.includes\(键\)/);
  expect(dl).toMatch(/存列\(剔除不记住\(/);
});
