/**
 * T-1856 守门：接收时限（几时提醒、几时收回）只许 src/lib/biz-core/overdue-clock.ts、src/lib/enterprise/reply-overdue.ts、reply-overdue-origin.ts 三个文件算。
 * 别处要钟点就调它们：没联系上的加时用 加时起 + 加时后收回（旧算法传 顺延后收回于），首次跟进链用 首条转出到期 / 首条步后，
 * 约了回复时间的链用 超时转出到期。页面、组件里只许拿算好的时刻做减法显示还剩多久。
 *
 * 按写法认，下面这些算命中（认的是行，注释不算）：
 *   1. 同一行里有 callbackAt / remindedAt，又做了加法或写了 60_000
 *   2. 写死的 30 分钟（30 * 60_000、30 * 60 * 1000、30 * 分、1_800_000）
 *   3. 时刻 + N 分钟 / N 小时；或 + 名字里带 分钟、小时、minutes、hours 的变量 * 毫秒数（从设置里取了再加）
 *   4. 拿 首条步分钟 / 超时转出分钟 自己做加法、乘法
 *   5. dayjs 式的 .add(N, "minute" / "hour")
 *   6. 倒着写的：60_000 * 30；时刻 + 60_000 * N
 *   7. setMinutes / setHours 的参数里做加法
 *   8. 相减后和写死的 N 分钟 / N 小时比大小（N 是数字，或变量名带 接收、收回）
 *   9. SQL 里的分钟、小时间隔（interval、make_interval）
 * 认不出的：相减比较时右边是别名常量或别的名字的变量（撤销、缓存、限频几十处都这么写，认了全是误伤）；
 * 先把毫秒数存进别名常量、时长又不是 30 分钟的；1800e3 这类科学计数；addMinutes 之类别的库函数；拆成几行、时刻和单位不在一句里的。
 *
 * 例外按文件记命中行数：新文件不许出现，清单内超过记录即红，少于记录（陈旧）也红。
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 根 = path.join(process.cwd(), "src");
const 唯一出处 = new Set(["lib/biz-core/overdue-clock.ts", "lib/enterprise/reply-overdue.ts", "lib/enterprise/reply-overdue-origin.ts"]);

const 字尾 = "(?![\\w\\u4e00-\\u9fff])";
const 单位 = `(?:60_?000|60\\s*\\*\\s*1_?000|3_?600_?000|(?:分|小时|时|分钟毫秒|小时毫秒)${字尾})`;
const 名 = "[\\w$.?!\\u4e00-\\u9fff]";
/** 倒着写时打头的单位 */
const 头单位 = `(?<![\\w$.\\u4e00-\\u9fff])${单位}`;
/** 北京时区换算（+8 小时后马上按 ISO / UTC 读出来）不是时限 */
const 非换时区 = "(?![^;\\n]*?\\+\\s*8\\s*\\*\\s*3_?600_?000\\s*\\)\\s*\\.(?:toISOString|getUTC))" +
  "(?![^;\\n]*?\\+\\s*3_?600_?000\\s*\\*\\s*8\\s*\\)\\s*\\.(?:toISOString|getUTC))";
