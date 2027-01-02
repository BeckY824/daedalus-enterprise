/**
 * 包和表的界线（解耦，T-1704 丁）：五个包只能经 lib/pack-db 拿库，能碰哪些表写在 lib/pack-tables.ts。
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { 包库型 } from "@/lib/pack-db";
import { 包表 } from "@/lib/pack-tables";
import 归属表 from "./pack-map.json";

const 引库 = /(?:\bfrom|\bimport\s*\(?|\brequire\s*\()\s*["'`](?:@\/lib\/prisma|(?:\.\.?\/)+(?:lib\/)?prisma)["'`]/;
/** 包的文件里不点名、由传进去的底座函数读写的表 */
const 经底座读: Record<string, readonly string[]> = {
  渠道: ["entReasonClass"], // 有效类别们
  看板: ["followPlan", "task"], // 计划页的 未完成轻列表、取详情
  财务: ["entNotice", "entImportBatch", "entImportRow", "setting", "entDictItem", "entLegacyTransfer", "entRequiredBlock"], // pack-write/notice 的 发、查、改通知；pack-write/import-batch；lib/settings 的读写原文；pack-read/finance 的字典名、迁移签约日、拦截记录
  飞书: ["auditLog", "entNotice", "user"], // pack-write/notice 的 查一条操作、改通知；pack-write/account 的 绑、清飞书身份
};

const 源 = readdirSync("src", { recursive: true, encoding: "utf8" })
  .map((p) => p.split(path.sep).join("/"))
  .filter((p) => /\.tsx?$/.test(p) && !p.startsWith("generated/"))
  .map((p) => ({ 路径: p, 正文: readFileSync(path.join("src", p), "utf8") }));

function 包的文件(名: keyof typeof 归属表.包) {
  const { 匹配, 除外 = [] } = 归属表.包[名] as { 匹配: string[]; 除外?: string[] };
  return 源.filter((f) => 匹配.some((m) => f.路径.startsWith(m)) && !除外.some((m) => f.路径.startsWith(m)));
}

const 包们 = Object.keys(包表) as (keyof typeof 包表)[];

describe("包和表的界线", () => {
  it.each(包们)("%s 包不直接引 lib/prisma", (名) => {
    expect(包的文件(名).length).toBeGreaterThan(0);
    expect(包的文件(名).filter((f) => 引库.test(f.正文)).map((f) => f.路径)).toEqual([]);
  });

  it.each(包们)("%s 包声明了的表都用到了", (名) => {
    const 正文 = 包的文件(名).map((f) => f.正文).join("\n");
    const { 自己的, 只看, 也写 } = 包表[名];
    const 没用到 = [...自己的, ...只看, ...也写].filter((表) => !经底座读[名]?.includes(表) && !new RegExp(String.raw`\.\s*${表}\s*\.\s*\w+`).test(正文));
    expect(没用到).toEqual([]);
  });

  // 反例在类型检查时生效：拦不住了，@ts-expect-error 自己会报错。函数不调用，不碰库
  it("没声明的写和表，类型上就没有", () => {
    const 反例 = (看板: 包库型<"看板">, 飞书: 包库型<"飞书">) => {
      // @ts-expect-error 看板对 project 只看
      void 看板.project.update;
      // @ts-expect-error 飞书没声明 contract
      void 飞书.contract;
      // @ts-expect-error 飞书对 customer 只看
      void 飞书.customer.update;
    };
    expect(反例).toBeTypeOf("function");
  });

  it("一张表只归一个包", () => {
    const 全 = 包们.flatMap((名): readonly string[] => 包表[名].自己的);
    expect(全.filter((表, i) => 全.indexOf(表) !== i)).toEqual([]);
  });
});

/** 整个客户端和强转只降不升（T-1704 辛三）：降了把数改小；剩下的是按可见范围认人的底座函数、飞书写别家表那两处 */
describe("包里绕过表声明的口子", () => {
  const 次数 = (式: RegExp) => 源.filter((f) => f.路径.startsWith("packs/")).reduce((n, f) => n + (f.正文.match(式)?.length ?? 0), 0);

  it("整库 / 整库不限范围 的调用不再增加", () => {
    expect(次数(/整库(?:不限范围)?\s*\(/g)).toBeLessThanOrEqual(6);
  });

  it("强转成事务客户端不再增加", () => {
    expect(次数(/\bas\s+Prisma\s*\.\s*TransactionClient\b/g)).toBeLessThanOrEqual(1);
  });
});
