/**
 * 静态守门（不连库，T-0803）：AI 侧读项目、读跟进只能走统一出口 src/lib/biz-core/pool-line-gate.ts。
 * 以前每个工具各自遮，审一轮就在别的工具里又冒出一处；现在新写一处直接查的就红。
 * 过关 = 这一句的查询条件里有 口.项目 / 口.项目下的 / 口.沟通（写在句子里，或同一个函数里先并进某个变量）。
 * 确实不用过的登记在下面，条数要对得上，并写清为什么。
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 根 = path.resolve(__dirname, "..");
/** 不直接调模型、但取的数是给 AI 用的 */
const 另加 = ["src/lib/agent/report-run.ts", "src/lib/project/next-step-ai.ts", "src/lib/project/customer-money-mask.ts", "src/actions/customer-pick.ts"];

/** 文件 → [没过口子的条数, 理由] */
const 例外: Record<string, [number, string]> = {
  "src/app/(app)/customers/[id]/history-why-actions.ts": [1, "只查 客户页可看项目 里不是「只给名」的那几个项目的换人留痕"],
  "src/app/(app)/customers/[id]/stuck-ai.ts": [1, "只数这位客户有没有项目，用来挑「没有你能记的项目」还是「先建项目」那句话，数目和名字都不带出去"],
  "src/lib/agent/apply-project.ts": [19, "人点了确认以后按卡上的项目 id 写库、核对和留痕（其中一处只数看不看得到，回「不在了」），能不能写由各个写入动作自己判，不回给模型；整卡撤回时先判过能不能管这个项目，再查当时顺带推的那一步、推之后有没有人动过（T-1670），只用来判断退不退"],
  "src/lib/agent/follow-autofill.ts": [4, "从 lib/project 整份搬来（T-1798）：只认本人刚记的那条沟通和它挂的本人项目，按 id 取原文、节点和在不在，内容不多带"],
  "src/lib/project/customer-money-mask.ts": [2, "取沟通挂的项目 id 和查有没有要遮的项目，只回要不要抹金额的是或否，项目内容不带出去；不限公海是为了多遮，过口子会少看到项目、变成少遮"],
  "src/lib/agent/autofilled-note.ts": [1, "只认查项目、问数已经过了口子查出来的那几个项目 id，再按上下级和公海收窄，只回哪几格是自动填的"],
  "src/packs/coach/lib/agent/coach-topic-tool.ts": [1, "只按 找项目 过了口子的项目 id 排掉已删的"],
  "src/packs/finance/lib/agent/commission-own-fixed.ts": [4, "只取本人固定时负责或分到份的提成，回本人自己那份（固定时记着本人的、看得到的项目各查一次）；按这些 id 认只因建档看得到的；给已经过了口子的提成行补币种，只带币种"],
  "src/packs/finance/lib/agent/payment-direct.ts": [1, "只取本人负责、不在公海的项目挂的客户，用来认客户名"],
  "src/lib/agent/plan-reschedule.ts": [1, "认改期：在公海的、已结束的先去掉，只剩一个且自己能改下一步才回，文字按人打码、遮金额"],
  "src/lib/agent/plan-same-time.ts": [1, "人点了确认、写库的同一事务里核对：只取这张卡要写进去的那个项目的下一步，时刻和标题都对上才说已经排过，能不能写由写入动作自己判"],
  "src/packs/finance/lib/agent/commission-unfixed.ts": [2, "只按过了口子的项目 id 取组员和提成分行，判提成给不给看、分行在不在快照里"],
  "src/lib/agent/recap-moved.ts": [3, "条件由 my_recap 用 口.沟通 拼好传进来、写死记录人是本人；这里只数几笔几位，不带出客户和内容（T-1507）"],
  "src/lib/agent/find-name.ts": [1, "裸 SQL 只按号码找联系人、渠道，不碰项目和跟进"],
  "src/lib/agent/process-notes.ts": [1, "只取自己记过进程的项目名；给不给看、出不出名字全由 批读进程（项目页同一套判断）定"],
  "src/lib/agent/metric-parts.ts": [2, "只看不在公海的订单各归谁，答「有没有同事的业绩你看不到」，公海项目本来就不在里面"],
  "src/lib/agent/paste-autofill.ts": [2, "自己刚存的那条沟通挂在哪个项目，按 id 取一条，再按它取这个项目的节点"],
  "src/lib/agent/plan-to-project.ts": [4, "计划落到哪个项目：在公海的、已结束的先去掉，只留自己能改的；在公海和已结束回同一句话"],
  "src/lib/agent/prebrief.ts": [4, "按项目点进来的先判别线公海、是就整张拒；其余三句只按已经要展示的项目取权限行和联系人"],
  "src/lib/agent/project-tools.ts": [2, "只按 找项目 过了口子的项目 id 取回款、取自己的组员状态"],
  "src/lib/agent/records-reply.ts": [2, "条件由 tools.ts 传进来，传之前已过口子（tools.ts 那几句在本守卫里查）"],
  "src/lib/agent/tools.ts": [1, "query_records 按表名动态取表，条件在上面按表过口子；每张表都由 ent-t0803-one-gate.test.ts 逐个跑"],
  "src/lib/project/next-step-ai.ts": [1, "只按过了口子的项目 id 取权限行"],
  "src/lib/project/profile-suggest.ts": [4, "在公海的一律不出建议，只给项目负责人本人"],
  "src/packs/board/lib/review-card.ts": [5, "别线公海项目在 生成() 里整张拒，过了才读材料；沟通再过 AI可读沟通"],
  "src/lib/agent/report-run.ts": [6, "条件由调用处传（项目挡、沟通挡），本守卫查每一处 runQuery 都带了口子；沟通条数另两处是同一组条件（沟通挡 都带着），用来分出看得到和看不到的（T-1507）"],
};

