/**
 * 守门（T-1150）：录音文件删了找不回来。src 里能删录音文件的调用处按「文件 → 几处」登记在这里，多一处少一处都红。
 * 红了先确认新的那处：停用清理（enterprise.coachRec.keepOld，rec-keep-old.ts）时该不该删、系统收起的（heldStatus 非空）会不会被删掉，再改登记。
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 根 = path.resolve(__dirname, "../src");
const 全部 = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
  const p = path.join(dir, d.name);
  return d.isDirectory() ? (d.name === "generated" ? [] : 全部(p)) : /\.(ts|tsx|js|mjs)$/.test(d.name) ? [p] : [];
});
/** 去掉注释、import 行、函数定义那一处的名字 */
const 干净 = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[\s;{}(),])\/\/.*$/gm, "$1").replace(/^\s*import\s[^;]*;/gm, "").replace(/\bfunction\s+[^\s(<]+/g, "function");
const 数 = (s: string, re: RegExp) => s.match(re)?.length ?? 0;

/** 删录音文件的几个函数（名字出现就算，当参数传出去也算） */
const 删法 = /(?<![\p{L}\p{N}_])(删录音文件|只留规整件|删剩下的片目录|删段片|删片|删主题的录音文件)(?![\p{L}\p{N}_])/gu;
/** 直接删文件：只看拿得到录音路径的文件 */
const 直删 = /(?<![\p{L}\p{N}_])(rm|rmSync|rmdir|rmdirSync|unlink|unlinkSync)\s*\(/gu;
/** shrink 里给 fsp.rm 起的本地名 */
const 本地删 = /(?<![\p{L}\p{N}_.])删\s*\(/gu;
const 碰录音 = /coach-rec-store|录音根|录音目录|认录音文件|["'`/]coach-rec["'`]/u;

const 登记: Record<string, number> = {
  "lib/enterprise/recording/rec-asr-settings.ts 直删": 2,
  "lib/enterprise/recording/rec-db.ts 删法": 11,
  "lib/enterprise/recording/rec-housekeep.ts 删法": 4,
  "lib/enterprise/recording/rec-housekeep.ts 直删": 1,
  "lib/enterprise/recording/rec-jobs.ts 删法": 1,
  "lib/enterprise/recording/rec-jobs.ts 直删": 2,
  "lib/enterprise/recording/rec-read.ts 删法": 1,
  "lib/enterprise/recording/rec-restore.ts 删法": 1,
  "lib/enterprise/recording/rec-shrink.ts 删法": 1,
  "lib/enterprise/recording/rec-shrink.ts 直删": 1,
  "lib/enterprise/recording/rec-shrink.ts 本地删": 7,
  "lib/enterprise/recording/rec-store.ts 直删": 9,
  "packs/coach/lib/coach-topic-db.ts 删法": 1,
  "lib/enterprise/follow-rec-saved.ts 删法": 1,
};

function 现状(): Record<string, number> {
  const 果: Record<string, number> = {};
  for (const f of 全部(根)) {
    const 原 = fs.readFileSync(f, "utf8"), s = 干净(原), 名 = path.relative(根, f).split(path.sep).join("/");
    const 记 = (类: string, n: number) => { if (n) 果[`${名} ${类}`] = n; };
    记("删法", 数(s, 删法));
    if (碰录音.test(原)) 记("直删", 数(s, 直删));
    if (/const 删 = .*\.rm\(/.test(s) && 碰录音.test(原)) 记("本地删", 数(s, 本地删));
    // 改名引入会绕过上面的数法
    记("改名引入", 数(原, /(删录音文件|只留规整件|删剩下的片目录|删段片|删片|删主题的录音文件)\s+as\s/gu));
  }
  return 果;
}

describe("删录音文件的调用处都登记过（T-1150）", () => {
  it("和登记的一致", () => {
    expect(现状()).toEqual(登记);
  });
});
