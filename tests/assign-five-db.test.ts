/**
 * T-0710：落值闸的库内部分（字典读五值名、是客户分配项收口、导入认值）。不写日历日期。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 分配方式五值名, 是客户分配项 } from "@/lib/enterprise/dict";
import { 五种分配方式 } from "@/lib/enterprise/assign-five";

beforeEach(async () => { await resetDb(); vi.stubEnv("CRM_ENTERPRISE", "1"); });
afterEach(() => vi.unstubAllEnvs());

describe("分配方式五值名：只认五个固定 id 现在的叫法，字典里多出来的第六项不算", () => {
  it("没建过字典行 → 默认五个；改名跟着改；停用的进 全部 不进 可选；第六项两边都没有", async () => {
    expect(await 分配方式五值名()).toEqual({ 可选: [...五种分配方式], 全部: [...五种分配方式] });
    await prisma.entDictItem.upsert({ where: { id: "dict-assign-0" }, update: { name: "指派", active: true }, create: { id: "dict-assign-0", kind: "assign", name: "指派", sort: 0 } });
    await prisma.entDictItem.upsert({ where: { id: "dict-assign-3" }, update: { active: false }, create: { id: "dict-assign-3", kind: "assign", name: "暂不分配", sort: 3, active: false } });
    await prisma.entDictItem.create({ data: { id: "dict-assign-x", kind: "assign", name: "自建一项", sort: 9 } });
    const r = await 分配方式五值名();
    expect(r.可选).toEqual(["指派", "自动分配", "公海捞取", "个人自持"]);
    expect(r.全部).toEqual(["指派", "自动分配", "公海捞取", "暂不分配", "个人自持"]);
    expect([...r.可选, ...r.全部]).not.toContain("自建一项");
  });
});

describe("是客户分配项：旧三值与自建的第六项不再放行（T-0304 过渡期结束，c2 旧值 0 条）", () => {
  it("五值认；旧三值 / 第六项 / 乱写都不认", async () => {
    await prisma.entDictItem.create({ data: { id: "dict-assign-x", kind: "assign", name: "自建一项", sort: 9 } });
    for (const v of 五种分配方式) expect(await 是客户分配项(v), v).toBe(true);
    for (const v of ["自持", "非自持", "公海领取", "出公海归您（含他人分配）", "自建一项", "乱写"]) expect(await 是客户分配项(v), v).toBe(false);
  });
});
