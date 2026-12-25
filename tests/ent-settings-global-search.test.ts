import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { 全局设置命中, 设置可进栏 } from "@/lib/enterprise/settings-global-search";
import { 段别名 } from "@/lib/enterprise/settings-groups";
import { 只个人可见段, 设置项们, 说明关键词, 搜设置 } from "@/lib/enterprise/settings-registry";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 读组织 } from "@/lib/enterprise/org";
import { 设置范围of, type 设置范围 } from "@/lib/enterprise/settings-scope";

// 身份用真实 设置范围of 按业务角色算，不手写对象（手写的「只读管理员 可看=true」与真实相反）
const 角色们: Record<string, [string, string | null]> = {
  sales: ["sales", null], smgr: ["sales_mgr", null], adm: ["admin", null],
  linedir: ["director", "外贸"], mmgr: ["marketing_mgr", null], sys: ["director", null],
};
const 范围: Record<string, 设置范围> = {};
const 账号: Record<string, string> = {};
let 管理员: 设置范围, 只读管理员: 设置范围, 成员: 设置范围;
beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  for (const [k, [bizRole, line]] of Object.entries(角色们)) {
    const id = (await prisma.user.create({ data: { email: k, name: k, title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole, line } });
    账号[k] = id;
  }
  const org = await 读组织();
  for (const k of Object.keys(角色们)) 范围[k] = 设置范围of({ id: 账号[k], role: "SALES" }, org, true);
  管理员 = 范围.sys; 只读管理员 = 范围.adm; 成员 = 范围.sales;
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("E-1026 顶部全局搜索的「设置」一组", () => {
  it("T-0355 搜「项目」「公海」：按名字命中的项排在前，不被组名 / 节标题命中的挤出前 6", () => {
    for (const 词 of ["项目", "公海"]) {
      const 栏 = new Set(设置可进栏(管理员, true));
      const 名中 = 搜设置(词, 栏, { 企业版: true }).filter((h) => h.命中 === "名" && !h.项.id.includes(".act.")).length;
      const r = 全局设置命中(词, 管理员, true);
      for (const x of r.slice(0, Math.min(名中, 6))) expect(x.name.toLowerCase()).toContain(词);
    }
  });
  it("T-0355 组名不参与匹配：搜「我的」命中的项，词必须出在名、别名、说明、id 或段名里", () => {
    const 栏 = new Set(设置可进栏(管理员, true));
    for (const h of 搜设置("我的", 栏, { 企业版: true }).filter((x) => x.命中 === "说明")) {
      expect((h.项.newSection ?? "").split("›").slice(1).join("").includes("我的") || h.项.名.includes("我的") || h.项.别名.some((a) => a.includes("我的")) || h.项.说明.includes("我的") || h.项.id.includes("我的")).toBe(true);
    }
  });
  it("系统管理员搜客户类型：给 dict.custType，去处带栏和锚，点了落到下拉选项栏那一类", () => {
    const r = 全局设置命中("客户类型", 管理员, true);
    const h = r.find((x) => x.id === "dict.custType");
    expect(h).toBeTruthy();
    expect(h!.去).toBe("/settings?tab=dicts#dict.custType");
    expect(h!.附注).toContain("业务与 AI › 下拉选项");
  });

  it("每个字典类别都能在全局搜索里搜到", () => {
    for (const x of 设置项们.filter((y) => y.id.startsWith("dict."))) {
      expect(全局设置命中(x.名, 管理员, true).some((h) => h.id === x.id), x.id).toBe(true);
    }
  });

  it("按身份：成员搜不到后台栏（业务配置、成员、AI），只出个人那几栏", () => {
    expect(全局设置命中("客户类型", 成员, true)).toEqual([]);
    expect(全局设置命中("添加成员", 成员, true)).toEqual([]);
    expect(全局设置命中("本位币", 成员, true)).toEqual([]);
    const 栏 = new Set(设置可进栏(成员, true));
    for (const 栏k of 栏) expect(只个人可见段, 栏k).toContain(段别名[栏k] ?? 栏k);
    for (const 词 of ["密码", "快捷键", "名字", "放假"]) {
      const r = 全局设置命中(词, 成员, true);
      expect(r.length, 词).toBeGreaterThan(0);
      for (const h of r) expect(栏.has(new URL(h.去, "http://x").searchParams.get("tab") ?? ""), `${词} ${h.去}`).toBe(true);
    }
  });

  it("六种身份按真实 设置范围of：只有系统管理员有后台栏，其余五种只出个人栏", () => {
    expect(管理员.可看).toBe(true);
    for (const k of ["sales", "smgr", "adm", "linedir", "mmgr"]) {
      expect(范围[k].可看, k).toBe(false);
      expect(全局设置命中("本位币", 范围[k], true), k).toEqual([]);
      expect(设置可进栏(范围[k], true), k).not.toContain("business");
      expect(设置可进栏(范围[k], true), k).not.toContain("dicts");
    }
    expect(只读管理员.只读).toBe(true);
  });

  it("系统管理员只读时（设置范围 只读=true）附注标「只能看」；项目模式没开时不出项目模式栏", () => {
    expect(全局设置命中("本位币", { ...管理员, 只读: true }, true).find((h) => h.id === "business.currency")!.附注).toContain("只能看");
    expect(全局设置命中("本位币", 管理员, true).find((h) => h.id === "business.currency")!.附注).not.toContain("只能看");
    expect(设置可进栏(管理员, false)).not.toContain("project");
    expect(设置可进栏(管理员, true)).toContain("project");
  });

  it("每条结果的栏都在这个身份进得去的栏里；弹窗按钮（.act.）不进", () => {
    for (const 身份 of Object.values(范围)) {
      const 栏 = new Set(设置可进栏(身份, true));
      for (const 词 of ["客户", "选项", "回收", "上级", "角色", "密码"]) {
        for (const h of 全局设置命中(词, 身份, true)) {
          expect(栏.has(new URL(h.去, "http://x").searchParams.get("tab") ?? ""), `${词} ${h.去}`).toBe(true);
          expect(h.id).not.toContain(".act.");
        }
      }
    }
  });

  it("说明关键词只按标点和空白切，不按「的 / 时 / 是 / 和」单字切", () => {
    expect(说明关键词("多少天没动静自动进公海")).toEqual(["多少天没动静自动进公海"]);
    expect(说明关键词("改自己的显示名，选择或填写模型")).toEqual(["改自己的显示名", "选择或填写模型"]);
  });

  it("设置组结果按设置页栏顺序排：同一个词命中多栏时，先成员与部门、再功能开关、业务与 AI、数据与记录，最后我的（T-1106 栏顺序）", () => {
    const 组序 = (t: string) => ({ profile: 6, password: 6, keymap: 6, appearance: 6, perm: 6, rules: 6, switches: 1.5, members: 1, visibility: 1, editwho: 1, duties: 1, feishu: 1, lead: 2, project: 3, comm: 3, blockers: 3, recycle: 3, commission: 3, business: 4, dicts: 4, ai: 4, audit: 5 } as Record<string, number>)[t];
    for (const 词 of ["密码", "选项", "开关", "客户", "设置"]) {
      // T-0355：先按命中档次（名 > 别名 > 说明）、同档内才按栏顺序
      const 档 = new Map(搜设置(词, new Set(设置可进栏(管理员, true)), { 企业版: true }).map((x) => [x.项.id, x.命中]));
      const 档次 = (id: string) => ["名", "别名", "说明"].indexOf(档.get(id)!);
      const r = 全局设置命中(词, 管理员, true);
      const 栏们 = r.map((h) => new URL(h.去, "http://x").searchParams.get("tab")!);
      for (let i = 1; i < r.length; i++) {
        expect(档次(r[i - 1].id), `${词} 档次`).toBeLessThanOrEqual(档次(r[i].id));
        if (档次(r[i - 1].id) === 档次(r[i].id)) expect(组序(栏们[i - 1]), `${词} ${栏们.join()}`).toBeLessThanOrEqual(组序(栏们[i]));
      }
    }
  });

  it("接线：服务端动作用设置页同一个 设置范围of，CommandBar 多一组「设置」", () => {
    const g = fs.readFileSync(path.join(__dirname, "../src/app/(app)/global-search.ts"), "utf8");
    expect(g).toContain("设置范围of(me,");
    expect(g).toContain("全局设置命中(");
    const c = fs.readFileSync(path.join(__dirname, "../src/components/CommandBar.tsx"), "utf8");
    expect(c).toContain('组("设置", 数据.设置 ?? [])');
  });
});
