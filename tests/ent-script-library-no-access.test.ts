/**
 * 话术库开关开着、没权限的人直开地址（1214A sharefix）：说清「没有话术库的权限、找系统管理员在『谁能用话术库』里加上」+ 回首页入口，
 * 不再是通用 404「没有找到这条记录」。开关关着 = 404 不变。页面是服务端组件，这里看渲染出的说明页 + 页面源码的分支。
 */
import "./helpers/ent-off"; // 照没开企业版写的
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import React from "react";
import NoScriptAccess from "@/packs/coach/ui/script-library/NoScriptAccess";

const 页 = fs.readFileSync(path.resolve(__dirname, "../src/app/(app)/script-library/page.tsx"), "utf8");

describe("话术库没权限直开", () => {
  it("说明页写清原因、去哪里加、给回首页入口，不含「没有找到这条记录」", () => {
    const html = renderToStaticMarkup(React.createElement(NoScriptAccess));
    expect(html).toContain("你没有话术库的权限");
    expect(html).toContain("找系统管理员在「谁能用话术库」里加上");
    expect(html).toContain('href="/dashboard"');
    expect(html).not.toContain("没有找到这条记录");
  });
  it("页面：没权限分支返回说明页；开关关着说「还没打开」", () => {
    expect(页).toMatch(/if \(!进库 && !只待确认 && !打法页\) return <NoScriptAccess \/>;/);
    expect(页).toMatch(/if \(!新功能开着\(能力表\.话术库\)\) return <NoAccessPage 类型="未打开" \/>;/);
    expect(页).not.toMatch(/if \(!进库 && !只待确认[^\n]*\) notFound\(\)/);
  });
});
