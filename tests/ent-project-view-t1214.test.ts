import { describe, expect, it } from "vitest";
import { 老项目页去处, 新建项目开关 } from "@/lib/enterprise/project-view";

const 去 = (path: string, q = "") => {
  const r = 老项目页去处(path, new URLSearchParams(q));
  return r === null ? null : { 路: r.split("?")[0], 参: Object.fromEntries(new URL(r, "http://x").searchParams) };
};

describe("T-1214 老项目页并进客户页", () => {
  it("/projects 带原参数转到项目视图", () => {
    expect(去("/projects", "f=no-follow&ownerId=u1")).toEqual({ 路: "/customers", 参: { view: "projects", f: "no-follow", ownerId: "u1" } });
  });
  it("/leads 加线索阶段；已带阶段的不改", () => {
    expect(去("/leads", "f=await-assign")).toEqual({ 路: "/customers", 参: { view: "projects", phase: "线索", f: "await-assign" } });
    expect(去("/leads", "phase=商机")?.参.phase).toBe("商机");
  });
  it("?new=1 落到客户页开「新建」，别的参数照带", () => {
    for (const p of ["/leads", "/projects"]) expect(去(p, "new=1&channelId=c")).toEqual({ 路: "/customers", 参: { new: "1", channelId: "c" } });
  });
  it("带中文、带好几个参数的老地址一个不丢；地址里不带 #（浏览器转跳时自己带着原来的 #）", () => {
    const r = 老项目页去处("/projects", new URLSearchParams({ keyword: "精密 & 装备#2", vw: "list", page: "3" }))!;
    expect(r).not.toContain("#");
    expect(Object.fromEntries(new URL(r, "http://x").searchParams)).toEqual({ view: "projects", keyword: "精密 & 装备#2", page: "3" });
  });
  it("详情、子页、公海老链接不转", () => {
    for (const p of ["/projects/p1", "/projects/handover", "/projects/attach", "/projects/cold", "/customers"]) expect(去(p)).toBeNull();
    expect(去("/projects", "pool=1")).toBeNull();
  });
  it("市场角色的项目开关默认开并锁住，其他人默认关", () => {
    expect(新建项目开关({ 企业: { 是市场: true } })).toBe("锁开");
    expect(新建项目开关({ 企业: {} })).toBe("关");
    expect(新建项目开关(null)).toBe("关");
  });
});
