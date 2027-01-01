/**
 * 块和块的界线（解耦，T-1703）：两块代码互相引用，就拆不成能单独装的包。
 * 一块 = src/lib/<目录>、src/app/(app)/<板块>、src/components、src/actions；lib 下散着的单个文件算「lib/(根)」。
 * src/lib/flows 是办事流程：把项目和企业版串起来的那几份，只给页面、接口、夜扫入口用；别的块引它会冒出新的一对，当场红。
 * 拦三件事：① 新冒出一对互相引用的块 ② 已有的一对里，引用少的那个方向又多了 ③ 减少了却没把基线调小（不然以后能悄悄涨回去）。
 * 红了怎么办：把要共用的那段挪到更底下的块，或改成由调用方传进来；不许把基线调大。
 * 调小：BLOCK_BOUNDARY_WRITE=1 跑一次本文件会重写基线，提交前看 diff，只能有变小和删掉的行。
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import 基线们 from "./block-boundary-baseline.json";
import 包基线们 from "./pack-boundary-baseline.json";
import 归属表 from "./pack-map.json";

const 基线: Record<string, number> = 基线们;

type 文件 = { 路径: string; 正文: string };

/** 文件（src/ 开头的路径）属于哪一块 */
/** 留在 app 里当入口的页面、接口，归它那个包（归属表里点名的） */
const 入口归包 = new Map<string, string>(Object.values(归属表.包).flatMap((v) => { const 包 = v.匹配.find((x) => x.startsWith("packs/"))?.replace(/\/$/, "") ?? ""; return v.匹配.filter((x) => !x.startsWith("packs/")).map((x) => [`src/${x}`, 包] as const); }));

export function 归块(p: string): string {
  const 入口 = 入口归包.get(p) ?? 入口归包.get(`${p}.tsx`) ?? 入口归包.get(`${p}.ts`);
  if (入口) return 入口;
  const q = p.split("/");
  if (q[1] === "lib") return q.length > 3 ? `lib/${q[2]}` : "lib/(根)";
  if (q[1] === "app") {
    if (q[2] !== "(app)") return `app/${q.length > 3 ? q[2] : "(根)"}`;
    return q.length > 4 ? `app/${q[3]}` : "app/(根)";
  }
  if (q[1] === "packs" && q.length > 3) return `packs/${q[2]}`; // 一个包一块；src/packs 根下的是装配层
  return q.length > 2 ? q[1] : "(根)";
}

/** 词和引号之间可以隔空白、注释 */
const 隔 = String.raw`(?:\s|\/\*[\s\S]*?\*\/|\/\/[^\n]*\n)*`;
/** 第 1 组：引号；第 2 组：反引号（只认 import()、require()，带 ${} 的认不出） */
const 引用式 = new RegExp(String.raw`(?:\bfrom|\bimport(?:${隔}\()?|\brequire${隔}\()${隔}["']([^"']+)["']|\b(?:import|require)${隔}\(${隔}\x60([^\x60$]+)\x60`, "g");
const 解 = (路径: string, 写的: string) => (写的.startsWith("@/") ? `src/${写的.slice(2)}` : 写的.startsWith(".") ? path.posix.normalize(path.posix.join(path.posix.dirname(路径), 写的)) : null);

/** 一处引用 = [引的文件, 被引的 src/ 路径（照写的，可能不带扩展名）] */
function 引用(们: readonly 文件[]): [string, string][] {
  return 们.flatMap(({ 路径, 正文 }) =>
    [...正文.matchAll(引用式)].flatMap((m): [string, string][] => {
      const 到 = 解(路径, m[1] ?? m[2]);
      return 到?.startsWith("src/") ? [[路径, 到]] : [];
    }),
  );
}

