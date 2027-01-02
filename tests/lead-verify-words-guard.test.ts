/**
 * 界面文字不许直接写线索验证的旧步名（T-0886）：销售初判 / 市场复核 / 销售终验 / 总管理终判 / 销售认领是存库的键，
 * 给人看一律走 lib/project-core/lead-verify-words.ts 的 步叫法（旧痕、旧日志用同文件的 痕备注 / 节点理由显示 / 操作日志显示）。
 *
 * 用语法树扫 src（注释不算），三种写法会红：
 *   1. 一段文字里夹着旧步名（`送市场复核`），整段恰好等于步名的当键、不算；
 *   2. 条件表达式一边是旧步名、另一边是别的话（`x ? "市场复核" : "管理员最终确认"`）；
 *   3. 把存库的步直接拼进文字（`等${v.pending}`、JSX 里 {l.step}），只查和线索验证有关的文件。
 * 确实要留的写进 放行，写清理由；放行里用不上的也红，免得名单越堆越长。
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { 步叫法, 痕备注, 节点理由显示, 操作日志显示 } from "@/lib/project-core/lead-verify-words";

const 旧步们 = ["销售初判", "市场复核", "销售终验", "总管理终判", "销售认领"];
const 旧步名 = new RegExp(旧步们.join("|"));
const 步变量 = new Set(["pending", "step", "步", "待", "该", "送复核"]);
const 相关文件 = /entLeadVerify|lead-verify|线索验证/;

/** 文件 → 含这几个字的放行 → 为什么 */
const 规则名理由 = "设置里「无效线索要市场复核」这条规则的名字和说明，指规则不指某一步；只有管理员在设置里看";
const 动作名理由 = "服务端动作的登记名，程序按名字找动作，不显示给人看";
const 放行: Record<string, Record<string, string>> = {
  "app/(app)/settings/org-actions.ts": { "不做市场复核": 规则名理由 },
  "app/(app)/settings/seg/OrphanReviewer.tsx": { "交市场复核时": 规则名理由 },
  "app/(app)/settings/seg/LeadAssignSeg.tsx": { "照旧交市场复核": 规则名理由 },
  "lib/biz-core/rules-table.ts": { "无效线索要市场复核": 规则名理由 },
  "lib/enterprise/switch-table.ts": { "无效线索要市场复核": 规则名理由 },
  "lib/agent/project-tools.ts": { "做验证这一步": "给模型看的工具说明：员工用旧说法也要认得", "市场复核、总管理终判 有效/无效": "同上，每步能判什么" },
  "lib/agent/material.ts": { "${每步能判[步]": "给模型看的提示词：每步能判什么，员工用旧说法也要认得" },
  "lib/enterprise/notice-verify-owner.ts": { "`verify:${v.projectId}:${步}:": "通知去重的键，只存库不显示" },
  "lib/enterprise/notice-settle.ts": { "`verify:${项目}:销售认领:`": "通知去重的键" },
  "lib/enterprise/notice-sources.ts": { "`verify:${projectId}:${步}:": "通知去重的键" },
  "lib/flows/lead-verify-timeout.ts": { "[验证时限] ${c.id} 等${c.步}": "服务器日志，员工看不到" },
  "lib/agent/project-proposals.ts": { "没有「${步}」这一步": "原样念出不认得的那个词", "送市场复核": "卡里存的预告值（键），显示时在 describeProposal 换成「会送管理员复核」" },
  "lib/project/lead-verify-terminate.ts": { "送市场复核": "同一个预告值（键）" },
  "actions/project-actions.ts": { "判无效，送${r.送复核": "写进操作日志的字（库里不改），显示时 操作日志显示 换" },
  "actions/project-verify-actions.ts": {
    "」市场复核：判": "写进操作日志的字（库里不改），显示时 操作日志显示 换",
    "」销售终验：": "同上", "」总管理终判：判": "同上",
    "线索验证（${步}）创建人代判": "同上",
  },
  "actions/page-acts-enroll.ts": { "市场复核Action": 动作名理由, "销售终验Action": 动作名理由, "总管理终判Action": 动作名理由, "销售认领Action": 动作名理由 },
  "lib/agent/apply-project.ts": { "市场复核Action": 动作名理由, "销售终验Action": 动作名理由, "总管理终判Action": 动作名理由, "销售认领Action": 动作名理由 },
  "lib/biz-core/project-card-types.ts": { "送市场复核": "卡里存的预告值（键）的类型，显示时在 describeProposal 换" },
  "lib/project/lead-verify.ts": { "${步}判无效": "写进项目节点记录的原因（库里不改），显示时 节点理由显示 换", "等${步}超过时限": "同上", "撤回前等${": "写进验证痕的备注（库里不改），显示时 痕备注 换" },
  "lib/project-core/lead-verify-guard.ts": { "清之前等${v.pending}": "写进验证痕的备注（库里不改），显示时 痕备注 换" },
};

