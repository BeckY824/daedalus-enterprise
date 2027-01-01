/**
 * 上下级第一步「只改看」（E-1228）上线前报数：只读一份库，给每个有下级的账号算「改前看得到几条、改后几条」，按入口分列，一行不写。
 *
 *   npx tsx scripts/ent-subordinate-read-diff.ts <库文件> [输出 CSV]
 *
 * 只出登录名（User.email）和计数，不出真名、不出客户 / 项目名。库文件只读打开（node:sqlite readOnly）；连带 import 的 lib/prisma 被指到临时空库，不碰传入的库；仍建议对备份副本跑。
 * 改前 = 原口径（读 = 写 + 每个虚线下属和他的实线下属）；改后 = 现在代码里的 组织范围of（含混合链）。两边别的路径（条线、停用前上级链、兼看全部）相同。
 *
 * 入口与计数（电脑、手机、首页 AI、导出、附件走同一个客户读范围，只列一列；各入口读的是同一个限定，上线后用同一批数核）：
 *   客户（列表 / 手机 / 首页 AI / 导出 / 附件）= 负责人在读范围里、没删、不在公海的客户数
 *   项目列表                                   = 负责人在读范围里、没删、不在公海的项目数
 *   统计看板（复盘 / 首页卡选人）              = 能选的人数（含自己）
 *   卡点                                       = 卡点可见人名下、不在公海的项目的卡点数（改前 = 我的下属们_改 原口径，实线与虚线都按业务线滤；改后 = 我的下属们，经虚线的不按线滤；只数按负责人认的那一路，创建人 / 认领 / 组员另几路不数）
 *   教练主题可发                               = 能以「虚线上级」身份发主题的项目数（负责人在经虚线里、不在实线里）
 * 注：只含「看」范围变化；写范围不变，脚本不统计。
 */
import { DatabaseSync } from "node:sqlite";
import { writeFileSync } from "node:fs";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// 下面几个模块会连带 import lib/prisma（初始化时对 DATABASE_URL 那份库写 PRAGMA）：先把它指到一份临时空库，再动态 import，绝不碰传进来的库
process.env.DATABASE_URL = `file:${join(mkdtempSync(join(tmpdir(), "sub-read-diff-")), "dummy.db")}`;
process.env.CRM_ENTERPRISE = "1";
const [库, 出] = process.argv.slice(2);
if (!库) {
  console.error("用法：npx tsx scripts/ent-subordinate-read-diff.ts <库文件> [输出 CSV]");
  process.exit(2);
}
const 只读打开 = DatabaseSync as unknown as new (路径: string, 选项: { readOnly: boolean }) => DatabaseSync;
const db = new 只读打开(库, { readOnly: true });