/** 装配层：专门把各包接到底座上，引谁都行；它引出去的不算块和块、包和包的引用。底座里能引它的只有下面这几个文件 */
const 装配表们 = ["src/packs/channel-tenure-steps.ts", "src/packs/channel-visit-steps.ts", "src/packs/agent-ports.ts", "src/packs/agent-slots.ts", "src/packs/ask-finance-card.tsx", "src/packs/assembly.ts", "src/packs/attach-upload.ts", "src/packs/attachment-steps.ts", "src/packs/board-steps.ts", "src/packs/channel-form.ts", "src/packs/channel-steps.ts", "src/packs/coach-cards.tsx", "src/packs/coach-confirm-card.tsx", "src/packs/coach-todo-card.tsx", "src/packs/coach-topics.ts", "src/packs/contract-ocr.ts", "src/packs/contract-steps.ts", "src/packs/customer-history.ts", "src/packs/feishu-push-hook.ts", "src/packs/guards.ts", "src/packs/misc-server-steps.ts", "src/packs/misc-steps.ts", "src/packs/node-steps.ts", "src/packs/price-cards.tsx", "src/packs/project-actions.ts", "src/packs/project-cards.tsx", "src/packs/project-css.ts", "src/packs/project-page.ts", "src/packs/project-steps.ts", "src/packs/push.ts", "src/packs/recording-gate.ts", "src/packs/recording-star-card.tsx", "src/packs/settings-cards.tsx", "src/packs/settings-server.ts", "src/packs/shell-cards.tsx", "src/packs/shell-entries.ts"];
const 可引装配表的底座 = [
  "src/lib/agent/apply-project.ts",
  "src/lib/agent/follow-board.ts",
  "src/lib/agent/material.ts",
  "src/lib/agent/paste-autofill.ts",
  "src/lib/agent/project-node-hints.ts",
  "src/lib/agent/query.ts",
  "src/lib/agent/reply-actions.ts", // 建议回复要用审过的打法，教练包没装就不带（T-0660）
  "src/lib/agent/run.ts",
  "src/lib/agent/tools.ts",
  "src/lib/agent/usage-tool.ts",
  "src/lib/biz-core/node-write.ts",
  "src/lib/draft-jobs.ts",
  "src/lib/enterprise-import/contract-cell-skip.ts",
  "src/lib/enterprise-import/project-target.ts",
  "src/lib/enterprise-import/revert.ts",
  "src/lib/enterprise/carry-over-batch.ts",
  "src/lib/enterprise/carry-over-db.ts",
  "src/lib/enterprise/channel-main.ts", // 改渠道负责人要记历任，渠道包没装就不记（T-1629）
  "src/lib/enterprise/digest-round.ts",
  "src/lib/enterprise/legacy-transfer.ts",
  "src/lib/enterprise/log-read.ts",
  "src/lib/enterprise/merge-owner-return.ts",
  "src/lib/enterprise/notice-live.ts",
  "src/lib/enterprise/notice-recall.ts",
  "src/lib/enterprise/notice-sources.ts",
  "src/lib/enterprise/notify.ts",
  "src/lib/enterprise/objection-judge.ts",
  "src/lib/enterprise/offboard-move.ts", // 离职交接改渠道负责人要记历任，渠道包没装就不记（T-1629）
  "src/lib/enterprise/password-login.ts",
  "src/lib/enterprise/pool-assign-projects.ts",
  "src/lib/enterprise/project-merge.ts",
  "src/lib/enterprise/push-out.ts",
  "src/lib/enterprise/recording/rec.ts",
  "src/lib/enterprise/repeat-inquiry-v1-run.ts", // 沉睡收回后要记渠道来访，渠道包没装就不记（T-1629）
  "src/lib/enterprise/repeat-inquiry-v1.ts", // 活跃客户再来要记渠道来访，渠道包没装就不记（T-1629）
  "src/lib/enterprise/reply-overdue.ts",
  "src/lib/enterprise/review-topics.ts",
  "src/lib/enterprise/soft-delete.ts",
  "src/lib/enterprise/unread-cc.ts",
  "src/lib/flows/claim-pool-project.ts", // 从本来就在名单里的 project/db.ts 拆出来的；流程层就是把各包接起来的地方（T-1798）
  "src/lib/flows/edit-project.ts", // 改项目从本来就在名单里的 project/db.ts 搬来（T-1798）
  "src/lib/flows/nightly.ts",
  "src/lib/import/undo-batch.ts", // 撤销导入删客户时一起删渠道来访，渠道包没装就不删（T-1629）
  "src/lib/project/attach-kind-db.ts",
  "src/lib/project/broker-contact.ts",
  "src/lib/project/contract-card-change.ts",
  "src/lib/project/contracts-db.ts",
  "src/lib/project/db.ts",
  "src/lib/project/ideas-db.ts", // 首页新想法：打法在教练包、看得到金额在财务包，没装就不带（T-1691）
  "src/lib/project/node-back-gate.ts",
  "src/lib/project/sign-date-db.ts",
  "src/lib/shared-ws/dataset.ts", // 演示数据建渠道要记历任，渠道包没装就不记（T-1629）
];
const 是装配表 = (到: string) => 装配表们.includes(到) || 装配表们.includes(`${到}.ts`) || 装配表们.includes(`${到}.tsx`);

