/**
 * T-1214：旧链接不逐个改，靠转跳长期接住。代码里实际出现过的每一种老链接形状一条：过 proxy 转过去，
 * 路径落到客户页、参数一个不丢（只去掉老页的看法 vw，加上 view=projects）。
 * 团队版不转；企业版没开项目模式时老线索链接由客户页送回 /leads。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { proxy } from "@/proxy";
import { 老线索页去处, 老项目页去处 } from "@/lib/enterprise/project-view";
import { 名单链接, 漏斗链接 } from "@/packs/channels/lib/channel-stats";
import { 榜链接 } from "@/packs/channels/lib/channel-dash";
import { 带统计起算, 带汇总标 } from "@/lib/enterprise/stats-start-pure";
import { 带批次 } from "@/lib/project-core/import-batch";
import { 历史待补列表链接 } from "@/lib/project-core/import-history";
import { 代判列表链接 } from "@/lib/project/lead-verify-creator";
import { 待分配链接 } from "@/lib/enterprise/await-assign-core";
import { 列表种of, 回列表文字, 地址快照, 解析地址们, 记地址, 记滚动, 读滚动 } from "@/lib/list-return";

const 转到 = async (href: string) => {
  const r = await proxy(new NextRequest(new URL(href, "http://crm.example.test")));
  const loc = r.headers.get("location");
  return loc ? new URL(loc) : null;
};
const 参 = (u: URL) => [...u.searchParams].sort();

const 形状: [string, string][] = [
  ["左栏、返回项目", "/projects"],
  ["左栏线索", "/leads"],
  ["建项目", "/projects?new=1"],
  ["建线索", "/leads?new=1"],
  ["中文关键词 + 看法", `/projects?keyword=${encodeURIComponent("精密装备 & #2")}&vw=list`],
  ["在跟项目（复盘卡）", 带统计起算("/projects?open=1&stat=2", true)],
  ["汇总 + 批次", 带批次(带汇总标(带统计起算("/projects?ownerId=u%201", true)), "批次一")],
  ["快回收", "/projects?f=due-soon"],
  ["没沟通过", "/projects?f=no-follow"],
  ["按人", "/projects?ownerId=u1"],
  ["按人看线索", "/leads?ownerId=u1"],
  ["阶段", "/projects?phase=%E5%95%86%E6%9C%BA"],
  ["待认领（人员抽屉）", "/projects?pc=1&ownerId=u1"],
  ["历史待补", 历史待补列表链接],
  ["渠道名单", 名单链接("c1", "关联线索")],
  ["漏斗（id 列表）", 漏斗链接(["c1", "c2"], "订单")!],
  ["渠道榜", 榜链接("c1", { createdFrom: "F", createdTo: "T" }, "列表")],
  ["带 # 的代判提醒", 代判列表链接],
  ["待分配（老通知）", "/leads?f=await-assign"],
];

afterEach(() => vi.unstubAllEnvs());

describe("企业版：每种老链接形状都接得住", () => {
  beforeEach(() => vi.stubEnv("CRM_ENTERPRISE", "1"));
  it.each(形状)("%s", async (_名, href) => {
    const 原 = new URL(href, "http://crm.example.test");
    const u = (await 转到(href))!;
    expect(u.pathname).toBe("/customers");
    // 原地址的 # 由浏览器带过去：转跳地址自己不能带 #
    expect(u.hash).toBe("");
    const 要 = new URLSearchParams(原.searchParams);
    要.delete("vw");
    if (要.get("new") !== "1") {
      要.set("view", "projects");
      if (原.pathname === "/leads" && !要.has("phase")) 要.set("phase", "线索");
    }
    expect(参(u)).toEqual([...要].sort());
  });
});

describe("团队版：老地址不转，原页面照开", () => {
  it.each(["/projects", "/projects?new=1", "/leads?ownerId=u1", "/customers?view=projects&phase=%E7%BA%BF%E7%B4%A2"])("%s", async (href) => {
    vi.stubEnv("CRM_ENTERPRISE", "");
    const u = await 转到(href);
    // 没登录照常去登录页，但不能被改道到客户页
    expect(u?.pathname ?? "原地").not.toBe("/customers");
  });
});

describe("企业版没开项目模式：老线索页还到得了", () => {
  const 串 = (u: string) => Object.fromEntries(new URL(u, "http://x").searchParams) as Record<string, string>;
  it.each(["/leads", "/leads?keyword=%E5%BC%A0&status=NEW", 待分配链接])("%s 送回 /leads，再过 proxy 不会又被转走", async (href) => {
    vi.stubEnv("CRM_ENTERPRISE", "1");
    const 落 = 待分配链接 === href ? href : 老项目页去处("/leads", new URL(href, "http://x").searchParams)!;
    const 回 = 老线索页去处(串(落))!;
    expect(回.split("?")[0]).toBe("/leads");
    const 原 = 串(href);
    for (const k of ["keyword", "status", "f"]) if (原[k]) expect(串(回)[k]).toBe(原[k]);
    expect(await 转到(回).then((u) => u?.pathname)).not.toBe("/customers");
  });
  it("别的项目视图地址、普通客户列表不送", () => {
    expect(老线索页去处({ view: "projects" })).toBeNull();
    expect(老线索页去处({ view: "projects", phase: "商机" })).toBeNull();
    expect(老线索页去处({ phase: "线索" })).toBeNull();
  });
});

describe("返回认得出「项目」视图", () => {
  const 视图 = "/customers?view=projects&phase=%E5%95%86%E6%9C%BA&page=3";
  it("算项目列表、不冲掉客户列表记的地址；返回字写项目；滚动按项目记", () => {
    expect(列表种of(视图)).toBe("项目");
    expect(列表种of("/customers?view=out")).toBe("客户");
    expect(列表种of("/customers")).toBe("客户");
    记地址("客户", "/customers?keyword=a");
    记地址("项目", 视图);
    expect(解析地址们(地址快照())).toEqual({ 客户: "/customers?keyword=a", 项目: 视图, 最近: "项目" });
    expect(回列表文字("项目", 视图)).toBe("返回项目列表（第 3 页）");
    记滚动("项目", 视图, 640);
    expect(读滚动("项目")).toEqual({ href: 视图, y: 640 });
  });
});
