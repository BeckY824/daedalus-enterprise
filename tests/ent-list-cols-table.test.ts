/**
 * 列表默认显示列（1214A，T-0171 第 2 条）：目录、校验、挑哪一套（纯函数，不连库）。
 * 目录里的列键必须能在对应 View 源码里找到（防列改名后目录悬空）；DataList 的 页 键也必须还在。
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { 列表目录, 列表ids, 读列表默认列, 校验列表默认列, 选一套, 列表idOf页, 角色优先 } from "@/lib/enterprise/list-cols-table";

const 根 = path.resolve(__dirname, "..");
const 源: Record<string, string[]> = {
  customers: ["src/app/(app)/customers/CustomersView.tsx"],
  projects: ["src/app/(app)/projects/ProjectsView.tsx"],
  leads: ["src/app/(app)/projects/ProjectsView.tsx"],
  pool: ["src/app/(app)/pool/PoolView.tsx"],
  channels: ["src/app/(app)/channels/ChannelsView.tsx"],
};
const 读 = (id: string) => 源[id].map((f) => fs.readFileSync(path.join(根, f), "utf8")).join("\n");

describe("目录对得上源码", () => {
  it("五个列表都有目录和源码", () => {
    expect(列表ids.sort()).toEqual(["channels", "customers", "leads", "pool", "projects"]);
  });
  for (const id of 列表ids) {
    it(`${id}：每个列键在 View 源码里找得到，页键还在`, () => {
      const s = 读(id);
      const 缺 = 列表目录[id].列.filter((c) => !new RegExp(`["'\`]${c.键}["'\`]`).test(s)).map((c) => c.键);
      expect(缺).toEqual([]);
      for (const 页 of 列表目录[id].页) expect(s, 页).toMatch(new RegExp(`["'\`]${页}["'\`]`));
      expect(new Set(列表目录[id].列.map((c) => c.键)).size).toBe(列表目录[id].列.length);
    });
  }
  it("页键反查", () => {
    expect(列表idOf页("ent-leads-v2")).toBe("leads");
    expect(列表idOf页("ent-projects")).toBe("projects");
    expect(列表idOf页("pool")).toBe("pool");
    expect(列表idOf页("ent-projects-market")).toBe("projects"); // 市场身份看的项目页（ProjectsView 市场列）也认项目那一套
    expect(列表idOf页("不存在")).toBeUndefined();
  });
});

describe("项目 / 新线索目录差别（1215A-05b）", () => {
  it("新线索页没有「阶段」这列，目录里不列；项目页还有", () => {
    expect(列表目录.leads.列.map((c) => c.键)).not.toContain("phase");
    expect(列表目录.projects.列.map((c) => c.键)).toContain("phase");
    expect(校验列表默认列({ leads: { all: ["phase"] } })).toMatchObject({ ok: false, error: expect.stringContaining("phase") });
  });
  it("项目目录的说明写清市场身份那页的锁定列（阶段、进程、验证结果、负责人）", () => {
    for (const 字 of ["阶段", "进程", "验证结果", "负责人", "锁定"]) expect(列表目录.projects.说明).toContain(字);
    expect(列表目录.leads.说明).toBeUndefined();
  });
  it("市场项目页的锁定列写在 ProjectsView 源码里，和说明对得上", () => {
    const s = fs.readFileSync(path.join(根, "src/app/(app)/projects/ProjectsView.tsx"), "utf8");
    expect(s).toMatch(/市场锁定 = new Set\(\["name", "phase", "node", "verify", "owner"\]\)/);
  });
});

describe("校验：服务端写之前", () => {
  it("认识的：按目录顺序排好、去重", () => {
    const r = 校验列表默认列({ customers: { sales: ["lastFollowAt", "phone", "phone"], all: ["customerNo"] } });
    expect(r).toEqual({ ok: true, 配置: { customers: { sales: ["phone", "lastFollowAt"], all: ["customerNo"] } } });
  });
  it("不认识的列表 / 角色 / 列键整份拒绝，并说是哪一个", () => {
    expect(校验列表默认列({ nope: { all: ["a"] } })).toMatchObject({ ok: false, error: expect.stringContaining("nope") });
    expect(校验列表默认列({ customers: { 老板: ["phone"] } })).toMatchObject({ ok: false, error: expect.stringContaining("老板") });
    expect(校验列表默认列({ customers: { all: ["phone", "不存在的列"] } })).toMatchObject({ ok: false, error: expect.stringContaining("不存在的列") });
    expect(校验列表默认列({ customers: { all: "phone" } })).toMatchObject({ ok: false });
    expect(校验列表默认列(null)).toMatchObject({ ok: false });
    expect(校验列表默认列([])).toMatchObject({ ok: false });
  });
  it("空清单 = 这一套不存；全空 = 空配置", () => {
    expect(校验列表默认列({ customers: { all: [] } })).toEqual({ ok: true, 配置: {} });
    expect(校验列表默认列({})).toEqual({ ok: true, 配置: {} });
  });
  it("读库宽松：不认识的丢掉不报错", () => {
    expect(读列表默认列({ customers: { all: ["phone", "没了"], 乱: ["phone"] }, nope: { all: ["x"] } })).toEqual({ customers: { all: ["phone"] } });
    expect(读列表默认列("坏的")).toEqual({});
  });
});

describe("一人多个角色取哪套", () => {
  const 配置 = { customers: { all: ["customerNo"], sales: ["phone"], sales_mgr: ["level"], director: ["address"], marketing_mgr: ["website"], channel_ops: ["bizLine"] } };
  it("优先级：总管理 > 市场管理 > 销售管理 > 渠道运营 > 销售", () => {
    expect(角色优先.slice(0, 5)).toEqual(["director", "marketing_mgr", "sales_mgr", "channel_ops", "sales"]);
    expect(选一套(配置, "customers", ["sales", "sales_mgr", "channel_ops"])).toEqual(["level"]);
    expect(选一套(配置, "customers", ["sales", "channel_ops"])).toEqual(["bizLine"]);
    expect(选一套(配置, "customers", ["sales", "director", "marketing_mgr"])).toEqual(["address"]);
    expect(选一套(配置, "customers", ["sales"])).toEqual(["phone"]);
  });
  it("这个角色没设 → 全员那套；全员也没设 → null；没设角色的人按全员", () => {
    expect(选一套(配置, "customers", ["project_ops"])).toEqual(["customerNo"]);
    expect(选一套(配置, "customers", [])).toEqual(["customerNo"]);
    expect(选一套({ customers: { sales: ["phone"] } }, "customers", ["project_ops"])).toBeNull();
    expect(选一套(配置, "pool", ["sales"])).toBeNull();
    expect(选一套({}, "customers", ["sales"])).toBeNull();
  });
});