export function 全部(目录: string): string[] {
  return fs.readdirSync(path.join(根, 目录), { withFileTypes: true }).flatMap((e) => {
    const p = `${目录}/${e.name}`;
    if (e.isDirectory()) return e.name === "generated" ? [] : 全部(p);
    return /\.tsx?$/.test(e.name) ? [p] : [];
  });
}
const 调模型 = /import\s*\{[^}]*\bchat(?:JSON|MessagesJSON|Tools|TextStream)\b[^}]*\}\s*from\s*"[^"]*llm"/;
const 是AI侧 = (f: string, 文: string) => f.startsWith("src/lib/agent/") || /^src\/packs\/[a-z]+\/lib\/agent\//.test(f) || f.startsWith("src/lib/mcp/") || 另加.includes(f) || (调模型.test(文) && f !== "src/lib/llm.ts");

/** 从开括号起到配对的闭括号 */
function 括起来(文: string, 起: number): string {
  let 深 = 0;
  for (let i = 起; i < 文.length; i++) {
    if ("([{".includes(文[i])) 深++;
    else if (")]}".includes(文[i]) && --深 === 0) return 文.slice(起, i + 1);
  }
  return 文.slice(起);
}

const 项目表 = "project|followUp|followUpProject|projectNodeLog|projectMember|projectContact|entBlocker|entProjectPayment|entLeadVerify|entCommission|entCommissionSplit";
const 直接查 = new RegExp(`\\.(?:${项目表})\\s*\\.(?:find\\w+|count|groupBy|aggregate)\\s*(\\()`, "g");
/** 从客户那边带出来的：include / select 里的 followUps: {…}、projects: {…}；动态取表、裸 SQL 也算 */
const 带出来 = /\b(?:followUps|projects)\s*:\s*(\{)/g;
const 动态 = /\bprisma as unknown|\$queryRaw\w*/g;
/** 报表取数：项目、沟通的条件由调用处传进去，所以查调用处 */
const 报表 = /(?<!function )\brunQuery\s*(\()/g;
const 过口 = /(?:口|开AI口\([^)]*\)\))\.(?:项目|项目下的|沟通)(?:<[^>]*>)?\(/;

/** 一份源码里没过口子的那几句（第几行） */
export function 没过口的(文: string): number[] {
  const 行of = (i: number) => 文.slice(0, i).split("\n").length;
  const 出: number[] = [];
  const 查 = (i: number, 开: number) => {
    const 句 = 括起来(文, 开);
    if (过口.test(句)) return;
    // 同一个函数（工具的 run）里先并好的变量
    const 前 = 文.slice(0, i), 函数起 = Math.max(前.lastIndexOf("async run("), 前.search(/(?:^|\n)(?:export )?(?:async )?function [^\n]*(?![\s\S]*\n(?:export )?(?:async )?function )/));
    const 好 = new Set<string>();
    for (const 行 of 前.slice(Math.max(0, 函数起)).split("\n")) for (const m of 行.matchAll(/([\p{L}\w]+)(?::[^=;]+)? = (?!=)/gu)) {
      const 值 = 行.slice(m.index + m[0].length);
      if (过口.test(值) || [...好].some((x) => new RegExp(`(?<![\\p{L}\\w])${x}(?![\\p{L}\\w])`, "u").test(值))) 好.add(m[1]);
    }
    const 条件 = /\bwhere(?:\s*:\s*([^\n]*))?/.exec(句);
    const 名们 = 条件 ? (条件[1] ?? "where").match(/[\p{L}\w]+/gu) ?? [] : [];
    if (!名们.some((n) => 好.has(n))) 出.push(行of(i));
  };
  for (const m of 文.matchAll(直接查)) 查(m.index, m.index + m[0].length - 1);
  for (const m of 文.matchAll(报表)) 查(m.index, m.index + m[0].length - 1);
  for (const m of 文.matchAll(带出来)) 查(m.index, m.index + m[0].length - 1);
  for (const m of 文.matchAll(动态)) 出.push(行of(m.index));
  return 出.sort((a, b) => a - b);
}

describe("AI 侧读项目、跟进必须走统一出口", () => {
  const 们 = 全部("src").map((f) => [f, fs.readFileSync(path.join(根, f), "utf8")] as const).filter(([f, 文]) => 是AI侧(f, 文));
  const 现状 = Object.fromEntries(们.map(([f, 文]) => [f, 没过口的(文)] as const).filter(([, 行]) => 行.length));

  it("没过口子的只有登记过的那几处", () => {
    const 不对 = Object.entries(现状).filter(([f, 行]) => 行.length !== (例外[f]?.[0] ?? 0)).map(([f, 行]) => `${f}：没过 ${行.length} 处（第 ${行.join("、")} 行），登记 ${例外[f]?.[0] ?? 0} 处`);
    expect(不对.join("\n"), "AI 侧查项目 / 跟进要先 开AI口(谁)，条件写成 口.项目(…) / 口.项目下的(…) / 口.沟通(…)；确实不用的在本文件「例外」里登记条数和理由").toBe("");
  });
  it("登记里没有陈旧项，每项都有理由", () => {
    expect(Object.entries(例外).filter(([f, [, 理由]]) => !现状[f] || 理由.length < 8).map(([f]) => f)).toEqual([]);
  });
  it("守卫自己认得出：直接查的、带出来的、动态取表的都算，走了口子的不算", () => {
    expect(没过口的(`async function a() {\n  await prisma.project.findMany({ where: { phase: "订单" } });\n}`)).toEqual([2]);
    expect(没过口的(`async function a() {\n  const where = { x: 1 };\n  await prisma.followUp.count({ where });\n  const c = { followUps: { take: 3 } };\n}`)).toEqual([3, 4]);
    expect(没过口的(`async function a() {\n  const 表 = (prisma as unknown as R)[x];\n}`)).toEqual([2]);
    expect(没过口的(`async function a() {\n  const 可取 = 口.项目(w);\n  const 数 = 并(可取, y);\n  await prisma.project.count({ where: 数 });\n  await prisma.project.findMany({ where: 口.项目({}), take: 1 });\n}`)).toEqual([]);
    expect(没过口的(`async function a() {\n  await runQuery(spec, b);\n  await runQuery(spec, b, 口.项目());\n}`)).toEqual([2]);
    // 别的函数里并好的变量不能顶这一个函数的
    expect(没过口的(`async function a() {\n  const where = 口.项目(w);\n}\nasync function b(where: W) {\n  await prisma.project.count({ where });\n}`)).toEqual([5]);
  });
});