/** 底座里（不算 src/app、src/actions、src/components）引了装配表的文件；包里的文件也算，包不许引它 */
export function 引装配表的(们: readonly 文件[]): string[] {
  return [...new Set(引用(们).filter(([路径, 到]) => 是装配表(到) && !/^src\/(app|actions|components)\//.test(路径)).map(([路径]) => 路径))].sort();
}

/** 装配层以外把登记表再导出去的文件（别人经它绕着拿，上一条就管不住了） */
export function 再导出登记表的(们: readonly 文件[]): string[] {
  const 是装配 = (路径: string, 写的: string) => { const 到 = 解(路径, 写的); return !!到 && 是装配表(到); };
  return 们.filter(({ 路径, 正文 }) => {
    if (装配表们.includes(路径)) return false;
    const 净 = 正文.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, " ");
    if ([...净.matchAll(/\bexport\s+(?:type\s+)?(?:\*(?:\s+as\s+\S+)?|\{[^}]*\})\s*from\s*["']([^"']+)["']/g)].some((m) => 是装配(路径, m[1]))) return true;
    const 名们 = [...净.matchAll(/\b(?:import\s*(\*\s*as\s+[^\s;]+|\{[^}]*\})\s*from\s*|(?:const|let)\s*(\{[^}]*\}|[^\s=]+)\s*=\s*(?:await\s+import|require)\s*\(\s*)["'`]([^"'`]+)["'`]/g)]
      .filter((m) => 是装配(路径, m[3]))
      .flatMap((m) => (m[1] ?? m[2]).replace(/^\*\s*as\s+|[{}]/g, "").split(",").map((x) => x.trim().split(/\s+as\s+|\s*:\s*/).at(-1)!).filter(Boolean));
    const 出口 = [...净.matchAll(/\bexport\s*\{([^}]*)\}(?!\s*from)|\bexport\s+default\s+([^\s;(]+)\s*;|\bexport\s+(?:const|let|var)\s+[^=;\n]+=\s*([^\s;(.[]+)\s*;/g)]
      .flatMap((m) => (m[1] ?? m[2] ?? m[3]).split(",").map((x) => x.trim().split(/\s+as\s+/)[0]));
    return 出口.some((x) => 名们.includes(x));
  }).map((x) => x.路径).sort();
}

type 包表 = Record<string, { 匹配: string[]; 除外: string[] }>;

/** 页面层（src/app、src/actions、src/components）里能引装配表的文件 */
const 可引装配表的页面 = [
  "src/actions/feishu-connect-actions.ts", // 飞书连接的动作从 settings/org-actions.ts 搬来（T-1798）
  "src/actions/finance-people-actions.ts", // 财务指定人的动作从 settings/org-actions.ts 搬来（T-1798）
  "src/actions/notice-actions.ts",
  "src/actions/project-settle-actions.ts", // 结算动作从 projects/actions.ts 搬来（T-1798）
  "src/actions/project-followup-actions.ts", // 记项目沟通三个动作从 projects/actions.ts 搬来（T-1798）
  "src/app/(app)/customers/CustomerForm.tsx",
  "src/app/(app)/customers/[id]/CustomerDetail.tsx",
  "src/app/(app)/customers/[id]/actions.ts",
  "src/app/(app)/customers/[id]/history-actions.ts",
  "src/app/(app)/customers/[id]/history-data.ts",
  "src/app/(app)/customers/[id]/page.tsx",
  "src/app/(app)/customers/board-actions.ts",
  "src/app/(app)/customers/form-data-action.ts",
  "src/app/(app)/customers/handover-accept.ts",
  "src/app/(app)/customers/import-actions.ts", // 导入新建的客户要记渠道来访，渠道包没装就不记（T-1629）
  "src/app/(app)/customers/page.tsx",
  "src/app/(app)/customers/pool-actions.ts", // 查重领取带新渠道要记来访，渠道包没装就不记（T-1629）
  "src/app/(app)/dashboard/HomeTodoGroup.tsx",
  "src/app/(app)/dashboard/apply-by-card.ts",
  "src/app/(app)/dashboard/apply.ts",
  "src/app/(app)/dashboard/dots-actions.ts",
  "src/app/(app)/dashboard/page.tsx",
  "src/app/(app)/layout.tsx",
  "src/app/(app)/projects/[id]/ProjectAttachUpload.tsx",
  "src/app/(app)/projects/[id]/ProjectContractsCard.tsx",
  "src/app/(app)/projects/[id]/ProjectDetail.tsx",
  "src/app/(app)/projects/[id]/ProjectExtras.tsx",
  "src/app/(app)/projects/[id]/ProjectFillRequired.tsx",
  "src/app/(app)/projects/[id]/load-menus.ts",
  "src/app/(app)/projects/[id]/load.ts",
  "src/app/(app)/projects/[id]/page.tsx",
  "src/app/(app)/projects/actions.ts",
  "src/app/(app)/projects/board-page.tsx",
  "src/app/(app)/projects/new/wizard-data.ts",
  "src/app/(app)/projects/review-card-actions.ts",
  "src/app/(app)/settings/EnterpriseImportTab.tsx",
  "src/app/(app)/settings/OrgSyncCard.tsx",
  "src/app/(app)/settings/OrgTab.tsx",
  "src/app/(app)/settings/ProjectSettingsTab.tsx",
  "src/app/(app)/settings/SettingsBody.tsx",
  "src/app/(app)/settings/SettingsView.tsx",
  "src/app/(app)/settings/actions.ts",
  "src/app/(app)/settings/audit-customer-actions.ts",
  "src/app/(app)/settings/audit-fee-more-actions.ts",
  "src/app/(app)/settings/member-status-actions.ts", // 点「恢复」时还财务的到账提醒，同 settings/actions.ts 那条恢复路（T-1741）
  "src/app/(app)/settings/paste-switch-actions.ts",
  "src/app/(app)/settings/seg/DetailSwitches.tsx",
  "src/app/(app)/settings/seg/FeatureSwitches.tsx",
  "src/app/api/attachments/[id]/route.ts",
  "src/app/api/attachments/access.ts",
  "src/app/api/attachments/route.ts",
  "src/app/login/actions.ts",
  "src/app/login/page.tsx",
  "src/components/CoachRecorder/CoachRecUpload.tsx",
  "src/components/FollowAttachments.tsx",
  "src/components/ProposalCard.tsx",
  "src/components/project/ProjectInlineField.tsx",
  "src/components/project/detail-note.tsx",
];
const 是页面 = (路径: string) => /^src\/(app|actions|components)\//.test(路径);
export function 页面引装配表的(们: readonly 文件[]): string[] {
  return [...new Set(引用(们).filter(([路径, 到]) => 是装配表(到) && 是页面(路径)).map(([路径]) => 路径))].sort();
}

/** 文件归哪几个包；匹配、除外写的是 src 下路径的前缀或整条路径。空 = 底座（src/app、src/components 下的算装配） */
export function 归包(p: string, 表: 包表): string[] {
  const q = p.slice("src/".length);
  return Object.keys(表).filter((n) => 表[n].匹配.some((x) => q.startsWith(x)) && !表[n].除外.some((x) => q.startsWith(x)));
}

/** 表和代码对不上的：匹配、除外里没有对应文件的条目，和同时归两个包的文件 */
export function 表的错(路径们: readonly string[], 表: 包表): string[] {
  const 空的 = Object.entries(表).flatMap(([n, v]) =>
    [...v.匹配, ...v.除外].filter((x) => !路径们.some((p) => p.startsWith(`src/${x}`))).map((x) => `${n}：没有 src/${x}`),
  );
  const 重的 = 路径们.filter((p) => 归包(p, 表).length > 1).map((p) => `${p}：同时归 ${归包(p, 表).join("、")}`);
  return [...空的, ...重的];
}

/** 「底座 → 包」「页面 → 包」「包 → 别的包」各几处。装配层引包、包引底座不算 */
export function 越包(们: readonly 文件[], 表: 包表): Record<string, number> {
  const 有 = new Set(们.map((x) => x.路径));
  const 数 = new Map<string, number>();
  for (const [路径, 到] of 引用(们)) {
    if (装配表们.includes(路径)) continue;
    const 实 = ["", ".ts", ".tsx", "/index.ts", "/index.tsx"].map((e) => 到 + e).find((p) => 有.has(p));
    const 它 = 实 && 归包(实, 表)[0];
    if (!它) continue;
    const 我 = 归包(路径, 表)[0] ?? (是页面(路径) ? "页面" : "底座"); // 页面：不归任何包的 src/app、src/actions、src/components
    if (我 !== 它) 数.set(`${我} → ${它}`, (数.get(`${我} → ${它}`) ?? 0) + 1);
  }
  return Object.fromEntries([...数].sort(([a], [b]) => (a < b ? -1 : 1)));
}

/** 每对互相引用的块 → 引用少的那个方向有几处。只数 import … from、export … from、import("…") 里写死的路径 */
export function 互相引用(们: readonly 文件[]): Record<string, number> {
  const 数 = new Map<string, number>();
  for (const [路径, 到] of 引用(们)) {
    if (装配表们.includes(路径)) continue;
    const 我 = 归块(路径);
    const 它 = 归块(目录们.has(到) ? `${到}/index` : 到);
    if (它 !== 我) 数.set(`${我} → ${它}`, (数.get(`${我} → ${它}`) ?? 0) + 1);
  }
  const 出: Record<string, number> = {};
  for (const [k, n] of 数) {
    const [甲, 乙] = k.split(" → ");
    const 反 = 数.get(`${乙} → ${甲}`);
    if (甲 < 乙 && 反) 出[`${甲} ↔ ${乙}`] = Math.min(n, 反);
  }
  return Object.fromEntries(Object.entries(出).sort(([a], [b]) => (a < b ? -1 : 1)));
}

const 目录们 = new Set<string>();
function 全部(d: string): 文件[] {
  目录们.add(d);
  return readdirSync(d, { withFileTypes: true }).flatMap((x) => {
    const p = `${d}/${x.name}`;
    if (x.isDirectory()) return p === "src/generated" ? [] : 全部(p);
    return /\.(tsx?|css)$/.test(x.name) ? [{ 路径: p, 正文: readFileSync(p, "utf8") }] : []; // 样式也归包：底座页面不许直接引包里的样式
  });
}

export function 差(现: Record<string, number>, 基: Record<string, number>): { 新的: string[]; 多了: string[]; 少了: string[] } {
  const 键 = [...new Set([...Object.keys(现), ...Object.keys(基)])];
  return {
    新的: 键.filter((k) => 现[k] && !基[k]),
    多了: 键.filter((k) => 基[k] && (现[k] ?? 0) > 基[k]).map((k) => `${k}：${基[k]} → ${现[k]}`),
    少了: 键.filter((k) => 基[k] && (现[k] ?? 0) < 基[k]).map((k) => `${k}：${基[k]} → ${现[k] ?? 0}`),
  };
}

describe("块和块的界线", () => {
  it("没有新的互相引用，已有的只减不增", () => {
    const 现 = 互相引用(全部("src"));
    if (process.env.BLOCK_BOUNDARY_WRITE === "1") return writeFileSync("tests/block-boundary-baseline.json", JSON.stringify(现, null, 2) + "\n");
    const d = 差(现, 基线);
    expect(d.新的, "这几对块原来不互相引用，现在互相引用了：把共用的那段挪到更底下的块，或由调用方传进来").toEqual([]);
    expect(d.多了, "这几对块之间引用少的那个方向又多了").toEqual([]);
    expect(d.少了, "拆掉了几处，把 tests/block-boundary-baseline.json 里的数一起调小（归 0 就删掉那行）").toEqual([]);
  });

  it("会红：新的一对、多一处、少一处都认得出；单向引用不管", () => {
    const f = (路径: string, ...到: string[]): 文件 => ({ 路径, 正文: 到.map((x) => `import { a } from "${x}";`).join("\n") });
    const 单向 = [f("src/lib/甲/a.ts", "@/lib/乙/b")];
    expect(互相引用(单向)).toEqual({});
    const 互 = [...单向, f("src/lib/乙/b.ts", "../甲/a")];
    expect(互相引用(互)).toEqual({ "lib/乙 ↔ lib/甲": 1 });
    expect(差(互相引用(互), {}).新的).toEqual(["lib/乙 ↔ lib/甲"]);
    expect(差({ x: 2 }, { x: 1 }).多了).toEqual(["x：1 → 2"]);
    expect(差({}, { x: 1 }).少了).toEqual(["x：1 → 0"]);
    expect(互相引用([f("src/lib/甲/a.ts", "@/lib/乙/b"), { 路径: "src/lib/乙/b.ts", 正文: 'const x = await import("@/lib/甲/a");' }])).toEqual({ "lib/乙 ↔ lib/甲": 1 });
  });
});

describe("底座和包的界线（归属表 tests/pack-map.json）", () => {
  it("归属表对得上代码；底座引包、包引别的包只减不增", () => {
    const 们 = 全部("src");
    expect(表的错(们.map((x) => x.路径), 归属表.包), "tests/pack-map.json 和代码对不上：文件搬走、改名要改表；一个文件只能归一个包").toEqual([]);
    const 现 = 越包(们, 归属表.包);
    if (process.env.BLOCK_BOUNDARY_WRITE === "1") return writeFileSync("tests/pack-boundary-baseline.json", JSON.stringify(现, null, 2) + "\n");
    const d = 差(现, 包基线们);
    expect(d.新的, "原来没有这个方向的引用：底座不引包、包不引别的包，把共用的那段挪到底座，或由装配层传进来").toEqual([]);
    expect(d.多了, "这个方向的引用又多了").toEqual([]);
    expect(d.少了, "拆掉了几处，跑一次 BLOCK_BOUNDARY_WRITE=1 把 tests/pack-boundary-baseline.json 调小").toEqual([]);
  });

  it("装配表只有名单里的底座文件能引；它引出去的不算越界", () => {
    expect(引装配表的(全部("src")), "底座要接功能包，走 src/lib/pack-slots 的插口；不许随手引装配表").toEqual(可引装配表的底座);
    const 多一个 = [{ 路径: "src/lib/底/c.ts", 正文: 'import { a } from "@/packs/assembly";' }, { 路径: "src/app/页/page.tsx", 正文: 'import { a } from "@/packs/assembly";' }];
    expect(引装配表的(多一个)).toEqual(["src/lib/底/c.ts"]);
    const 接线 = [{ 路径: 装配表们[0], 正文: 'import { a } from "@/lib/甲/a";' }, { 路径: "src/lib/甲/a.ts", 正文: "" }];
    expect(越包(接线, { 甲: { 匹配: ["lib/甲/"], 除外: [] } })).toEqual({});
  });

  it("页面层能引装配表的只有另一份名单", () => {
    expect(页面引装配表的(全部("src"))).toEqual(可引装配表的页面);
  });

  it("反引号动态 import、require、带注释的 import 也认得出", () => {
    const 段 = [
      "const a = await import(`@/packs/assembly`);",
      'const b = require("@/packs/assembly");',
      'const c = await import(/* 晚点载 */ "@/packs/assembly");',
      'const d = await import(\n  // 晚点载\n  "@/packs/assembly");',
      'import { e } from /* 注 */ "@/packs/assembly";',
    ];
    const 们 = 段.map((正文, i) => ({ 路径: `src/lib/底/${i}.ts`, 正文 }));
    expect(引装配表的(们)).toEqual(们.map((x) => x.路径));
  });

  it("除装配层外谁也不许再导出登记表", () => {
    expect(再导出登记表的(全部("src"))).toEqual([]);
    const 段 = [
      'export { 通知判表 } from "@/packs/assembly";',
      'export * from "../../packs/assembly";',
      'import { 通知判表 } from "@/packs/assembly";\nexport { 通知判表 as 表 };',
      'import { 通知判表 as 判们 } from "@/packs/assembly";\nexport const 表 = 判们;',
      'const { 装着 } = await import("@/packs/assembly");\nexport default 装着;',
    ];
    const 们 = 段.map((正文, i) => ({ 路径: `src/lib/底/${i}.ts`, 正文 }));
    expect(再导出登记表的(们)).toEqual(们.map((x) => x.路径));
    expect(再导出登记表的([{ 路径: "src/lib/底/用.ts", 正文: 'import { 装着 } from "@/packs/assembly";\nexport const 行 = () => 装着("财务");' }])).toEqual([]);
  });

  const 表: 包表 = { 甲: { 匹配: ["lib/甲/"], 除外: ["lib/甲/switch.ts"] }, 乙: { 匹配: ["lib/乙/", "app/乙/"], 除外: [] } };
  const f = (路径: string, ...到: string[]): 文件 => ({ 路径, 正文: 到.map((x) => `import { a } from "${x}";`).join("\n") });
  const 甲 = f("src/lib/甲/a.ts");
  const 乙 = f("src/lib/乙/b.ts");
  const 开关 = f("src/lib/甲/switch.ts");
  const 全 = [甲.路径, 乙.路径, 开关.路径, "src/app/乙/page.tsx"];

  it("甲包引乙包、底座单向引包，新增一处都红", () => {
    const 包引包 = 越包([f(甲.路径, "@/lib/乙/b"), 乙], 表);
    expect(差(包引包, {}).新的).toEqual(["甲 → 乙"]);
    const 一处 = 越包([f("src/lib/底/c.ts", "../甲/a"), 甲], 表);
    expect(差(一处, {}).新的).toEqual(["底座 → 甲"]);
    const 两处 = 越包([f("src/lib/底/c.ts", "../甲/a", "@/lib/甲/a"), 甲], 表);
    expect(差(两处, 一处).多了).toEqual(["底座 → 甲：1 → 2"]);
  });

  it("页面引包按「页面」记，动态 import 也算", () => {
    const 动态 = { 路径: "src/components/壳.tsx", 正文: 'const b = await import("@/lib/乙/b");' };
    expect(越包([f("src/app/页/page.tsx", "@/lib/甲/a"), 动态, 甲, 乙], 表)).toEqual({ "页面 → 乙": 1, "页面 → 甲": 1 });
  });

  it("装配表引包、包引底座、底座引除外的开关，不算", () => {
    expect(越包([f(装配表们[0], "@/lib/甲/a"), 甲], 表)).toEqual({});
    expect(越包([f(甲.路径, "@/lib/底/c"), f("src/lib/底/c.ts", "@/lib/甲/switch"), 开关], 表)).toEqual({});
  });

  it("少了没调小基线要红；表里写了没有的路径、一个文件归两个包也红", () => {
    expect(差({}, { "底座 → 甲": 1 }).少了).toEqual(["底座 → 甲：1 → 0"]);
    expect(表的错(全, 表)).toEqual([]);
    expect(表的错(全, { ...表, 丙: { 匹配: ["lib/没有/"], 除外: [] } })).toEqual(["丙：没有 src/lib/没有/"]);
    expect(表的错(全, { ...表, 丙: { 匹配: ["lib/甲/a.ts"], 除外: [] } })).toEqual(["src/lib/甲/a.ts：同时归 甲、丙"]);
  });
});
