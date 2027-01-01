/**
 * 待认领提醒（E-885，开关默认关）：口径和天数见 pending-claim-remind-core.ts。
 *
 * 钟上每天北京 08:30 起一遍（早间提醒时刻）（Setting 水位，一天一次）：待认领的项目按负责人数「起算满几天」，
 * 当天有项目恰好满 14 / 21 / 28…天的负责人，收一条站内通知「你有 X 个待认领超过 14 天」（进每天那一轮飞书汇总，同一人一条）；
 * 点进去是项目页「待认领」筛选（?pc=14）。满 28 天的再抄给直属上级；渠道运营名下的发给市场管理。
 * 只提醒：不改归属、不进公海、不算持有。开关关着 = 一条不发、一行不写。
 */
import { prisma } from "@/lib/prisma"; import { 记夜扫没跑 } from "@/lib/telemetry/job-error";
import type { Prisma } from "@/generated/prisma";
import { getSetting, setSetting } from "@/lib/settings";
import { beijingDay } from "@/lib/business-clock";
import { 看全部 } from "@/lib/team-scope";
import { 待认领条件 } from "@/lib/project-core/pending-claim";
import { 还在走 } from "@/lib/project-core/pending-claim-db";
import { 算持有底 } from "@/lib/project-core/db";
import { 读组织 } from "@/lib/biz-core/org";
import { 能力, 能力表 } from "@/lib/capability";
import { 视图中跳过 } from "@/lib/biz-core/view-as";
import { 在一轮里, 列项, type 汇总种 } from "./digest-round";
import { 分段查 } from "@/lib/biz-core/chunk-400";
import { 刷新公司自定日 } from "@/lib/biz-core/cn-workday";
import { 过了早间提醒时刻 } from "@/lib/biz-core/morning-notice-time";
import { 只代收一位停用者, 离职交接链接 } from "./offboard-notice-link";
import {
  上抛天数, 提醒天数, 待认领提醒开关key, 待认领提醒水位key, 待认领提醒起点key, 待认领筛参数,
  满N天的界, 满几天, 今天命中, 补扫间隔, 起算时刻, 谁收, 是销售管理,
} from "@/lib/biz-core/pending-claim-remind-core";

export const 待认领提醒kind = "待认领";

export async function 待认领提醒开着(): Promise<boolean> {
  return (await getSetting<boolean>(待认领提醒开关key)) === true;
}

/** 打开时刻；开着但没记（不应出现）时当没有 = 不起算 */
export async function 读打开时刻(): Promise<Date | null> {
  const v = await getSetting<string>(待认领提醒起点key);
  const d = typeof v === "string" ? new Date(v) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
}

/** 拨开关：打开时记下此刻（运行时取），关掉不动起点（再打开会重记）。调用方先做权限和操作日志 */
export async function 写待认领提醒开关(on: boolean, 现在: Date = new Date()): Promise<void> {
  if (on) await setSetting(待认领提醒起点key, 现在.toISOString());
  await setSetting(待认领提醒开关key, on);
}

/** 还没人真接手的、还在走的项目（线索 / 商机，同持有口径去掉「待认领」那一条） */
export const 待认领在走条件 = (): Prisma.ProjectWhereInput => ({ AND: [算持有底, 还在走, 待认领条件()] });

/**
 * 项目页「待认领」筛选的 where（pc=1 / pc=14）。pc=14：起算时刻满 14 天 = 打开时刻和建档时刻都在界内；
 * 开关关着 / 没记打开时刻 / 还没满的 = 一条不列
 */
export async function 待认领筛条件(pc: "1" | "14", 现在: Date = new Date()): Promise<Prisma.ProjectWhereInput> {
  const base = 待认领在走条件();
  if (pc === "1") return base;
  const 打开 = (await 待认领提醒开着()) ? await 读打开时刻() : null; // 关着时调用方已把 pc=14 当没填；这里兜底一条不列
  const 界 = 满N天的界(提醒天数, 现在);
  if (!打开 || 打开.getTime() >= 界.getTime()) return { id: { in: [] } };
  return { AND: [base, { createdAt: { lt: 界 } }] };
}

export const 待认领提醒种: 汇总种 = {
  种: "待认领", 类名: "待认领超时", kind: 待认领提醒kind,
  文: (条们) => ({ 标题: `待认领提醒 ${条们.length} 条`, 正文: 列项(条们).join("\n"), 链接: `/projects?${待认领筛参数}=${提醒天数}` }),
};

export const 过了提醒时刻 = 过了早间提醒时刻; // 免打扰结束（默认 08:30），和每日汇总同一个判断

type 人汇总 = { 自己: number; 渠运: Map<string, number>; 抄: Map<string, number>; 代收: Map<string, { 满14: number; 满28: number }> };

export type 待认领提醒明细 = { 通知: number };

