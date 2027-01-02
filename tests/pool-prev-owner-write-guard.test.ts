/**
 * 守卫（E-417 包 1，迁移 20261203220000）：仓里每一处写 pool-release 留痕的地方，都要同时写 poolPrevOwnerId（最近一次放进公海时的原负责人）。
 * 源码扫描，不连库：src 和 scripts 里凡是出现 "pool-release" 字样的文件都必须在下面归类——
 *   写  = 自己写这一列（含必须出现的记号）；
 *   走公共写法 = 只通过 记转让 / 记换负责人 写留痕，列由公共函数写；
 *   读  = 只读留痕或只在注释里提到（断言里面没有 create / createMany / INSERT 写 pool-release）；
 *   豁免 = 一次性脚本，写明理由。
 * 新加的文件提到 pool-release 没归类就红：要么写列，要么归到读 / 走公共写法并想清楚。
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "..");

function 扫(dir: string, 出: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "generated" || e.name === "node_modules") continue;
    const f = path.join(dir, e.name);
    if (e.isDirectory()) 扫(f, 出);
    else if (/\.(ts|tsx|mjs|cjs|js)$/.test(e.name)) 出.push(path.relative(ROOT, f));
  }
  return 出;
}

/**
 * 写 / 走公共写法的文件把写形态的次数钉死（多一处就红，逼着人去看有没有同时写列）。
 * 扫不到的：不写 "pool-release" 字面量、从常量取 kind 再传给 转让痕 / 记转让 / 记换负责人 的新写法——这种要靠 review，
 * 所以不要这样写（要加一处就改这张表，让守卫看得见）。
 */
