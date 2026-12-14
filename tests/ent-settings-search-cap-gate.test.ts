/**
 * 设置搜索按开关实际生效过滤（1212A 第 3 列小修 2）：
 * 录音加精 / 话术库任一关着时，「录音加精确认人」那张卡不渲染，搜「加精」却还搜得到、点过去没内容；
 * 能力打分关着时权重 / 参与方那几项同理。做法不逐个写死：注册表的项带「需能力」，搜设置按「生效能力」过滤，
 * 设置页搜索和顶部全局搜索两处都走它。纯函数用例，不碰库、不用时钟。
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { 搜设置, 设置项们, 需能力键们 } from "@/lib/enterprise/settings-registry";
import { 全局设置命中 } from "@/lib/enterprise/settings-global-search";
import { 生效能力of } from "@/lib/enterprise/settings-effective-caps";
import { 能力表 } from "@/lib/capability-data";

const 全段 = new Set(设置项们.map((x) => x.段));
const 管理员 = { 可看: true, 只个人: false, 只读: false };
const ids = (r: { 项: { id: string } }[]) => r.map((x) => x.项.id);
const 话术 = 能力表.话术库;
const 加精 = 能力表.录音加精;
const 打分 = 能力表.能力打分;

describe("搜设置：按开关实际生效过滤", () => {
  it("两个开关都关：搜「加精」「确认人」搜不到「录音加精确认人」；开关本身（org.switch.*）仍搜得到", () => {
    for (const 词 of ["加精", "确认人", "录音加精确认人"]) {
      const r = ids(搜设置(词, 全段, { 企业版: true, 生效能力: new Set() }));
      expect(r, 词).not.toContain("business.star_confirmers");
    }
    expect(ids(搜设置("加精", 全段, { 企业版: true, 生效能力: new Set() }))).toContain("org.switch.recording_star");
  });
  it("只开一个也不出（话术库开、录音加精关；或反过来）；两个都开才出", () => {
    expect(ids(搜设置("加精", 全段, { 企业版: true, 生效能力: new Set([话术]) }))).not.toContain("business.star_confirmers");
    expect(ids(搜设置("加精", 全段, { 企业版: true, 生效能力: new Set([加精]) }))).not.toContain("business.star_confirmers");
    expect(ids(搜设置("加精", 全段, { 企业版: true, 生效能力: new Set([话术, 加精]) }))).toContain("business.star_confirmers");
  });
  it("不传生效能力 = 不按开关滤（老调用方行为不变）", () => {
    expect(ids(搜设置("加精", 全段, { 企业版: true }))).toContain("business.star_confirmers");
  });
  it("同类：能力打分关着，权重 / 参与方 / 按人几项和它们的按钮也不出；打分开关本身仍在；打开后都出", () => {
    const 关 = ids(搜设置("能力打分", 全段, { 企业版: true, 生效能力: new Set() }));
    expect(关).toContain("business.skill_score");
    const 隐 = ["business.skill_score_weights", "business.skill_score_person", "business.skill_score_parties", "business.act.skillscorecard1", "business.act.skillscorecard2", "business.act.skillscorecard3", "business.act.skillscorecard4"];
    const 全关 = ids(搜设置("权重", 全段, { 企业版: true, 生效能力: new Set() })).concat(ids(搜设置("上级评", 全段, { 企业版: true, 生效能力: new Set() })), ids(搜设置("放弃修改", 全段, { 企业版: true, 生效能力: new Set() })));
    for (const id of 隐) expect(全关, id).not.toContain(id);
    expect(ids(搜设置("权重", 全段, { 企业版: true, 生效能力: new Set([打分]) }))).toContain("business.skill_score_weights");
    expect(ids(搜设置("上级评", 全段, { 企业版: true, 生效能力: new Set([打分]) }))).toContain("business.skill_score_parties");
  });
  it("通用：每个带「需能力」的项，缺任一能力时按自己的名字搜不到、全齐时搜得到；需能力的值都是能力表里的键", () => {
    const 带 = 设置项们.filter((x) => x.需能力?.length);
    expect(带.length).toBeGreaterThanOrEqual(6);
    const 有效键 = new Set<string>(Object.values(能力表));
    for (const 项 of 带) {
      for (const k of 项.需能力!) expect(有效键.has(k), `${项.id} 的需能力 ${k}`).toBe(true);
      const 缺一个 = new Set(项.需能力!.slice(1));
      expect(ids(搜设置(项.名, 全段, { 企业版: true, 生效能力: 缺一个 })), `${项.id} 缺能力`).not.toContain(项.id);
      expect(ids(搜设置(项.名, 全段, { 企业版: true, 生效能力: new Set(项.需能力) })), `${项.id} 全齐`).toContain(项.id);
    }
    for (const k of 带.flatMap((x) => x.需能力!)) expect(需能力键们).toContain(k);
  });
  it("生效能力of：只返回开着的、且只问注册表用到的键", () => {
    const 问: string[] = [];
    const r = 生效能力of((k) => { 问.push(k); return k === 话术; });
    expect([...r]).toEqual([话术]);
    expect(new Set(问)).toEqual(new Set(需能力键们));
  });
});

describe("顶部全局搜索：同一套过滤", () => {
  it("两个开关关着：搜「加精」不出「录音加精确认人」；打开后出", () => {
    expect(全局设置命中("加精", 管理员, true, new Set()).map((h) => h.id)).not.toContain("business.star_confirmers");
    expect(全局设置命中("加精", 管理员, true, new Set([话术, 加精])).map((h) => h.id)).toContain("business.star_confirmers");
  });
});

describe("两处调用方都要传生效能力（源码守卫）", () => {
  const 读 = (p: string) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");
  it("SettingsView 的搜索、global-search 的设置组都带上", () => {
    expect(读("src/app/(app)/settings/SettingsView.tsx")).toMatch(/搜设置\([^\n]*生效能力/);
    expect(读("src/app/(app)/global-search.ts")).toMatch(/全局设置命中\([^\n]*生效能力of\(\)/);
    expect(读("src/app/(app)/settings/SettingsBody.tsx")).toMatch(/生效能力=\{[^}]*生效能力of\(\)/);
  });
});
