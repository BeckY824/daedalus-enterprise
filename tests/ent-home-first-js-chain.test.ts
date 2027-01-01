/**
 * 首页首屏的客户端引入链里不带财务板块的表单和规则（T-1056；速度闸门 首页首屏 JS 线 799.9，带进来时量到 867）。
 * 顺着静态 import 走：进了 "use client" 文件之后引到的都算进浏览器；import type、import()、"use server" 不算。
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

const 根 = path.resolve("src");
function 找(从: string, 名: string): string | null {
  const 底 = 名.startsWith("@/") ? path.join(根, 名.slice(2)) : 名.startsWith(".") ? path.resolve(path.dirname(从), 名) : null;
  if (!底) return null;
  return ["", ".ts", ".tsx", "/index.ts", "/index.tsx"].map((尾) => 底 + 尾).find((p) => fs.existsSync(p) && fs.statSync(p).isFile()) ?? null;
}
function 读依赖(文件: string): { 指令: string; 引: string[] } {
  const sf = ts.createSourceFile(文件, fs.readFileSync(文件, "utf8"), ts.ScriptTarget.Latest, true);
  const 头 = sf.statements[0];
  const 指令 = 头 && ts.isExpressionStatement(头) && ts.isStringLiteral(头.expression) ? 头.expression.text : "";
  const 引: string[] = [];
  for (const s of sf.statements) {
    let 名: ts.Expression | undefined;
    if (ts.isImportDeclaration(s)) {
      const c = s.importClause;
      const 只类型 = !!c && (c.isTypeOnly || (!c.name && !!c.namedBindings && ts.isNamedImports(c.namedBindings) && c.namedBindings.elements.every((e) => e.isTypeOnly)));
      if (!只类型) 名 = s.moduleSpecifier;
    } else if (ts.isExportDeclaration(s) && !s.isTypeOnly) 名 = s.moduleSpecifier;
    const 到 = 名 && ts.isStringLiteral(名) ? 找(文件, 名.text) : null;
    if (到 && /\.tsx?$/.test(到)) 引.push(到);
  }
  return { 指令, 引 };
}
function 浏览器里的(入口: string[]): string[] {
  const 进了 = new Set<string>(), 走过 = new Set<string>();
  const 队: [string, boolean][] = 入口.map((e) => [path.join(根, e), false]);
  for (let i = 0; i < 队.length; i++) {
    const [f, 在客户端] = 队[i];
    const { 指令, 引 } = 读依赖(f);
    if (指令 === "use server") continue;
    const 客 = 在客户端 || 指令 === "use client";
    if (走过.has(f + 客)) continue;
    走过.add(f + 客);
    if (客) 进了.add(path.relative(根, f));
    for (const d of 引) 队.push([d, 客]);
  }
  return [...进了];
}

describe("首页首屏不带财务板块的表单和规则", () => {
  const 链 = 浏览器里的(["app/layout.tsx", "app/(app)/layout.tsx", "app/(app)/dashboard/page.tsx", "app/(app)/@pane/dashboard/page.tsx"]);
  it("链走得到首页本体", () => {
    expect(链).toContain("app/(app)/dashboard/HomeChat.tsx");
    expect(链).toContain("packs/finance/ui/shipping/PostPassword.tsx");
  });
  it("确认卡出卡时才载入，不在首屏链里", () => {
    expect(链.filter((f) => /components\/Proposal(Card|Batch)\.tsx$/.test(f))).toEqual([]);
  });
  it("没有财务表单、金额核算、发票凭证规则、改密码表单", () => {
    const 不许 = /projects\/(\[id\]|id)\/finance\/(?!PriceLink)|invoicing\/|settings\/PasswordTab|packs\/finance\/lib\/board\/money\.ts|lib\/(project(-core)?\/)?(finance-required|payment-pct|payment-fx|proof-rules)\.ts/;
    // 名单里的文件真在，正则也认得：以后挪地方这里先红，不会变成什么都不查
    const 全部 = fs.readdirSync("src/lib", { recursive: true }).map((f) => `lib/${String(f)}`);
    for (const 名 of ["finance-required", "payment-pct", "payment-fx", "proof-rules"]) {
      const 在 = 全部.filter((f) => f.endsWith(`/${名}.ts`));
      expect(在.length, 名).toBeGreaterThan(0);
      expect(在.filter((f) => !不许.test(f)), 名).toEqual([]);
    }
    expect(链.filter((f) => 不许.test(f))).toEqual([]);
  });
});
