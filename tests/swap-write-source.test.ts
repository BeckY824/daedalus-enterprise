/**
 * 一起换（T-0411 第 6 条）：写入用的客户编号只认换人状态里的那位，draft.customerId 只是镜像（给界面显示、给上报用）。
 * 读代码的守卫：确认那一下的 applyProposal 必须经 写给谁(状态)，参数里不许出现 draft；
 * ProposalCard 里每一处 draft.customerId 都得在白名单里（显示 / 链接 / 上报 / 判断镜像是否跟上），新增一处就红，逼着看一眼是不是又拿它写了。
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const src = readFileSync(path.join(__dirname, "../src/components/ProposalCard.tsx"), "utf8");
const 行们 = src.split("\n");

describe("写入的客户编号只认换人状态", () => {
  it("applyProposal 的参数经 写给谁(读换(), …)，不碰 draft", () => {
    const 调 = 行们.map((l, i) => ({ l, i })).filter((x) => /\bapplyProposal\(/.test(x.l) && !/^\s*(import|export)\b/.test(x.l));
    expect(调.length).toBe(1);
    const { l, i } = 调[0];
    expect(l).not.toMatch(/\bdraft\b/);
    // 交的卡先算好再交（中间要问单位名，T-0724）：applyProposal 只收 交的，交的 只从 写给 / 要提交的 来
    expect(l).toMatch(/\bapplyProposal\(交的,/);
    // 从取「写给」那一行起到交卡这一行（中间可能再套一层问话，如「同款回款再问一次」T-1215）
    const 起 = 行们.findIndex((x) => /const 写给 = /.test(x));
    expect(起).toBeGreaterThan(-1);
    expect(起).toBeLessThan(i);
    const 取 = 行们.slice(起, i).join("\n");
    expect(取).not.toMatch(/\bfunction\b/); // 同一个函数里
    const 交们 = 取.split("\n").filter((x) => /(?<!\p{L})交的\s*=(?!=)/u.test(x));
    expect(交们.length).toBe(1);
    const 交 = 交们[0];
    expect(交).not.toMatch(/\bdraft\b/);
    expect(交).toMatch(/= 写给\s*&&/);
    expect(交).toMatch(/customerId:\s*写给(?![\w])/);
    expect(取).toMatch(/const 写给 = 写给谁\(读换\(\), proposal\.id\)/);
  });

  it("draft.customerId 只出现在白名单的镜像用法里", () => {
    const 白: [string, RegExp][] = [
      ["沟通关联项目：现 ?? 镜像", /我换\?\.现 \?\? draft\.customerId/],
      ["候选忙：镜像没跟上状态就不放行", /\.现 !== draft\.customerId/],
      ["上报给清单", /\.\.\.\(draft\.customerId \? \{ 客户id: draft\.customerId \} : \{\}\)/],
      ["上报依赖项", /落印\?\.结果话, draft\.customerId\]/],
      ["画像提示的客户（只读）", /客户=\{draft\.customerId \|\| undefined\}/],
      ["去建项目链接", /`\/customers\/\$\{draft\.customerId\}\?建项目=1`/],
    ];
    const 越 = 行们.map((l, i) => ({ l, n: i + 1 })).filter((x) => /draft\.customerId/.test(x.l)).filter((x) => !白.some(([, re]) => re.test(x.l)));
    expect(越.map((x) => `${x.n}: ${x.l.trim().slice(0, 100)}`)).toEqual([]);
  });

  it("没有把 draft 里的客户编号写回请求的写法（customerId: draft.customerId）", () => {
    expect(src).not.toMatch(/customerId:\s*draft\.customerId/);
    expect(src).not.toMatch(/\{\s*\.\.\.draft\b[^}]*\}\s*as Proposal\)\s*,\s*Object\.keys/);
  });
});
