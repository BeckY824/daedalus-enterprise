/**
 * 收了时刻参数的函数里不许再取真钟（T-1787）：参数名是 现在 / now / 此刻 / 时刻 / 真刻（含解构出来的），
 * 函数体里（含里面的箭头函数）不许出现不带参数的 new Date 和 Date.now。参数默认值不算。
 * 确实要真钟的写进下面的名单，带理由。
 * 认不出的两种，写代码时自己留意：时刻装在对象里传进来（如 现.现在）；把 Date.now 当函数传给别人。
 */
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";

// 样例串拆成两段拼：别让「不新增真实今天」那道守卫把名单里的字样当成真在取真钟
const 真钟 = "new " + "Date()", 真毫秒 = "Date" + ".now()";

const 时刻名 = new Set(["现在", "now", "此刻", "时刻", "真刻"]);

const 带时刻名 = (名: ts.BindingName): boolean =>
  ts.isIdentifier(名)
    ? 时刻名.has(名.text)
    : 名.elements.some((e) => ts.isBindingElement(e) && ((!!e.propertyName && 时刻名.has(e.propertyName.getText())) || 带时刻名(e.name)));

const 是取真钟 = (n: ts.Node): boolean =>
  (ts.isNewExpression(n) && n.expression.getText() === "Date" && !n.arguments?.length) ||
  (ts.isCallExpression(n) && n.expression.getText() === "Date.now");

/** 返回违规的行（行号 + 那一行的代码） */
function 取真钟行(文件名: string, 源: string): { 行: number; 码: string }[] {
  const sf = ts.createSourceFile(文件名, 源, ts.ScriptTarget.Latest, true, 文件名.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const 处 = new Map<number, number>(); // 起始位置 → 行号；嵌套的两层都收时刻时只报一次
  const 查体 = (n: ts.Node) => {
    if (是取真钟(n)) 处.set(n.getStart(), sf.getLineAndCharacterOfPosition(n.getStart()).line + 1);
    ts.forEachChild(n, 查体);
  };
  const 走 = (n: ts.Node) => {
    if (ts.isFunctionLike(n) && "body" in n && n.body && n.parameters.some((p) => 带时刻名(p.name))) 查体(n.body as ts.Node);
    ts.forEachChild(n, 走);
  };
  走(sf);
  const 各行 = 源.split("\n");
  return [...处.values()].sort((a, b) => a - b).map((行) => ({ 行, 码: 各行[行 - 1].trim() }));
}

/** 名单：按「文件 + 那一行里的一段代码」认，不认行号；次 = 这段应命中几处。少了多了都红 */
const 名单: { 文件: string; 码: string; 次?: number; 理由: string }[] = [
  { 文件: "actions/lead-assign-actions.ts", 码: `项目冷却中的人们(哪条.projectId, 现在 ?? ${真钟})`, 理由: "兜底：传了时刻就用传的，没传才取真钟" },
  { 文件: "actions/lead-assign-actions.ts", 码: `客户冷却中的人们(客.customerId, 现在 ?? ${真钟})`, 理由: "兜底：同上" },
  { 文件: "actions/lead-assign-actions.ts", 码: `现在?.getTime() ?? ${真毫秒}`, 理由: "兜底：没传时刻时照记仍取真钟（挑人、落库各取自己那一下）" },
  { 文件: "app/(app)/settings/StatsStartRow.tsx", 码: `起算在今天之后(新, 现在 ?? ${真钟})`, 理由: "兜底：现在只有测试传" },
  { 文件: "lib/enterprise/overdue-follow.ts", 码: `(现在 ?? ${真钟}).getTime()`, 理由: "兜底：只用来拼回收记次的唯一键" },
  { 文件: "lib/enterprise/recycle-cap.ts", 码: `回收暂停了(userId, 现在 ?? ${真钟})`, 次: 2, 理由: "兜底：传了就用传的" },
  { 文件: "packs/finance/lib/commission-db.ts", 码: `此刻 ?? ${真钟}`, 理由: "兜底：传了就用传的" },
  { 文件: "lib/enterprise/notice-settle.ts", 码: `data: { readAt: ${真钟} }`, 理由: "通知标已读的落库时刻，记实际写入那一下" },
  { 文件: "packs/finance/lib/commission-db.ts", 码: `{ readAt: ${真钟} }`, 理由: "同上" },
  { 文件: "lib/enterprise/project-move-customer.ts", 码: "project-move:", 理由: "通知去重键要每次操作不同" },
  { 文件: "lib/enterprise/reply-overdue.ts", 码: `const 开始 = ${真毫秒}`, 理由: "量耗时：预估超时就不给数" },
  { 文件: "lib/enterprise/reply-overdue.ts", 码: `${真毫秒} - 开始 > 最多毫秒`, 理由: "量耗时" },
  { 文件: "lib/home-cache.ts", 码: `值, 好: true }, ${真毫秒})`, 理由: "后台重数是异步做完的，缓存淘汰按做完那一下算" },
  { 文件: "lib/request-log.ts", 码: `const 墙钟 = ${真毫秒}`, 理由: "写请求日志的时刻；参数 现在 是量耗时的单调钟" },
  { 文件: "lib/project/org-rules-merge.ts", 码: `合上改动(现在, 合.改, ${真钟}, 选项)`, 理由: "这里的 现在 是现行组织规则，不是时刻" },
];

const 全部 = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => {
  const p = path.join(d, e.name);
  if (e.isDirectory()) return e.name === "generated" ? [] : 全部(p);
  return /\.tsx?$/.test(e.name) ? [p] : [];
});

it("探针：箭头函数、里层回调、解构参数都认得出；默认值、带参数的、没收时刻的放行", () => {
  const 造 = "new Da" + "te()", 钟 = "Date" + ".now()";
  const 行数 = (源: string) => 取真钟行("a.ts", 源).length;
  expect(行数(`function f(现在: Date) { return g(${造}); }`)).toBe(1);
  expect(行数(`const f = (now: number) => ${钟};`)).toBe(1);
  expect(行数(`function f({ 此刻 }: { 此刻: Date }) { return ${造}; }`)).toBe(1);
  expect(行数(`function f({ now: t }: { now: Date }) { return ${造}; }`)).toBe(1);
  expect(行数(`function f(时刻: Date) { return [1].map(() => ${钟}); }`)).toBe(1);
  expect(行数(`function f(真刻?: Date) { return 真刻 ?? ${造}; }`)).toBe(1);
  expect(行数(`function f(现在 = ${造}) { return new Date(现在); }`)).toBe(0);
  expect(行数(`function f(id: string) { return ${造}; }`)).toBe(0);
});

it("src 里收了时刻参数的函数不再取真钟（名单除外）", () => {
  const 剩 = 名单.map((x) => x.次 ?? 1);
  const 漏: string[] = [];
  for (const f of 全部("src")) {
    const 短 = path.relative("src", f).split(path.sep).join("/");
    for (const { 行, 码 } of 取真钟行(短, fs.readFileSync(f, "utf8"))) {
      const i = 名单.findIndex((x, n) => 剩[n] > 0 && x.文件 === 短 && 码.includes(x.码));
      if (i < 0) 漏.push(`src/${短}:${行}  ${码.slice(0, 120)}`);
      else 剩[i]--;
    }
  }
  expect(漏, "函数收了时刻参数就用它，别再取真钟；确实要真钟的加进本文件名单并写理由").toEqual([]);
  expect(名单.filter((_, i) => 剩[i] > 0).map((x) => `${x.文件}  ${x.码}`), "名单里这些已经对不上代码，删掉").toEqual([]);
});
