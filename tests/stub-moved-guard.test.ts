/**
 * 动作从大文件拆出去以后，界面用例按路径打的桩要跟着认新文件（T-1798）。
 * 漏了不会报错：tests/setup-ui-server-actions.ts 会拿空跑顶上，用例手写的返回值、记参数就悄悄不生效了。
 */
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { 拆出去的 } from "./helpers/action-stubs";

describe("补全动作桩的匹配式认得拆出去的文件", () => {
  it("同一份用例里，拆出去的每个动作文件都有桩接住", () => {
    const 漏: string[] = [];
    // 项目详情 4 份用例的桩放在公用文件里，一起扫
    for (const 名 of [...readdirSync("tests").filter((n) => n.endsWith(".ui.test.ts")), "helpers/project-detail-page.ts"]) {
      const 文 = readFileSync(`tests/${名}`, "utf8");
      const 桩们 = [...文.matchAll(/stub\((\/(?:\\.|\[[^\]]*\]|[^/\\\n])+\/)[a-z]*,/g)].map((m) => new RegExp(m[1].slice(1, -1)));
      for (const [原, 新们] of Object.entries(拆出去的)) {
        if (!文.includes(`补全动作桩("${原}"`)) continue;
        for (const 新 of 新们) {
          const 引法 = 新.replace(/^src\//, "@/").replace(/\.ts$/, "");
          if (!桩们.some((r) => r.test(引法))) 漏.push(`${名} 没接住 ${引法}`);
        }
      }
      // 手写了返回值、却没用 补全动作桩 接的（整段自己写、替身表）：文件里总要提到新文件名
      if (/编辑项目\s*=/.test(文) && !文.includes("project-edit-actions")) 漏.push(`${名} 手写了 编辑项目，没接 project-edit-actions`);
    }
    expect(漏, "把新文件名加进 stub 的匹配式").toEqual([]);
  });
});