/** 扫一遍：开关开着、过了 08:30、今天还没扫成才扫。从不抛给外层之外（外层 盯夜扫任务 兜）。返回新记几条站内通知 */
export async function 钟上待认领提醒(现在: Date = new Date()): Promise<待认领提醒明细> {
  const 空 = { 通知: 0 };
  if (!能力(能力表.项目)) { 记夜扫没跑("待认领提醒"); return 空; }
  await 刷新公司自定日(); // 早间提醒时刻 = 免打扰结束，先读到位
  if (!过了提醒时刻(现在)) { 记夜扫没跑("待认领提醒"); return 空; }
  if (!(await 待认领提醒开着())) { 记夜扫没跑("待认领提醒"); return 空; }
  const 今 = beijingDay(现在);
  const 水位 = await getSetting<string>(待认领提醒水位key);
  if (水位 === 今) return 空;
  if (await 视图中跳过()) { 记夜扫没跑("待认领提醒"); return 空; }
  const 打开 = await 读打开时刻();
  if (!打开) { 记夜扫没跑("待认领提醒"); return 空; }
  const 间隔 = 补扫间隔(水位, beijingDay(打开), 今); // 只读一次水位。从没扫过：按打开日算（头几天一次没扫到也不漏第 14 天）；水位落后很久：封顶 6，只补最近 6 天内跨过的坎（恢复当天仍可能多数人命中，保证的是不永久漏提、同一个坎不重复，见 待认领间隔封顶）

  const 行们 = await 看全部(() => prisma.project.findMany({ where: { ...待认领在走条件(), ownerId: { not: "" } }, select: { ownerId: true, createdAt: true } }));
  const 按人 = new Map<string, { 满14: number; 满28: number; 命中: boolean }>();
  for (const r of 行们) {
    if (!r.ownerId) continue;
    const 天 = 满几天(起算时刻(r.createdAt, 打开), 现在);
    if (天 < 提醒天数) continue;
    const g = 按人.get(r.ownerId) ?? { 满14: 0, 满28: 0, 命中: false };
    g.满14++;
    if (天 >= 上抛天数) g.满28++;
    if (今天命中(天, 间隔)) g.命中 = true;
    按人.set(r.ownerId, g);
  }

  const org = await 读组织();
  const 收 = new Map<string, 人汇总>();
  const 取 = (id: string) => { let s = 收.get(id); if (!s) { s = { 自己: 0, 渠运: new Map(), 抄: new Map(), 代收: new Map() }; 收.set(id, s); } return s; };
  for (const [负责人, g] of 按人) {
    if (!g.命中) continue;
    const { 给, 抄, 渠运 } = 谁收(org, 负责人);
    for (const u of 给) {
      if (u === 负责人) 取(u).自己 = g.满14; // 渠运兼市场管理：自己那行用本人写法
      else if (渠运) 取(u).渠运.set(负责人, g.满14);
      else 取(u).代收.set(负责人, { 满14: g.满14, 满28: g.满28 }); // 负责人已停用：上级代收，如实写满几天的数
    }
    if (g.满28 > 0) for (const u of 抄) 取(u).抄.set(负责人, g.满28);
  }

  const 用户们 = await 分段查([...new Set([...收.keys(), ...按人.keys()])], (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true, active: true } }));
  const 在职们 = new Set(用户们.filter((u) => u.active).map((u) => u.id));
  const 名 = (id: string) => 用户们.find((u) => u.id === id)?.name ?? "同事";
  let 通知 = 0;
  await 在一轮里(async (轮) => {
    for (const [u, s] of 收) {
      if (!在职们.has(u)) continue;
      const 行: string[] = [];
      if (s.自己) 行.push(`你有 ${s.自己} 个待认领超过 ${提醒天数} 天，${是销售管理(org, u) ? "请跟进或分下去" : "请尽快跟进"}`);
      for (const [人, n] of s.渠运) 行.push(`渠道运营 ${名(人)} 名下有 ${n} 个待认领超过 ${提醒天数} 天`);
      for (const [人, n] of s.抄) 行.push(`${名(人)} 名下有 ${n} 个待认领超过 ${上抛天数} 天仍没动（抄送你）`);
      for (const [人, { 满14, 满28 }] of s.代收) {
        行.push(满28 === 0 ? `${名(人)} 名下有 ${满14} 个待认领超过 ${提醒天数} 天（账号已停用，需你代为安排）`
          : 满14 === 满28 ? `${名(人)} 名下有 ${满28} 个待认领超过 ${上抛天数} 天仍没动（账号已停用，需你代为安排）`
          : `${名(人)} 名下有 ${满14} 个待认领超过 ${提醒天数} 天，其中 ${满28} 个超过 ${上抛天数} 天仍没动（账号已停用，需你代为安排）`);
      }
      if (!行.length) continue;
      // 链接带负责人，点进去的范围和通知说的人一致：只有自己 = 自己；只有一位被抄 / 渠运 = 那位（抄送行说的是超 28 天，筛选是超 14 天，点进去条数 ≥ 通知数）；多人混合不带
      const 只一人 = s.自己 > 0 && !s.渠运.size && !s.抄.size && !s.代收.size ? u : !s.自己 && s.渠运.size + s.抄.size + s.代收.size === 1 ? [...s.渠运.keys(), ...s.抄.keys(), ...s.代收.keys()][0] : "";
      const 总 = s.自己 + [...s.渠运.values(), ...s.抄.values(), ...[...s.代收.values()].map((x) => x.满14)].reduce((a, b) => a + b, 0);
      const 代收停用者 = 只代收一位停用者(s);
      const link = 代收停用者 ? 离职交接链接(代收停用者) : `/projects?${待认领筛参数}=${提醒天数}${只一人 ? `&ownerId=${encodeURIComponent(只一人)}` : ""}`;
      通知 += await 轮.记([u], 待认领提醒种, `待认领 ${总} 个`, {
        kind: 待认领提醒kind, title: s.自己 ? `你有 ${s.自己} 个待认领超过 ${提醒天数} 天` : `待认领提醒：${总} 个超过 ${提醒天数} 天`,
        body: 行.join("\n"), link, key: `pcr:${今}:${u}`,
      });
    }
  });
  await setSetting(待认领提醒水位key, 今);
  return { 通知 };
}
