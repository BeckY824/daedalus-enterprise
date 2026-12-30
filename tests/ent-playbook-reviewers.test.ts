/** 设置里选打法审核人（T-0670）。不依赖日期；样本名编造 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import fs from "node:fs";

const 态 = vi.hoisted(() => ({ me: null as null | { id: string; role: string; name: string }, 开: true, 装: true, 视图: false }));
vi.mock("@/lib/auth", async (o) => ({ ...(await o<object>()), requireUser: async () => 态.me }));
vi.mock("@/lib/packs-off", async (o) => ({ ...(await o<object>()), 包没装: () => !态.装 }));
vi.mock("@/lib/enterprise/view-as", async (o) => ({ ...(await o<object>()), 正在切换视图: async () => 态.视图 }));
vi.mock("@/packs/coach/lib/playbook-gate", async (o) => ({ ...(await o<object>()), 打法开着: () => 态.开, 能写行业打法: async (人: { role: string }) => 人.role === "ADMIN" }));

import { defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { getSetting, setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 能审打法, 把关人键 } from "@/packs/coach/lib/playbook-gate";
import { 读打法审核人, 存打法审核人 } from "@/packs/coach/ui/settings/playbook-reviewers-actions";

const ids: Record<string, string> = {};
beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  Object.assign(态, { 开: true, 装: true, 视图: false });
  for (const [k, role, active] of [["管", "ADMIN", true], ["甲", "SALES", true], ["乙", "SALES", true], ["停", "SALES", false]] as const) {
    ids[k] = (await raw.user.create({ data: { email: `pr-${k}`, name: `样本${k}`, title: "", role, active, password: "x" } })).id;
  }
  态.me = { id: ids.管, role: "ADMIN", name: "样本管" };
});
const 库里 = () => getSetting<string[]>(把关人键);

describe("打法审核人设置", () => {
  it("系统管理员读得到：只列在职账号", async () => {
    const r = await 读打法审核人();
    expect(r?.名单).toEqual([]);
    expect(r?.账号们.map((x) => x.id).sort()).toEqual([ids.管, ids.甲, ids.乙].sort());
  });
  it("开关关着、没装教练包、不是系统管理员：读回 null，写拒", async () => {
    for (const 改 of [() => { 态.开 = false; }, () => { 态.装 = false; }, () => { 态.me = { id: ids.甲, role: "SALES", name: "样本甲" }; }]) {
      Object.assign(态, { 开: true, 装: true, me: { id: ids.管, role: "ADMIN", name: "样本管" } });
      改();
      expect(await 读打法审核人()).toBeNull();
      expect((await 存打法审核人([ids.甲], [])).ok).toBe(false);
    }
    expect(await 库里()).toBeNull();
  });
  it("保存：去重、只收在职账号、写日志；空数组也收", async () => {
    expect(await 存打法审核人([ids.甲, ids.甲, ids.停, "无此人"], [])).toEqual({ ok: true, 名单: [ids.甲] });
    expect(await 库里()).toEqual([ids.甲]);
    expect((await 存打法审核人([], [ids.甲])).ok).toBe(true);
    expect(await 库里()).toEqual([]);
    expect(await raw.auditLog.count({ where: { entity: "Setting", entityId: 把关人键 } })).toBe(2);
  });
  it("正在切换视图时拒", async () => {
    态.视图 = true;
    expect((await 存打法审核人([ids.甲], [])).ok).toBe(false);
    expect(await 库里()).toBeNull();
  });
  it("名单里有人停用：卡上不给，保存后去掉；停用的人不能审", async () => {
    await setSetting(把关人键, [ids.甲, ids.停]);
    expect((await 读打法审核人())?.名单).toEqual([ids.甲]);
    expect(await 能审打法({ id: ids.停, role: "SALES" })).toBe(false);
    await 存打法审核人([ids.甲, ids.乙], [ids.甲]);
    expect(await 库里()).toEqual([ids.甲, ids.乙]);
  });
  it("两人先后改：各自加的都在，不盖掉别人的", async () => {
    await setSetting(把关人键, [ids.乙]);
    expect((await 存打法审核人([ids.甲], [])).ok).toBe(true);
    expect((await 库里())?.slice().sort()).toEqual([ids.甲, ids.乙].sort());
  });
  it("两人同一刻保存：两边加的人都在库里", async () => {
    const 果 = await Promise.all([存打法审核人([ids.甲], []), 存打法审核人([ids.乙], [])]);
    expect(果.map((x) => x.ok)).toEqual([true, true]);
    expect((await 库里())?.slice().sort()).toEqual([ids.甲, ids.乙].sort());
  });
  it("界面：保存条、不能点的原因、data-testid、接在录音加精卡旁", () => {
    const 卡 = fs.readFileSync("src/packs/coach/ui/settings/PlaybookReviewersCard.tsx", "utf8");
    for (const 词 of ["DirtyMark", "CardSave", "WhyOff", "showSearch", 'data-testid="playbook-reviewers"', "playbook-reviewers-select", "playbook-reviewers-save"]) expect(卡).toContain(词);
    expect(fs.readFileSync("src/app/(app)/settings/SettingsView.tsx", "utf8")).toContain("<设置卡口.PlaybookReviewersCard />");
  });
});