type 形态 = { re: RegExp; n: number; /** true = 这一处是「直接写留痕」，必须各有一次 记放回人 / 记客户放回人 / 直接写列 对上 */ 对应?: boolean };
/** 字面量 "pool-release" 在文件里出现的总次数（不管换行、先赋值再写、createMany，多写一处就红）；无主留痕( 同理 */
const 字面量总数: Record<string, { 总: number; 无主留痕?: number }> = {
  "src/lib/flows/timeout-reclaim.ts": { 总: 1 }, // T-1798 从 project/db 搬来的 超时回收
  "src/lib/flows/release-to-pool.ts": { 总: 1 }, // T-1798 从 project/db 搬来的 放回公海
  "src/lib/biz-core/owner-trace-write.ts": { 总: 3 }, // T-1798 从 project/db 搬来的 记转让、记放回人
  "src/lib/enterprise/offboard-move.ts": { 总: 1 },
  "src/lib/enterprise-import/project-target.ts": { 总: 3, 无主留痕: 3 }, // 定义 1 + 调用 2
  "src/lib/biz-core/owner-log-db.ts": { 总: 6 },
  "src/lib/enterprise/pool-owner-backfill.ts": { 总: 1 },
  "src/lib/enterprise/pool-link.ts": { 总: 2 },
  "src/lib/enterprise/owner-fix-e1157.ts": { 总: 1 },
  "src/lib/enterprise-import/apply.ts": { 总: 2 },
  "scripts/ent-x147-nurture-backfill.ts": { 总: 1 },
};
const 写: Record<string, { 形态: 形态[]; 放回人: RegExp; 放回人次数: number }> = {
  // 记转让 里 kind 是变量，pool-release 时调 记放回人（一处）；调用方只传 "pool-release"，次数钉死
  "src/lib/flows/timeout-reclaim.ts": {
    形态: [
      { re: /转让痕\([^\n]*"pool-release"/g, n: 0 },
      { re: /记转让\([^\n]*"pool-release"/g, n: 1 },
      { re: /kind: "pool-release"/g, n: 0 },
    ],
    放回人: /await 记放回人\(/g, 放回人次数: 0,
  },
  "src/lib/flows/release-to-pool.ts": {
    形态: [
      { re: /转让痕\([^\n]*"pool-release"/g, n: 0 },
      { re: /记转让\([^\n]*"pool-release"/g, n: 1 },
      { re: /kind: "pool-release"/g, n: 0 },
    ],
    放回人: /await 记放回人\(/g, 放回人次数: 0,
  },
  "src/lib/biz-core/owner-trace-write.ts": {
    形态: [
      { re: /转让痕\([^\n]*"pool-release"/g, n: 0 },
      { re: /kind === "pool-release"\) await 记放回人\(/g, n: 1, 对应: true },
      { re: /kind: "pool-release"/g, n: 0 },
    ],
    放回人: /await 记放回人\(/g, 放回人次数: 1,
  },
  "src/lib/enterprise/offboard-move.ts": {
    形态: [{ re: /转让痕\([^\n]*"pool-release"/g, n: 1, 对应: true }, { re: /kind: "pool-release"/g, n: 0 }],
    放回人: /await 记放回人\(/g, 放回人次数: 1,
  },
  "src/lib/enterprise-import/project-target.ts": {
    形态: [
      { re: /projectNodeLog\.create\(\{ data: 无主留痕\(/g, n: 2, 对应: true },
      { re: /转让痕\([^\n]*"pool-release"/g, n: 0 },
      { re: /kind: "pool-release"/g, n: 1 }, // 无主留痕 里那一处
    ],
    放回人: /await 记放回人\(/g, 放回人次数: 2,
  },
  // 记换负责人 里 kind 是变量，pool-release 时调 记客户放回人（一处）；kind: "pool-release" 的 4 处都是读（where）
  "src/lib/biz-core/owner-log-db.ts": {
    形态: [
      { re: /customerOwnerLog\.create(Many)?\(/g, n: 1 },
      { re: /kind === "pool-release"\) \{\s*await 记客户放回人\(/g, n: 1, 对应: true },
      { re: /kind: "pool-release"/g, n: 4 },
    ],
    放回人: /await 记客户放回人\(/g, 放回人次数: 1,
  },
  "src/lib/enterprise/pool-owner-backfill.ts": {
    形态: [{ re: /customerOwnerLog\.create\([\s\S]{0,300}kind: "pool-release"/g, n: 1, 对应: true }],
    放回人: /poolPrevOwnerId: c\.salesOwnerId/g, 放回人次数: 1,
  },
  // T-0668 公海补建：项目列和留痕的 fromOwnerId 都写 原主（= 客户的 poolPrevOwnerId，空的保持空）
  "scripts/ent-x147-nurture-backfill.ts": {
    形态: [{ re: /kind: "pool-release"[^\n]*fromOwnerId: 原主/g, n: 1, 对应: true }],
    放回人: /poolPrevOwnerId: 原主/g, 放回人次数: 1,
  },
};
/** 只通过 记转让 / 记换负责人 写，次数钉死，必须真的调到它们 */
const 走公共写法: Record<string, { re: RegExp; n: number }> = {
  "src/lib/enterprise/owner-fix-e1157.ts": { re: /(记转让|记换负责人)\([^\n]*"pool-release"/g, n: 1 }, // E-1157 退公海在事务里：记转让 pool-release 内部写 poolPrevOwnerId；回滚按快照还原该列
  "src/lib/enterprise/pool-link.ts": { re: /(记转让|记换负责人)\([^\n]*"pool-release"/g, n: 2 },
  "src/lib/enterprise-import/apply.ts": { re: /记换负责人\([^\n]*"pool-release"/g, n: 1 },
};
const 豁免: Record<string, string> = {
  "scripts/ent-x147-record-only-backfill.ts": "一次性导入脚本（已跑完）：直接插 pool-release 且 fromOwnerId 恒为 null，新列默认就是 null，值一致",
};
const 读 = new Set([
  // 每周放回名单（T-1914）：名单只读放回留痕；另外三个是引用 weekly-pool-release 模块带到的字样，都不写
  "src/lib/enterprise/weekly-pool-release.ts",
  "src/app/(app)/settings/weekly-pool-release-actions.ts",
  "src/app/(app)/settings/seg/WeeklyPoolRelease.tsx",
  "src/lib/flows/nightly.ts",
  "src/lib/project-core/db.ts", // 转让痕（T-1798 从 project/db 搬来）：只拼行不写库，"pool-release" 只在 kind 类型里
  "src/packs/channels/lib/credit-load.ts", // 撞单归属：只在查询里读进公海的时刻，不写（T-1629）
  "src/lib/enterprise/repeat-inquiry-v1-run.ts", // 重复咨询：只查客户是不是在公海里，不写（T-1629）
  "src/lib/enterprise/handover-average-send.ts", // 离职平均移交判线：只在查询里读 pool-release 的原负责人，不写（T-1752）
  "src/lib/enterprise/handover-split.ts", // 分线交接判线：只读 pool-release 的原负责人，不写（T-1734）
  "src/lib/enterprise/offboard-handover.ts", // 离职交接判线：只在查询条件里读 pool-release 的原负责人，不写（T-1734）
  "src/lib/biz-core/release-reason.ts", // 只在文件头注释里提到，拼回收原因的话，不写（T-1798）
  "src/lib/biz-core/reason-write.ts", // 退回公海的手写原因登待归类：只读刚写下的放回留痕，不写（T-1086）
  "src/lib/enterprise/customer-list-query.ts",
  "src/app/(app)/settings/audit-words.ts", // 操作日志动作名的中文对照表，不写留痕
  "scripts/backfill-direct-assign-202611.cjs",
  "scripts/check-invariants.mjs",
  "src/app/(app)/customers/[id]/history-data.ts",
  "src/actions/handover-actions.ts",
  "src/app/(app)/customers/pool-actions.ts",
  "src/app/(app)/pool/actions.ts",
  "src/app/(app)/projects/cold-choice-actions.ts", // 冷项目三选一入口的放回：只 import 记放回留痕，本身不写留痕；放回调 lib/flows/release-to-pool.ts 放回公海（跳过每日额度，写列照旧）
  "src/actions/project-actions.ts", // 只 import 记放回留痕（pool-release-trace），本身不写留痕；放回调 lib/flows/release-to-pool.ts 放回公海
  "src/app/(app)/projects/[id]/ProjectDetail.tsx",
  "src/app/(app)/projects/[id]/load.ts",
  "src/lib/agent/query.ts",
  "src/packs/channels/lib/channel-dash-db.ts",
  "src/packs/channels/lib/channel-dash.ts",
  "src/lib/biz-core/coach-scope-closed.ts", // 教练范围：只读结束后第一条转让 / pool-release 留痕的原负责人，不写
  "src/lib/biz-core/cust-status-undo.ts",
  "src/lib/flows/delete-request.ts", // 删除申请失效判定：只读最近一条 pool-release 的操作人（系统收回的保留），不写（T-1025）
  "src/lib/biz-core/line-viewer.ts",
  "src/lib/biz-core/cross-line-confirm.ts", // 跨线确认：只读 pool-release 的原负责人判公海对象算哪条线，不写（T-1752）
  "src/lib/biz-core/merge-moved-logs.ts",
  "src/lib/enterprise/notice-sources.ts",
  "src/lib/enterprise/pool-prev-owner-backfill.ts", // 回填脚本的逻辑：读最近一条 pool-release 回填，只写列、不写留痕
  "src/lib/enterprise/restore-count.ts", // 撤销公海重建入池时刻：只读最近一条 pool-release，不写（T-0875）
  "src/lib/enterprise/pool-say.ts", // 分配回避那句：只读最近一条 pool-release 的动手人，不写（T-0983）
  "src/lib/biz-core/lost-tasks.ts", // 丢单收待办：只把 pool-release 传给 不跟着转的提醒 当筛选条件，不写留痕
  "src/lib/enterprise/pool-mine-gone.ts", // 只读「从我手里进的公海」，不写（T-0942）
  "src/lib/enterprise/pool-prev-owner-compare.ts", // 对拍的旧算法集合：只读最近一条 pool-release（去掉导入写的），不写
  "src/lib/project-core/pool-rules.ts",
  "src/lib/enterprise/pool-undo.ts",
  "src/lib/enterprise/restore-inactive-owner.ts",
  "src/lib/biz-core/return-cooldown-db.ts", // 只读留痕推「被收回人名单」（E-926 二），不写
  "src/lib/enterprise/owner-same-line-pick.ts", // 1212A-70c：只读 pool-release 的原负责人判公海对象算哪条线，不写
  "src/lib/biz-core/own-project-follow.ts", // 记沟通时项目已转走 / 进公海：只读流转痕认「以前是我负责的」，不写（T-1562）
  "src/lib/biz-core/owner-same-line.ts", // 1212A-70：只读 pool-release 的原负责人判公海客户 / 项目算哪条线，不写
  "src/lib/biz-core/import-history-read.ts", // 历史待补的名单：只读留痕，不写
  "src/lib/biz-core/return-cooldown.ts", // 纯函数：留痕行转收回事件，不写
  "src/lib/enterprise/tri-state-db.ts",
  "src/lib/biz-core/tri-state-label.ts",
  "src/lib/biz-core/unbuilt-record.ts",
  "src/lib/enterprise/unified-pool-db.ts",
  "src/lib/enterprise/unified-pool-sql.ts", // 别线切分 SQL 只读 pool-release 判线（1212A-64），不写
  "src/lib/enterprise/unified-pool.ts",
  "src/lib/biz-core/offboard-db.ts",
  "src/lib/owner-log.ts",
  "src/lib/biz-core/carry-tasks.ts",
  "src/lib/project/import-history-db.ts", // 只读最近一条 pool-release 标「导入未沟通放回」，不写
  "src/lib/project/node-log-text.ts",
  "src/lib/biz-core/pool-owner.ts",
  "src/lib/project-core/pool-owner.ts",
  "src/packs/board/lib/review-card.ts", // 只读节点日志里的 pool-release 翻成「放回公海」文字，不写
  "src/lib/project-core/recycle-count.ts",
  "src/lib/enterprise/why-qa-core.ts", // 「为什么？」纯函数：只把留痕种类枚举转成句子，不写
  "src/app/(app)/customers/[id]/history-why-actions.ts", // 「为什么？」只读留痕，不写
  "src/packs/board/lib/review-card.ts", // 复盘卡：只读最近一条 pool-release 判原负责人回避，不写
]);

const 源 = (f: string) => fs.readFileSync(path.join(ROOT, f), "utf8");
const 提到 = [...扫(path.join(ROOT, "src")), ...扫(path.join(ROOT, "scripts"))].filter((f) => 源(f).includes("pool-release")).sort();

describe("每处写 pool-release 都要同时写 poolPrevOwnerId（迁移 20261203220000）", () => {
  it("提到 pool-release 的文件都已归类（新文件没归类 = 红）", () => {
    const 已归 = new Set([...Object.keys(写), ...Object.keys(走公共写法), ...Object.keys(豁免), ...读]);
    expect(提到.filter((f) => !已归.has(f))).toEqual([]);
    // 归类里的文件不能已经不存在或不再提到（改名了要同步）
    expect([...已归].filter((f) => !提到.includes(f))).toEqual([]);
  });

  for (const [f, { 形态: 们, 放回人, 放回人次数 }] of Object.entries(写)) {
    it(`${f} 写形态的次数钉死，且和 记放回人 / 写列的次数对上（多一处就红）`, () => {
      const 次 = (re: RegExp) => 源(f).match(re)?.length ?? 0;
      for (const { re, n } of 们) expect({ 形态: re.source, 次数: 次(re) }).toEqual({ 形态: re.source, 次数: n });
      expect(次(放回人)).toBe(放回人次数);
      expect(们.filter((x) => x.对应).reduce((和, x) => 和 + x.n, 0)).toBe(放回人次数);
    });
  }

  for (const [f, { 总, 无主留痕 }] of Object.entries(字面量总数)) {
    it(`${f} 里 "pool-release" 字面量总次数钉死（跨行 / createMany / 先赋值再写也拦得住）`, () => {
      expect(源(f).match(/"pool-release"/g)?.length ?? 0).toBe(总);
      if (无主留痕 !== undefined) expect(源(f).match(/无主留痕\(/g)?.length ?? 0).toBe(无主留痕);
    });
  }
  it("字面量总数表覆盖所有写 / 走公共写法的文件", () => {
    expect(Object.keys(字面量总数).sort()).toEqual([...Object.keys(写), ...Object.keys(走公共写法)].sort());
  });

  for (const [f, { re, n }] of Object.entries(走公共写法)) {
    it(`${f} 只走 记转让 / 记换负责人 写（列由公共函数写），次数钉死`, () => {
      expect(源(f).match(re)?.length ?? 0).toBe(n);
      expect(源(f)).not.toMatch(/(projectNodeLog|customerOwnerLog)\.create/);
      expect(源(f)).not.toMatch(/INSERT INTO "(ProjectNodeLog|CustomerOwnerLog)"/);
    });
  }

  for (const f of 读) {
    it(`${f}（读）没有写 pool-release 留痕的地方`, () => {
      const t = 源(f);
      expect(t).not.toMatch(/转让痕\([^\n]*"pool-release"/);
      expect(t).not.toMatch(/(记转让|记换负责人)\([^\n]*"pool-release"/);
      expect(t).not.toMatch(/INSERT INTO "(ProjectNodeLog|CustomerOwnerLog)"/i);
      // create / createMany 后面 600 字以内出现 pool-release（含 kind: "pool-release"）
      for (const m of t.matchAll(/(projectNodeLog|customerOwnerLog)\.create(Many)?\(/g)) {
        expect(t.slice(m.index!, m.index! + 600), `${f} 里 ${m[0]} 附近出现 pool-release`).not.toContain("pool-release");
      }
    });
  }

  it("公共函数里的列写法没被改掉：记转让 / 记换负责人 都调了 记放回人 / 记客户放回人，写的是 poolPrevOwnerId", () => {
    expect(源("src/lib/biz-core/owner-trace-write.ts")).toMatch(/data: \{ poolPrevOwnerId: 人 \}/);
    expect(源("src/lib/biz-core/owner-log-db.ts")).toMatch(/data: \{ poolPrevOwnerId: 人 \}/);
    expect(源("src/lib/biz-core/owner-trace-write.ts")).toMatch(/限定层回避条件会挡住刚进公海的行/);
    expect(源("src/lib/biz-core/owner-trace-write.ts")).not.toMatch(/退回按留痕/);
    expect(源("src/lib/biz-core/owner-log-db.ts")).toMatch(/不再过上限退回按留痕/);
    const 离职 = 源("src/lib/biz-core/offboard-db.ts");
    expect(离职).toMatch(/有意保留/);
    expect(离职).toMatch(/不是回避读取/);
    expect(离职).toMatch(/公海客户原负责人是\(db, \[id\]\)/);
    const 放 = 源("src/app/(app)/customers/pool-actions.ts");
    expect(放).not.toMatch(/记客户放回人/);
    expect(放).toMatch(/: \(await prisma\.customerPool\.createMany\(\{ data: 能放\.map/);
  });

  // 不写放回留痕的两条进公海的路（E-417 包 2 起回避只认 poolPrevOwnerId，这两条不补列就等于原负责人不回避）：
  // 「按天掉公海」（pool-db.ts 按天扫）和「清负责人开关」关着时的 客户进公海清负责人（pool-link.ts）。次数钉死，多一处少一处都红
  it("按天掉公海（pool-db.ts）：createMany 进公海后写列，次数 1，放回人 = 入池前的负责人 salesOwnerId", () => {
    const t = 源("src/lib/enterprise/pool-db.ts");
    expect(t.match(/customerPool\.createMany\(/g)?.length ?? 0).toBe(1);
    expect(t.match(/await 记客户放回人\(/g)?.length ?? 0).toBe(1);
    expect(t).toMatch(/记客户放回人\(prisma, 要掉\.map\(\(c\) => \(\{ id: c\.id, 从: c\.salesOwnerId \}\)\)\)/);
    expect(t).toMatch(/select: \{ id: true, salesOwnerId: true \}/);
  });

  it("清负责人开关关着（pool-link.ts 客户进公海清负责人）：不记留痕但写列，次数 1，占位账号写空", () => {
    const t = 源("src/lib/enterprise/pool-link.ts");
    expect(t.match(/await 记客户放回人\(/g)?.length ?? 0).toBe(1);
    expect(t).toMatch(/if \(!公海规则\.进公海清负责人\) \{\s*await 记客户放回人\(tx, 们\.map\(\(c\) => \(\{ id: c\.id, 从: c\.salesOwnerId === 占位 \? null : c\.salesOwnerId \}\)\)\);\s*return;/);
    // 开关开着的那条路仍经 记换负责人 写 pool-release（它里面写列）
    expect(t.match(/记换负责人\([^\n]*"pool-release"/g)?.length ?? 0).toBe(1);
  });

  it("所有往 CustomerPool 里加行的地方都已盘点（新加一处就红，要么写列、要么写明为什么不用）", () => {
    // 盘点：写列的 = 放进公海（pool-actions 企业版分支，经 客户进公海清负责人）、离职放公海（offboard-move，同）、三态自动进公海（tri-state-db，同）、恢复停用负责人（restore-inactive-owner，同）、
    //   按天掉公海（pool-db，企业版和非企业版都写：入池前的负责人留在列上）、导入无主客户入池（enterprise-import/apply.ts，经 记换负责人）；
    //   不用写的 = 项目放回带出的客户（pool-link.ts 单项目客户跟进公海，调 客户进公海清负责人）、合并客户搬公海行（customer-merge）、导入撤销还原（revert）、撤销放进公海里重建、
    //   非企业版手动放进公海（pool-actions.ts 放进公海 里企业版() 为假的那条 createMany）：拦原负责人() 只在企业版生效，这条路负责人留在客户上、回避不读列，所以不写。和按天扫不是同一入口
    const 预期: Record<string, number> = {
      "src/app/(app)/customers/pool-actions.ts": 3,
      "src/lib/enterprise/pool-db.ts": 2, // createMany + 撞主键时逐条 upsert
      "src/lib/enterprise/offboard-move.ts": 1,
      "src/lib/enterprise/restore-inactive-owner.ts": 1,
      "src/lib/enterprise/pool-link.ts": 1,
      "src/lib/enterprise/tri-state-db.ts": 1,
      "src/lib/enterprise/customer-merge.ts": 1,
      "src/lib/enterprise-import/apply.ts": 2,
      "src/lib/enterprise-import/revert.ts": 1,
    };
    const 实际: Record<string, number> = {};
    for (const f of 扫(path.join(ROOT, "src"))) {
      const n = 源(f).match(/customerPool\.(create|createMany|upsert)\(/g)?.length ?? 0;
      if (n) 实际[f] = n;
    }
    expect(实际).toEqual(预期);
  });

  it("所有调用 记放回留痕 的入口都已盘点，且都走会写 poolPrevOwnerId 的放回路径（含 0b5593a67 审批后放回）", () => {
    const 预期: Record<string, number> = {
      "src/app/(app)/customers/pool-actions.ts": 2, // 放进公海核心 + 照申请人放回（0b5593a67 审批通过后执行）
      "src/actions/project-actions.ts": 1, // 放回项目公海
      "src/app/(app)/projects/cold-choice-actions.ts": 1, // 冷项目三选一的放回（E-990 不限量不审批，同一个 放回公海，写列照旧）
    };
    const 实际: Record<string, number> = {};
    for (const f of 扫(path.join(ROOT, "src"))) {
      if (f === "src/lib/enterprise/pool-release-trace.ts") continue;
      const n = 源(f).match(/记放回留痕\(/g)?.length ?? 0;
      if (n) 实际[f] = n;
    }
    expect(实际).toEqual(预期);
    expect(源("src/app/(app)/customers/pool-actions.ts")).toMatch(/放进公海连项目\(/);
    expect(源("src/app/(app)/customers/pool-actions.ts")).toMatch(/await 以谁的身份\(u\.id, \(\) => 放回公海\(/);
    expect(源("src/actions/project-actions.ts")).toMatch(/await 放回公海\(/);
  });

  it("所有把 Project.pooledAt 写成非空进公海的地方都已盘点（新加一处就红）", () => {
    // timeout-reclaim.ts (超时回收 → 记转让)、release-to-pool.ts (放回公海 → 记转让)、pool-link.ts (客户名下在推项目进公海 → 记转让)、offboard-move.ts (离职放进公海 → 记放回人)、
    // project-target.ts (无主项目进公海 / 改项目 → 记放回人)、pool-undo.ts (撤销项目领取回到原公海，poolPrevOwnerId 未被清过)
    const 预期: Record<string, number> = {
      "src/lib/flows/timeout-reclaim.ts": 1,
      "src/lib/flows/release-to-pool.ts": 1,
      "src/lib/enterprise/pool-link.ts": 1,
      "src/lib/enterprise/offboard-move.ts": 1,
      "src/lib/enterprise-import/project-target.ts": 2,
      "src/lib/enterprise/pool-undo.ts": 1,
      "src/lib/enterprise/owner-fix-e1157.ts": 1, // E-1157 退公海在事务里（回滚走 owner-fix-snap.ts 按快照还原，不在这里写 pooledAt）
    };
    const 实际: Record<string, number> = {};
    for (const f of 扫(path.join(ROOT, "src"))) {
      const t = 源(f);
      let n = 0;
      for (const m of t.matchAll(/\.project\.(update|updateMany|create)\(/g)) {
        const 结尾 = t.indexOf(";", m.index!);
        const 块 = t.slice(m.index!, 结尾 > m.index! ? 结尾 : m.index! + 2500);
        const dataIdx = 块.indexOf("data:");
        if (dataIdx < 0) continue;
        const 写段 = 块.slice(dataIdx);
        for (const p of 写段.matchAll(/\bpooledAt:\s*([^,\n}]+)/g)) {
          if (!/^(null|true|Date\b|\{|p\.pooledAt)\b/.test(p[1].trim())) n++;
        }
      }
      if (n) 实际[f] = n;
    }
    expect(实际).toEqual(预期);
  });

  it("豁免的都写了理由", () => {
    for (const [, 理由] of Object.entries(豁免)) expect(理由.length).toBeGreaterThan(8);
  });
});
