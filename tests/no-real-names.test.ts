/**
 * 真名 / 真号码守门（12-12 用户批准：公开仓库里出现过客户公司名、员工姓名、疑似真手机号）。
 *
 *   1. 本机名单里的姓名不许出现在仓库文件里（名单由 scripts/real-names-export.mjs 从正式库副本生成，放仓库外；
 *      名单文件不存在，如 CI，就跳过并打印一句）。失败只报「文件:行号」，不打印名字。
 *   2. 仓库里的 11 位手机号：要么明显编造（连续 4 个同数字 / 含 1234、5678、4321、9876），要么写进 hooks/phone-allow.txt；
 *      本机号码名单（.phones）里的号码一律不许出现。
 * 允许清单 hooks/real-names-allow.txt 只放和普通词重名的条目（职位词、占位账号名）。
 */
import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

const ROOT = path.resolve(__dirname, "..");
const 名单文件 = process.env.CRM_REAL_NAMES_FILE ?? path.join(homedir(), ".crm-real-names.txt");
const 读行 = (f: string) => readFileSync(f, "utf8").split("\n").map((s) => s.trim()).filter((s) => s && !s.startsWith("#"));
const 文件们 = execFileSync("git", ["ls-files", "-z", "src", "tests", "scripts", "docs", "e2e", "e2e-ent", "hooks", "prisma", ".github"], { cwd: ROOT, encoding: "utf8", maxBuffer: 64e6 })
  .split("\0").filter((f) => f && !f.startsWith("src/generated/") && existsSync(path.join(ROOT, f)));
const 内容 = new Map<string, string[]>();
for (const f of 文件们) { try { 内容.set(f, readFileSync(path.join(ROOT, f), "utf8").split("\n")); } catch { /* 二进制等读不了的跳过 */ } }
/** 在所有文件里找含 needles 任一的行，只返回「文件:行号」 */
function 找(needles: string[], 跳过自己 = true): string[] {
  const 命中: string[] = [];
  if (!needles.length) return 命中;
  for (const [f, 行们] of 内容) {
    if (跳过自己 && f === "tests/no-real-names.test.ts") continue;
    行们.forEach((l, i) => { if (needles.some((n) => l.includes(n))) 命中.push(`${f}:${i + 1}`); });
  }
  return 命中;
}

const 号码们 = (行: string) => [...行.matchAll(/(?<!\d)(1[3-9]\d)[ -]?(\d{4})[ -]?(\d{4})(?!\d)/g)].map((m) => m[1] + m[2] + m[3]);

describe("真名守门", () => {
  const 有名单 = existsSync(名单文件);
  if (!有名单) console.info("真名守门：本机没有真名名单文件（CI / 未生成），名字检查跳过；生成法见 scripts/real-names-export.mjs");
  it.skipIf(!有名单)("本机真名名单里的姓名不在仓库里", () => {
    const 允许 = new Set(读行(path.join(ROOT, "hooks/real-names-allow.txt")));
    const 名们 = 读行(名单文件).filter((n) => n.length >= 2 && !允许.has(n));
    expect(找(名们), "命中的文件:行号（不显示名字）").toEqual([]);
  });
  it.skipIf(!有名单 || !existsSync(`${名单文件}.phones`))("本机真号码名单里的号码不在仓库里", () => {
    const 真 = new Set(读行(`${名单文件}.phones`));
    const 命中: string[] = [];
    for (const [f, 行们] of 内容) {
      if (f === "tests/no-real-names.test.ts") continue;
      行们.forEach((l, i) => { if (号码们(l).some((n) => 真.has(n))) 命中.push(`${f}:${i + 1}`); });
    }
    expect(命中, "命中的文件:行号").toEqual([]);
  });
  it("中文名文件也读得到（git ls-files 不带 -z 会把文件名转码，整份漏查）", () => {
    expect([...内容.keys()].some((f) => /[\u4e00-\u9fff]/.test(f))).toBe(true);
  });
  it("自测：名单里放一个假名字，守门能抓到（红）", () => {
    const 样本 = 文件们.find((f) => f.startsWith("tests/") && f !== "tests/no-real-names.test.ts" && 内容.get(f)?.some((l) => l.includes("import")))!;
    const 假名 = "测试假名甲乙丙";
    const 行们 = 内容.get(样本)!; 行们.push(`注入 ${假名}`);
    try { expect(找([假名])).toEqual([`${样本}:${行们.length}`]); } finally { 行们.pop(); }
    expect(找([假名])).toEqual([]);
  });
});

describe("手机号守门", () => {
  const 明显编造 = (n: string) => /(\d)\1{3}/.test(n) || /1234|5678|4321|9876/.test(n);
  const 允许 = new Set(读行(path.join(ROOT, "hooks/phone-allow.txt")));
  it("仓库里的 11 位手机号都是明显编造的，或在 hooks/phone-allow.txt", () => {
    const 坏: string[] = [];
    for (const [f, 行们] of 内容) {
      if (f === "tests/no-real-names.test.ts") continue;
      行们.forEach((l, i) => { if (号码们(l).some((n) => !明显编造(n) && !允许.has(n))) 坏.push(`${f}:${i + 1}`); });
    }
    expect(坏, "不明来历的手机号所在行（真号换成 138 0000 xxxx 段；确认编造的号码加进 hooks/phone-allow.txt）").toEqual([]);
  });
  it("自测：一个随机样子的号码会被判为可疑，138 0000 段不会", () => {
    expect(明显编造("13800000011")).toBe(true);
    expect(明显编造("13582467913")).toBe(false);
    expect(号码们("电话 135-8246-7913 备注")).toEqual(["13582467913"]);
    expect(号码们("数字 123456789012 不算")).toEqual([]);
  });
});
