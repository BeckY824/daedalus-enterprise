/** 消息页借了设置页的 .set-nav 样子。设置页自己的样式在站内跳转后还留在页面上：没圈在设置页里的那几条会把消息分类栏的左右留白冲成 0、手机上藏掉分类名 */
import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

const 目录 = "src/app/(app)/settings/";

it("设置页样式里的 .set-nav 都圈在设置页里", () => {
  const 漏: string[] = [];
  for (const f of readdirSync(目录).filter((x) => x.endsWith(".css"))) {
    const css = readFileSync(目录 + f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    for (const m of css.matchAll(/([^{};]+)\{/g)) {
      if (m[1].trim().startsWith("@")) continue;
      for (const s of m[1].split(",")) if (/\.set-nav/.test(s) && !/\.set(-frame)?(?![\w-])/.test(s)) 漏.push(`${f}：${s.trim()}`);
    }
  }
  expect(漏).toEqual([]);
});

it("客户列表的列距只认自己的列，教练工作台不占客户页空状态的类名", () => {
  const 列 = readFileSync("src/app/(app)/customers/cust-default-cols.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  expect((列.match(/t[hd][^\s,{]*\.dl-col-\w+/g) ?? []).filter((s) => !s.includes(".cust-col"))).toEqual([]);
  expect(readFileSync("src/packs/coach/ui/coach-desk/coach-desk.css", "utf8")).not.toMatch(/\.cd-empty/);
});