type 处 = { 行: number; 文: string };

function 扫(源: string, 名 = "x.tsx"): 处[] {
  const f = ts.createSourceFile(名, 源, ts.ScriptTarget.Latest, true, 名.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const 出: 处[] = [];
  const 相关 = 相关文件.test(源);
  const 记 = (n: ts.Node, 文 = n.getText(f)) => 出.push({ 行: f.getLineAndCharacterOfPosition(n.getStart(f)).line + 1, 文 });
  /** 表达式最后吐出来的是不是没换过叫法的步 */
  const 裸步 = (e: ts.Expression): boolean => {
    if (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isNonNullExpression(e)) return 裸步(e.expression);
    if (ts.isConditionalExpression(e)) return 裸步(e.whenTrue) || 裸步(e.whenFalse);
    if (ts.isBinaryExpression(e)) {
      const 换过 = ts.isElementAccessExpression(e.left) && e.left.expression.getText(f) === "步叫法";
      return !换过 && [ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.BarBarToken].includes(e.operatorToken.kind) && (裸步(e.left) || 裸步(e.right));
    }
    if (ts.isIdentifier(e)) return 步变量.has(e.text);
    return ts.isPropertyAccessExpression(e) && 步变量.has(e.name.text);
  };
  const 是文字 = (e: ts.Expression): e is ts.StringLiteral => ts.isStringLiteralLike(e);
  const 走 = (n: ts.Node): void => {
    if (ts.isStringLiteralLike(n) && 旧步名.test(n.text) && !旧步们.includes(n.text)) 记(n);
    else if (ts.isJsxText(n) && 旧步名.test(n.text)) 记(n, n.text.trim());
    else if (ts.isTemplateExpression(n)) {
      const 段 = [n.head.text, ...n.templateSpans.map((s) => s.literal.text)];
      if (段.some((x) => 旧步名.test(x)) || (相关 && n.templateSpans.some((s) => 裸步(s.expression)))) 记(n);
    } else if (相关 && ts.isJsxExpression(n) && !ts.isJsxAttribute(n.parent) && n.expression && 裸步(n.expression)) 记(n);
    else if (ts.isConditionalExpression(n) && 是文字(n.whenTrue) && 是文字(n.whenFalse)) {
      const 旧 = [n.whenTrue, n.whenFalse].filter((x) => 旧步们.includes(x.text)).length;
      const 键 = [n.whenTrue, n.whenFalse].every((x) => 旧步们.includes(x.text) || x.text === "初判" || x.text === "直接结束");
      if (旧 && !键) 记(n);
    }
    ts.forEachChild(n, 走);
  };
  走(f);
  return 出;
}

function 所有源文件(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    return d.isDirectory() ? (d.name === "generated" ? [] : 所有源文件(p)) : /\.tsx?$/.test(d.name) ? [p] : [];
  });
}

