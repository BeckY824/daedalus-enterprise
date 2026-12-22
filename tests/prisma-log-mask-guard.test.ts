import fs from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { 抹报错值 } from "@/lib/prisma-log-mask";

const 列 = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.name === "generated" ? [] : e.isDirectory() ? 列(path.join(d, e.name)) : /\.tsx?$/.test(e.name) ? [path.join(d, e.name)] : []));

it("src 里每个新建的数据库客户端都套了 藏值（漏套的话报错会带着客户名进日志）", () => {
  const 漏 = 列("src").flatMap((f) => {
    const s = fs.readFileSync(f, "utf8");
    const 建 = s.match(/new PrismaClient\(/g)?.length ?? 0;
    const 套 = s.match(/藏值\((?!<)/g)?.length ?? 0;
    return 建 > 套 ? [`${f}：建 ${建} 处，套 ${套} 处`] : [];
  });
  expect(漏).toEqual([]);
});

it("很长、引号没合上的报错：很快抹完，值不露", () => {
  const t = performance.now();
  const 出 = 抹报错值(`Bad input: ${"'Acme ".repeat(20_000)}`);
  expect(performance.now() - t).toBeLessThan(500);
  expect(出).toContain("Bad input");
  expect(出).not.toContain("Acme");
});

it("「value `某某`」里的值也抹掉，字段名留着", () => {
  const 出 = 抹报错值("The provided value `Acme` for the column `name` is too long");
  expect(出).not.toContain("Acme");
  expect(出).toContain("`name`");
});