const 写法: RegExp[] = [
  /^(?=.*\b(?:callbackAt|remindedAt)\b)(?=.*(?:(?<![+'"`])\+(?![+='"`])|60_?000)).*$/gm,
  new RegExp(`(?<![\\w.])(?:30\\s*\\*\\s*(?:60_?000|60\\s*\\*\\s*1_?000|分${字尾})|1_?800_?000)(?!\\w)`, "g"),
  new RegExp(`${非换时区}(?:getTime\\(\\)|valueOf\\(\\)|Date\\.now\\(\\))\\s*\\+\\s*[^;,?:{}]*?\\*\\s*${单位}`, "g"),
  new RegExp(`\\+\\s*\\(?\\s*${名}*(?:分钟|小时|[Mm]inutes|[Hh]ours)${名}*\\s*\\)?\\s*\\*\\s*${单位}`, "g"),
  /(?:\+\s*(?:首条步分钟|超时转出分钟)|(?:首条步分钟|超时转出分钟)\s*[*+])/g,
  /\.add\(\s*(?:[^();]|\([^()]*\))+?,\s*["'`](?:minutes?|hours?|m|h)["'`]\s*\)/g,
  new RegExp(`(?<![\\w$.\\u4e00-\\u9fff])(?:60_?000|60\\s*\\*\\s*1_?000|分)\\s*\\*\\s*30(?![\\w.])`, "g"),
  new RegExp(`${非换时区}(?:getTime\\(\\)|valueOf\\(\\)|Date\\.now\\(\\))\\s*\\+\\s*[^;,?:{}]*?${头单位}\\s*\\*`, "g"),
  new RegExp(`\\+\\s*\\(?\\s*${头单位}\\s*\\*\\s*${名}*(?:分钟|小时|[Mm]inutes|[Hh]ours)`, "g"),
  /\.set(?:UTC)?(?:Minutes|Hours)\([^;\n]*?(?<![+'"`])\+(?![+='"`])/g,
  new RegExp(`(?<![=\\-])-(?![-=>])[^;\\n<>=&|]*?(?:[<>]=?)\\s*(?:(?:\\d[\\d_]*\\s*\\*\\s*)+${单位}|${名}*(?:接收|收回)${名}*\\s*\\*\\s*${单位})`, "g"),
  /\binterval\s+'[^'\n]*(?:minute|hour|分钟|小时)[^'\n]*'|'[^'\n]*(?:minutes?|hours?)\s*'\s*::\s*interval|\bmake_interval\s*\([^)\n]*\b(?:mins|hours)\s*(?:=>|:=)/gi,
];

/** 返回命中的行（同一行中了几种写法只算一行） */
function 命中行(源码: string): string[] {
  const 净 = 源码
    .replace(/(^|[\s{(;])\/\*[\s\S]*?\*\//gm, (段, 前: string) => 前 + 段.replace(/[^\n]/g, ""))
    .replace(/(^|[^:\\])\/\/.*$/gm, "$1");
  const 行 = 净.split("\n");
  const 中 = new Set<number>();
  for (const 正则 of 写法) for (const m of 净.matchAll(正则)) 中.add(净.slice(0, m.index).split("\n").length - 1);
  return [...中].sort((a, b) => a - b).map((i) => 行[i].trim());
}

/** 相对 src 的路径 -> [命中行数, 理由] */
const 例外: Record<string, [number, string]> = {
  // 和接收时限沾边的合法用处
  "lib/enterprise/no-reach.ts": [3, "补凭据分钟的窗口两处（记录多久内补凭据才算数）；停表结束把 callbackAt / remindedAt 整体后挪停掉的时长一处"],
  "lib/enterprise/stop-clock-settings.ts": [3, "按人停表的引擎（加时后收回 就是调它）：按分钟往后走一步、停表走不满时重走 首条步分钟、到点可执行 传步长"],
  "lib/enterprise/recording/rec.ts": [1, "录音草稿的 remindedAt：草稿保留几天，和线索无关"],
  // 别的业务的时限，不决定线索几时收回
  "lib/enterprise/follow-attach-del.ts": [1, "沟通附件本人可删窗口"],
  "lib/enterprise/follow-perm.ts": [1, "本人改沟通窗口"],
  "lib/enterprise/merge-request.ts": [1, "合并申请被拒后多久能再提"],
  "lib/enterprise/notice-live.ts": [1, "通知里回复提醒的提前量"],
  "lib/enterprise/reply-notice.ts": [1, "约定回复时间前的提前提醒，只圈哪些快到点"],
  "lib/biz-core/repeat-todo-clock.ts": [2, "重复咨询二选一待办的钟（E-1001、E-1003），另一套口径，不决定线索接收时限"],
  "lib/enterprise/share-confirm-core.ts": [1, "共享确认申请几时作废"],
  "lib/biz-core/blocker.ts": [1, "卡点的期限按天数"],
  "lib/project/lead-verify-creator.ts": [1, "线索核实里建单人的 90 分钟窗口"],
  "lib/project/process-note.ts": [1, "过程备注本人可改窗口"],
  "lib/shared-ws/dataset.ts": [1, "演示造数"],
  "packs/feishu/lib/feishu-undo-window.ts": [1, "飞书卡片撤销窗口"],
  "components/FollowAttachments.tsx": [1, "沟通附件本人可删截止（刚传的还没有服务端截止）"],
  // 相减后和写死的时长比，但比的不是线索接收
  "lib/enterprise-import/sync.ts": [1, "通讯录等定时同步「每小时」一次的间隔（55 分钟）"],
  "lib/project-core/blocker-rules.ts": [1, "沟通记录下一步时间过了 3 天内外的提示文字，只决定显示哪句"],
  "lib/biz-core/required-block.ts": [1, "必填拦截统计里停留超过 24 小时的计数"],
  // 北京时区 / 日界换算，正则排不掉
  "lib/agent/follow-not-future.ts": [1, "算北京第几天"],
  "lib/biz-core/pending-claim-remind-core.ts": [1, "待确认提醒的北京日界"],
  "lib/biz-core/credit.ts": [1, "时区换算"],
  "lib/paste-upload.ts": [1, "时区换算"],
  "packs/feishu/lib/feishu-receipt-names.ts": [1, "时区换算"],
  // 恰好也是 30 分钟的缓存、限频、超时、撤销时长
  "lib/enterprise/ai-balance-low.ts": [1, "查余额间隔"],
  "lib/biz-core/credit-meter.ts": [1, "点数预扣超时退回"],
  "lib/enterprise/dedupe-claim.ts": [1, "刚领取的查重窗口"],
  "lib/biz-core/quiet-hours.ts": [1, "免打扰按半小时切段"],
  "lib/enterprise/recording/rec-asr-settings.ts": [1, "清临时文件"],
  "lib/enterprise/recording/rec-read.ts": [1, "样例有效期"],
  "lib/enterprise/recording/rec-shrink.ts": [2, "录音压缩超时、放多久才压"],
  "lib/enterprise/soft-delete.ts": [1, "清理失败重试间隔"],
  "lib/import/staging.ts": [1, "导入暂存保留时长"],
  "lib/biz-core/owner-log-db.ts": [1, "负责人变更撤销时限"],
  "lib/research/ent-limits.ts": [1, "调研客户锁超时"],
  "lib/enterprise/upstream-alert.ts": [1, "告警邮件间隔"],
  "lib/use-count-client.ts": [1, "页面使用计数去重"],
  "packs/feishu/lib/feishu-reply-name.ts": [1, "飞书回复有效期"],
  "packs/feishu/lib/feishu-wrong-customer.ts": [1, "刚写错客户可改的窗口"],
};

function 走(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === "generated" || e.name === "node_modules") continue;
      走(p, out);
    } else if (/\.(ts|tsx)$/.test(e.name)) out.push(p);
  }
  return out;
}

describe("接收时限只许一处算", () => {
  it("认得出别处自己算收回时刻", () => {
    for (const 句 of [
      "const 收回于 = new Date(约.callbackAt.getTime() + 30 * 60_000);",
      "const 收回于 = dayjs(约.remindedAt).valueOf() + 首条步分钟 * 分;",
      "const 转走于 = new Date(起.getTime() + 30 * 60_000);",
      "const 半小时 = 30 * 60 * 1000;",
      "const 转走于 = new Date(起.getTime() + 2 * 3600_000);",
      "const 转走于 = new Date(起.getTime() + 8 * 3600_000);",
      "const 转走于 = new Date(起.getTime() + 设置.接收分钟 * 60_000);",
      "const 转走于 = 起毫秒 + cfg.acceptMinutes * 60_000;",
      "const 转走于 = new Date(起.getTime()\n  + N * 60_000);",
      "<span>{短时刻(new Date(行.remindedAt.getTime() + 时限))}</span>",
      'const 转走于 = dayjs(起).add(30, "minute").toDate();',
      'const 转走于 = dayjs(起).add(设置.接收时长(), "hour");',
      "const 半小时 = 60_000 * 30;",
      "const 转走于 = new Date(起.getTime() + 60_000 * N);",
      "const 转走于 = 起毫秒 + 60_000 * cfg.acceptMinutes;",
      "转走于.setMinutes(转走于.getMinutes() + 30);",
      "d.setHours(d.getHours() + N);",
      "if (Date." + "now() - 起 > 60 * 60_000) 收回();",
      "const 过了 = 现在.getTime() - 起.getTime() >= 接收分钟 * 60_000;",
      "await db.$queryRaw`SELECT x WHERE t < now" + "() - interval '30 minutes'`;",
      "const 句 = `t + make_interval(mins => ${N})`;",
    ]) expect(命中行(句), 句).toHaveLength(1);
  });

  it("只做减法显示、时区换算、注释不算", () => {
    for (const 句 of [
      "const 剩 = Math.ceil((收回于.getTime() - Date." + "now()) / 60_000);",
      "<span>还剩 {Math.max(0, Math.floor((到期 - now) / 60_000))} 分钟</span>",
      "const 日 = new Date(t.getTime() + 8 * 3600_000).toISO" + "String().slice(0, 10);",
      "// 提醒 + 30 * 60_000 后收回\n/* callbackAt + 30 分钟 */",
      "const 话 = `${首条步分钟} 分钟未跟进`;",
      'const 到期 = dayjs(起).add(3, "day");',
      "const 五分钟 = 60_000 * 300;",
      "const 日 = new Date(t.getTime() + 3600_000 * 8).toISO" + "String();",
      "界.setHours(0, 5, 0, 0);",
      "const 过了 = 现在 - 点过 > 撤销分钟 * 60_000;",
      "const 长 = (a: number) => a > 60 * 60_000;",
      "const 句 = `t > now" + "() - interval '7 days'`;",
    ]) expect(命中行(句), 句).toEqual([]);
  });

  it("src 里只有这几个出处和例外清单里有这些写法，例外没有陈旧项", () => {
    const 实际: Record<string, string[]> = {};
    for (const f of 走(根)) {
      const rel = path.relative(根, f).split(path.sep).join("/");
      if (唯一出处.has(rel)) continue;
      const 行 = 命中行(fs.readFileSync(f, "utf8"));
      if (行.length) 实际[rel] = 行;
    }
    const 多了 = Object.entries(实际).filter(([k, v]) => v.length > (例外[k]?.[0] ?? 0)).map(([k, v]) => `${k}: ${v.join(" ‖ ")}`);
    const 陈旧 = Object.entries(例外).filter(([k, [n]]) => (实际[k]?.length ?? 0) < n).map(([k, [n]]) => `${k}: ${实际[k]?.length ?? 0} < ${n}`);
    expect(多了, "接收时限只许一处算：没联系上的加时调 reply-overdue-origin.ts 的 加时起 / 加时后收回（旧算法传 顺延后收回于），首次跟进链调 overdue-clock.ts 的 首条转出到期，约了回复时间的链调 超时转出到期；确实不是接收时限，在本测试的例外清单里写明理由").toEqual([]);
    expect(陈旧, "例外清单有陈旧项，把行数改小或删掉").toEqual([]);
  });
});
