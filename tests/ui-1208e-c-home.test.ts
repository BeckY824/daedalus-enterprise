import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { 展示兜底, 是裸ID或JSON } from "@/lib/display-guard";
import { 待办话们, 要汇总 } from "@/app/(app)/dashboard/home-todo-text";

const 读 = (p: string) => fs.readFileSync(path.resolve(p), "utf8");
const 主题 = (projectId: string, 条数 = 2) => ({ 条数, 最早: { at: "2000-01-01T00:00:00.000Z", projectId, title: "某项目" } });
const 客户 = (projectId: string, 条数 = 1) => ({ 条数, 超时: 0, 最早: { projectId } }) as never;

describe("UI-1208e C 首页：展示层兜底", () => {
  it("裸 CUID、原始 JSON 显示「—」，正常文字原样", () => {
    expect(展示兜底("cm0abcdefghijklmnopqrstuv")).toBe("—");
    expect(展示兜底('{"a":1}')).toBe("—");
    expect(展示兜底("[1,2]")).toBe("—");
    expect(展示兜底("  ")).toBe("—");
    expect(展示兜底(null, "")).toBe("");
    expect(展示兜底("演示项目甲")).toBe("演示项目甲");
    expect(展示兜底("{不是 JSON}")).toBe("{不是 JSON}");
    expect(是裸ID或JSON("cm0abcdefghijklmnopqrstuv")).toBe(true);
    expect(是裸ID或JSON("cat")).toBe(false);
  });
  it("待回复主题 / 客户两个组件接了兜底，不改存储", () => {
    expect(读("src/packs/coach/ui/dashboard/CoachTopicTodo.tsx")).toContain("展示兜底(数据.最早.title");
    expect(读("src/app/(app)/dashboard/ReplyDueTodo.tsx")).toContain("展示兜底(早.name)");
  });
});

describe("UI-1208e C 首页：胶囊不重复", () => {
  it("待回复主题和待回复客户落在同一个项目上：合成一段话，不再两段", () => {
    const 话 = 待办话们(undefined, 主题("p1"), 客户("p1"));
    expect(话).toEqual(["待回复 主题 2 条 · 客户 1 条（同一项目）"]);
    expect(要汇总(undefined, 主题("p1"), 客户("p1"))).toBe(true);
  });
  it("不同项目各一段；只有一种不汇总", () => {
    expect(待办话们(undefined, 主题("p1"), 客户("p2"))).toEqual(["待回复主题 2 条", "待回复客户 1 条"]);
    expect(要汇总(undefined, 主题("p1"), undefined)).toBe(false);
    expect(待办话们(undefined, null, null)).toEqual([]);
  });
});

describe("UI-1208e C 首页：渠道运营快捷提问", () => {
  const 页 = 读("src/app/(app)/dashboard/page.tsx");
  it("渠运有自己一组，不带「回公海」，不含号码", () => {
    const 块 = 页.slice(页.indexOf("const 渠运示例"), 页.indexOf("const 管理员示例"));
    expect(块).toContain("这个月各渠道新增多少");
    expect(块).toContain("我分出去的线索跟进进度");
    expect(块).not.toContain("公海");
    expect(块).not.toMatch(/\d{5,}/);
    expect(页).toContain('有业务角色(user, await 权限组织(), "channel_ops") ? 渠运示例');
  });
});
