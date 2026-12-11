/* 守卫：界面用例注入的样式必须是展开 @import 之后的整段（UI-00 把 globals.css 拆成只剩 @import 的入口；
   addStyleTag({ path }) 只会注入那几行 @import，浏览器取不到子文件，样式全丢，依赖样式的断言就成了白测） */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { 展开导入, 源, 读全局样式, 读样式文件 } from "./css-read";

describe("css 展开 @import", () => {
  it("读全局样式 / 读样式文件('globals.css') 不含 @import，且带上子文件里才有的选择器", () => {
    for (const css of [读全局样式(), 读样式文件("globals.css")]) {
      expect(css).not.toMatch(/^\s*@import\b/m);
      const 子 = fs.readFileSync(path.join(源, "app/styles/07-dashboard.css"), "utf8");
      const 选择器 = 子.match(/^(\.[\w-]+)[\s,{]/m)?.[1];
      expect(选择器, "07-dashboard.css 里找不到类选择器").toBeTruthy();
      expect(fs.readFileSync(path.join(源, "app/globals.css"), "utf8")).not.toContain(选择器!);
      expect(css).toContain(选择器!);
    }
  });
  it("入口里 21 个 @import 都被展开（逐个文件的首行都在结果里）", () => {
    const 入口 = fs.readFileSync(path.join(源, "app/globals.css"), "utf8");
    const 列表 = [...入口.matchAll(/^@import\s+"(\.\/[^"]+)";/gm)].map((m) => m[1]);
    expect(列表.length).toBeGreaterThanOrEqual(21);
    const css = 读全局样式();
    for (const rel of 列表) {
      const 首行 = fs.readFileSync(path.join(源, "app", rel), "utf8").split("\n").find((l) => l.trim());
      expect(css, rel).toContain(首行!);
    }
  });
  it("嵌套 @import 递归展开、循环会报错", () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), "cssimp-"));
    fs.writeFileSync(path.join(d, "a.css"), '@import "./sub/b.css";\n.a{x:1}\n');
    fs.mkdirSync(path.join(d, "sub"));
    fs.writeFileSync(path.join(d, "sub/b.css"), '@import "../c.css";\n.b{x:2}\n');
    fs.writeFileSync(path.join(d, "c.css"), ".c{x:3}\n");
    const out = 展开导入(path.join(d, "a.css"));
    expect(out).not.toContain("@import");
    expect(out.indexOf(".c{")).toBeLessThan(out.indexOf(".b{"));
    expect(out.indexOf(".b{")).toBeLessThan(out.indexOf(".a{"));
    fs.writeFileSync(path.join(d, "c.css"), '@import "./a.css";\n');
    expect(() => 展开导入(path.join(d, "a.css"))).toThrow(/循环/);
  });
  it("没有界面用例用 addStyleTag({ path }) 注入带 @import 的 css", () => {
    const 坏: string[] = [];
    const 扫 = (dir: string) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const f = path.join(dir, e.name);
        if (e.isDirectory()) { if (e.name !== "node_modules") 扫(f); continue; }
        if (!/\.(ts|tsx)$/.test(e.name) || e.name === "css-inline-guard.test.ts") continue;
        fs.readFileSync(f, "utf8").split("\n").forEach((l, i) => { if (/addStyleTag\(\{\s*path:[^)]*globals\.css/.test(l)) 坏.push(`${path.relative(process.cwd(), f)}:${i + 1}`); });
      }
    };
    扫(path.resolve(源, "../tests"));
    expect(坏).toEqual([]);
  });
});
