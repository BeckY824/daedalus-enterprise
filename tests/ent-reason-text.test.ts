/** T-1041 底座：手填原因的字数、上限、切字、保留词、门槛读取、开关默认值，和 EntReasonClass 迁移可重复跑。例句都是编造的 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 核手填原因, 手填原因缺话, 原因门槛of, 原因来源们, 规整手填原因 } from "@/lib/enterprise/reason-text";
import { 原因填写开着, 读原因门槛 } from "@/lib/enterprise/reason-text-db";
import { 首条字数键, 首条词数键, 首条起键 } from "@/lib/enterprise/tri-state-quota";
import { 拆退回原因 } from "@/lib/enterprise/unified-pool";
import { 回收原因前缀 } from "@/lib/project-core/timeout";
import { 保留回收原因, 保留回收原因话, 已撤回收原因话 } from "@/lib/enterprise/dict-kinds";
import { 清能力缓存, 写能力开关, 载入能力开关 } from "@/lib/capability-store";
import { 现状放行新增, 能力表, 能力层级, 轻量预设 } from "@/lib/capability";
import { 新功能默认关 } from "@/lib/capability-data";

const 默认 = 原因门槛of(null);
const 过 = (s: string, 门槛 = 默认) => 手填原因缺话(s, 门槛, "判无效") === null;

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
});
afterEach(() => { vi.unstubAllEnvs(); 清能力缓存(); });

describe("字数（设计 6.1 第 12 条）", () => {
  it("10 个中文字或 5 个英文词才过，差几个说几个", () => {
    expect(过("一二三四五六七八九十")).toBe(true);
    expect(手填原因缺话("一二三四五六七八九", 默认, "判无效")).toBe("还差 1 个字");
    expect(过("they will not buy this")).toBe(true);
    expect(手填原因缺话("they will not buy", 默认, "判无效")).toBe("还差 1 个英文词");
    expect(手填原因缺话("", 默认, "判无效")).toBe("请写明原因，至少 10 个中文字或 5 个英文词");
  });
  it("标点、数字、链接不算字", () => {
    for (const s of ["，。！？；：、……，。！？；", "1234567890123", "https://example.com/a/b/c/d/e/f/g", "对方说不要 https://example.com/one/two/three/four"]) expect(过(s), s).toBe(false);
  });
  it("最多 200 字", () => {
    expect(过("好".repeat(200))).toBe(true);
    expect(手填原因缺话("好".repeat(201), 默认, "判无效")).toBe("最多 200 字，现在 201 字");
  });
  it("门槛：首条没启用时是 10 / 5，不退到 4 / 2；启用了照设置", async () => {
    await setSetting(首条字数键, 6);
    await setSetting(首条词数键, 3);
    invalidateSettingsCache();
    expect(await 读原因门槛()).toEqual({ 字: 10, 词: 5 });
    await setSetting(首条起键, new Date(0).toISOString());
    invalidateSettingsCache();
    expect(await 读原因门槛()).toEqual({ 字: 6, 词: 3 });
  });
});

describe("存前处理（第 13、14 条）", () => {
  it("正文带「回收原因：」「无效原因：」：一个字不删、换行保留，拆退回原因 不截断", () => {
    const 写 = "客户说回收原因：预算今年没批下来，\n无效原因:等明年再看";
    const r = 核手填原因(写, 默认, "客户退公海");
    expect(r).toEqual({ ok: true, 值: 写 });
    expect(拆退回原因(`${回收原因前缀}${(r as { 值: string }).值}`)).toBe(写);
    expect(规整手填原因("回收回收原因：原因：对方换了供应商")).toBe("回收回收原因：原因：对方换了供应商");
  });
  it("前缀不算字数：开头照抄的不算、不够照样拒", () => {
    expect(核手填原因("无效原因：回收原因：不要了", 默认, "判无效")).toEqual({ ok: false, error: "还差 7 个字" });
  });
  it("财务待办退回凭证拼的「其他原因：」不算字数：6 个字还差 4 个，9 个还差 1 个，10 个能交、原样存", () => {
    expect(核手填原因("其他原因：这张图看不清", 默认, "凭证退回")).toEqual({ ok: false, error: "还差 4 个字" });
    expect(核手填原因("其他原因：这张图看不清请重新", 默认, "凭证退回")).toEqual({ ok: false, error: "还差 1 个字" });
    expect(核手填原因("其他原因：这张图看不清请重新传", 默认, "凭证退回")).toEqual({ ok: true, 值: "其他原因：这张图看不清请重新传" });
  });
  it("「导入时没有负责人」整串：门槛调低也拒，带前缀、带空白也拒；只是句子里提到的照收", () => {
    const 低 = { 字: 1, 词: 1 };
    for (const 来源 of ["客户退公海", "项目退公海"] as const) {
      for (const s of [保留回收原因, ` ${保留回收原因}\n`, `${回收原因前缀}${保留回收原因}`]) {
        expect(核手填原因(s, 低, 来源), s).toEqual({ ok: false, error: 保留回收原因话 });
        expect(核手填原因(s, 默认, 来源).ok, s).toBe(false);
      }
      expect(核手填原因(`${保留回收原因}，后来一直没人跟`, 默认, 来源).ok).toBe(true);
    }
  });
  it("退公海写「客户主动终止……」当场拒；判无效不管这一条", () => {
    expect(核手填原因("客户主动终止了合作，先放回公海", 默认, "客户退公海")).toEqual({ ok: false, error: 已撤回收原因话 });
    expect(核手填原因("客户主动终止了合作，不用再跟", 默认, "判无效").ok).toBe(true);
  });
  it("不是字符串的一律当没写", () => {
    for (const v of [null, undefined, 3, {}, ["一二三四五六七八九十"]]) expect(核手填原因(v, 默认, "转让").ok).toBe(false);
  });
});

describe("开关和新表", () => {
  it("reason-write 三处登记、默认关，显式打开才开", async () => {
    const k = 能力表.原因填写;
    expect(k).toBe("reason-write");
    expect(现状放行新增).toContain(k);
    expect(新功能默认关).toContain(k);
    expect(能力层级(k)).toBe("增强");
    expect(轻量预设[k]).toBe(false);
    await 载入能力开关();
    expect(原因填写开着()).toBe(false);
    await 写能力开关(k, true);
    await 载入能力开关();
    expect(原因填写开着()).toBe(true);
  });
  it("迁移重复跑不报错、不留行；同一条东西只有一行", async () => {
    const sql = readFileSync("migrations/20261224100000-ent-reason-class.sql", "utf8").replace(/^--.*$/gm, "");
    expect(sql).not.toMatch(/\bINSERT\b|\bUPDATE\b|\bDROP\b|\bALTER\b/i);
    for (let i = 0; i < 2; i++) for (const s of sql.split(";").map((x) => x.trim()).filter(Boolean)) await raw.$executeRawUnsafe(s);
    expect(await raw.entReasonClass.count()).toBe(0);
    const 行 = { source: 原因来源们[1], sourceId: "p1", hash: "h" };
    expect(await raw.entReasonClass.create({ data: 行 })).toMatchObject({ status: "待归纳", category: null, tries: 0, triedAt: null });
    await expect(raw.entReasonClass.create({ data: 行 })).rejects.toThrow();
    await raw.entReasonClass.create({ data: { ...行, source: "转让" } });
  });
});