describe("线索验证旧步名不直接给人看", () => {
  it("src 里没有名单以外的旧步名文字；名单没有用不上的", () => {
    const 根 = path.resolve(__dirname, "../src");
    const 违: string[] = [];
    const 用过 = new Set<string>();
    for (const p of 所有源文件(根)) {
      const 源 = fs.readFileSync(p, "utf8");
      if (!旧步名.test(源) && !相关文件.test(源)) continue;
      const 名 = path.relative(根, p).replaceAll("\\", "/");
      for (const c of 扫(源, 名)) {
        const 中 = Object.keys(放行[名] ?? {}).filter((k) => c.文.includes(k));
        中.forEach((k) => 用过.add(`${名} ← ${k}`));
        if (!中.length) 违.push(`${名}:${c.行} ${c.文.slice(0, 160)}`);
      }
    }
    expect(违, "给人看的步名用 步叫法（lib/project-core/lead-verify-words.ts）").toEqual([]);
    expect(Object.entries(放行).flatMap(([名, 们]) => Object.keys(们).map((k) => `${名} ← ${k}`)).filter((k) => !用过.has(k)), "放行名单里用不上的删掉").toEqual([]);
  });

  it("扫描认得这几种写法，换过叫法的和当键用的不误伤", () => {
    const 头 = "// 线索验证\n";
    for (const 坏 of ["const a = `在等${v.pending}`", "const a = `${v.step}：${v.verdict}`", "const a = `送${待 ?? '市场复核'}`", 'const a = "已送市场复核"', 'const a = 给 === "市场复核" ? "市场复核" : "管理员最终确认"', "const a = <b>{l.step}</b>", "const a = <b>交市场复核</b>"]) expect(扫(头 + 坏), 坏).toHaveLength(1);
    for (const 好 of ["const a = `在等${步叫法[v.pending] ?? v.pending}`", 'const a = v.pending === "市场复核"', 'const a = 有 ? "市场复核" : "总管理终判"', "// 送市场复核"]) expect(扫(头 + 好), 好).toEqual([]);
  });
});

describe("存库的旧字显示时换叫法", () => {
  it("验证痕的备注：撤回验证、进公海清验证换；别的步、人写的说明不动", () => {
    expect(痕备注({ step: "撤回验证", note: "撤回前等市场复核" })).toBe("撤回前等管理员复核");
    expect(痕备注({ step: "进公海清验证", note: "清之前等销售终验" })).toBe("清之前等负责人确认");
    expect(痕备注({ step: "销售初判", note: "清之前等销售终验" })).toBe("清之前等销售终验");
    expect(痕备注({ step: "进公海清验证", note: null })).toBeNull();
  });
  it("节点记录的原因：只换系统写的那一段，后面人写的说明不动", () => {
    expect(节点理由显示("无效原因：联系方式无效；市场复核判无效；市场复核判无效是空号")).toBe("无效原因：联系方式无效；管理员复核判无效；市场复核判无效是空号");
    expect(节点理由显示("总管理终判判无效")).toBe("管理员最终确认判无效");
    expect(节点理由显示("无效原因：重复；等市场复核超过时限，按上一步判定无效")).toBe("无效原因：重复；等管理员复核超过时限，按上一步判定无效");
    expect(节点理由显示("客户说市场复核判无效")).toBe("客户说市场复核判无效");
    expect(节点理由显示(null)).toBeNull();
  });
  it("操作日志：五种旧句式换；项目名和人写的说明不动", () => {
    expect(操作日志显示("项目「甲」市场复核：判无效；市场复核：判过")).toBe("项目「甲」管理员复核：判无效；市场复核：判过");
    expect(操作日志显示("项目「甲」销售终验：提交异议；还在谈")).toBe("项目「甲」负责人确认：提交异议；还在谈");
    expect(操作日志显示("项目「市场复核」总管理终判：判有效")).toBe("项目「市场复核」管理员最终确认：判有效");
    expect(操作日志显示("项目「甲」线索验证（销售初判）创建人代判：有效")).toBe("项目「甲」线索验证（负责人判定）创建人代判：有效");
    expect(操作日志显示("终止进程改送复核：项目「甲」在 线索·线索验证 判无效，送总管理终判")).toBe("终止进程改送复核：项目「甲」在 线索·线索验证 判无效，送管理员最终确认");
    expect(操作日志显示("改了客户「市场复核」")).toBe("改了客户「市场复核」");
  });
  it("每个旧步名都有叫法", () => { for (const s of 旧步们) expect(步叫法[s], s).toBeTruthy(); });
});