async function main() {
const { 建组织, 填组织设置, 回收站副手键, 只看某人键, 系统管理员标记键, 无主线索复核人键, 可标已开票键, 实线下属, 虚线下属, 全部下级 } = await import("@/lib/project-core/org-core");
const { 组织范围of } = await import("@/lib/enterprise/visibility");
const { 复盘负责人of } = await import("@/lib/project/board-member");
const { 我的下属们, 我的下属们_改 } = await import("@/lib/project/blocker");
const { 条线范围of, 按线范围of } = await import("@/lib/enterprise/line-viewer");

  const users = db.prepare(`SELECT id, email, role, active, title FROM User`).all() as { id: string; email: string; role: string; active: number; title: string | null }[];
  const members = db.prepare(`SELECT userId, deptId, bizRole, line, managerId, dottedManagerId, noSettings FROM EntMember`).all() as { userId: string; deptId: string | null; bizRole: string; line: string | null; managerId: string | null; dottedManagerId: string | null; noSettings: number }[];
  const depts = db.prepare(`SELECT id, name, parentId, sort FROM EntDept`).all() as { id: string; name: string; parentId: string | null; sort: number }[];
  const 设 = (key: string) => (db.prepare(`SELECT value FROM Setting WHERE key = ?`).get(key) as { value?: string } | undefined)?.value ?? null;
  const org = 填组织设置(
    建组织(users.map((u) => ({ ...u, active: !!u.active })), members.map((m) => ({ ...m, noSettings: !!m.noSettings })), depts),
    设(回收站副手键), 设(只看某人键), 设(系统管理员标记键), 设(无主线索复核人键), 设(可标已开票键),
  );
  const 登录名 = new Map(users.map((u) => [u.id, u.email]));

  /** 按负责人数：客户 / 项目（没删、不在公海）；一次读成 owner → 数，之后按集合求和 */
  const 客户数 = new Map<string, number>();
  for (const r of db.prepare(`SELECT salesOwnerId AS o, COUNT(*) AS n FROM Customer WHERE deletedAt IS NULL AND salesOwnerId IS NOT NULL AND id NOT IN (SELECT customerId FROM CustomerPool) GROUP BY salesOwnerId`).all() as { o: string; n: number }[]) 客户数.set(r.o, r.n);
  const 项目数 = new Map<string, number>();
  for (const r of db.prepare(`SELECT ownerId AS o, COUNT(*) AS n FROM Project WHERE deletedAt IS NULL AND pooledAt IS NULL GROUP BY ownerId`).all() as { o: string; n: number }[]) 项目数.set(r.o, r.n);
  const 卡点数 = new Map<string, number>();
  for (const r of db.prepare(`SELECT p.ownerId AS o, COUNT(*) AS n FROM EntBlocker b JOIN Project p ON p.id = b.projectId WHERE p.deletedAt IS NULL AND p.pooledAt IS NULL GROUP BY p.ownerId`).all() as { o: string; n: number }[]) 卡点数.set(r.o, r.n);
  const 求和 = (m: Map<string, number>, 人们: Iterable<string>, 排除自己?: string) => { let s = 0; for (const x of 人们) if (x !== 排除自己) s += m.get(x) ?? 0; return s; };

  type 行 = { 登录名: string; 入口: string; 改前: number; 改后: number };
  const 结果: 行[] = [];
  let 有下级的人数 = 0;
  for (const u of users) {
    if (!u.active) continue;
    const 下级 = 全部下级(org, u.id);
    if (!下级.实线.size && !下级.经虚线.size) continue;
    有下级的人数++;
    const 范围 = 组织范围of(org, null, u.id);
    if (!范围) continue; // 看全部的（总管理 / 系统管理员 / 管理员）：不受影响
    const 现读 = new Set(范围.读 ?? 范围.写);
    // 原口径多出来的那批 = 经虚线里「原来就是虚线下属或其实线下属」的；新增 = 其余的经虚线（排除本来另有路径看得到的：写、条线 / 按线本线成员）
    const 原虚线 = new Set<string>();
    for (const d of 虚线下属(org, u.id)) for (const x of [d, ...实线下属(org, d)]) 原虚线.add(x);
    const 另路 = new Set<string>([...范围.写, ...(条线范围of(org, u.id)?.写人们 ?? []), ...(按线范围of(org, u.id)?.写人们 ?? []), ...原虚线]);
    for (const [离职, 上] of org.离职上级 ?? []) if (范围.写.includes(上)) 另路.add(离职);
    const 新增 = new Set([...下级.经虚线].filter((x) => !另路.has(x) && 现读.has(x)));
    const 前读 = new Set([...现读].filter((x) => !新增.has(x)));
    const 加 = (入口: string, 改前: number, 改后: number) => 结果.push({ 登录名: 登录名.get(u.id) ?? u.id, 入口, 改前, 改后 });
    加("客户（电脑列表 / 手机 / 首页 AI / 导出 / 附件）", 求和(客户数, 前读), 求和(客户数, 现读));
    加("项目列表", 求和(项目数, 前读), 求和(项目数, 现读));
    const 看板 = 复盘负责人of(org, u.id);
    加("统计看板（能选的人数）", 看板 ? 看板.length - 新增.size : 0, 看板 ? 看板.length : 0);
    const 卡点现 = 我的下属们(org, u.id);
    // 改前 = 我的下属们_改（和卡点认领 / 完成同一份原口径：实线按线滤 + 虚线下属和其实线下属按线滤），不再从「改后」倒推（倒推在经虚线不再按线滤之后会漏报）
    const 卡点前 = 我的下属们_改(org, u.id);
    加("卡点（按负责人认的一路）", 求和(卡点数, 卡点前), 求和(卡点数, 卡点现));
    const 主题前 = new Set([...原虚线].filter((x) => !下级.实线.has(x)));
    const 主题后 = new Set([...下级.经虚线].filter((x) => !下级.实线.has(x)));
    加("教练主题可发（虚线上级身份）", 求和(项目数, 主题前, u.id), 求和(项目数, 主题后, u.id));
  }

  const 变了 = 结果.filter((r) => r.改前 !== r.改后);
  const 变的人 = new Set(变了.map((r) => r.登录名));
  console.log(`有下级的在职账号 ${有下级的人数} 个；至少一个入口数字变了的 ${变的人.size} 个；变了的格子 ${变了.length} 个（看全部的角色不受影响，不在表里）`);
  console.log("登录名\t入口\t改前\t改后\t涨幅");
  for (const r of 变了.sort((a, b) => a.登录名.localeCompare(b.登录名) || a.入口.localeCompare(b.入口))) console.log(`${r.登录名}\t${r.入口}\t${r.改前}\t${r.改后}\t+${r.改后 - r.改前}`);
  if (出) {
    writeFileSync(出, "登录名,入口,改前,改后\n" + 结果.map((r) => `${r.登录名},${r.入口.replace(/,/g, "，")},${r.改前},${r.改后}`).join("\n") + "\n");
    console.log(`全部 ${结果.length} 行（含没变的）已写 ${出}`);
  }
}
void main();
