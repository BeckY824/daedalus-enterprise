#!/usr/bin/env node
/* eslint-disable @typescript-eslint/no-require-imports -- 总控在服务器上直接用 node 跑的 CommonJS 只读脚本（node:sqlite），不依赖应用代码，不进打包 */
/**
 * 上下级第二步（E-1226 市场管理那一圈并入「逐级、含虚线」）上线前报影响：只读一份库，一行不写。
 *
 *   node scripts/ent-updown2-impact.cjs <库文件> [输出 CSV]
 *
 * 只出登录名（User.email）和计数，不出真名、不出客户 / 项目名。库文件用 node:sqlite 只读打开（readOnly）。
 * 纯 JS、不引业务代码：下面「全部下级」是 src/lib/project-core/org-core.ts 全部下级 的同算法镜像，
 * tests/ent-updown2-impact-script.test.ts 拿同一份小库对拍（脚本数 = 业务函数数），防两份算法跑偏。
 *
 * 范围：有市场管理角色的在职账号（没设「只看某人」的都算；设了的跳过，输出里逐个写出登录名和原因）。
 * 兼销售 / 销管 / 总管理 / 教练 / 管理员的：市场视角的圈（项目页圈、渠道看板人数）不属于他（他按本来更大的范围走，圈三行不报），
 * 但「市场全看」「市场的人」只认有没有市场管理角色，兼角色的照样放宽，这两类（建的项目都看得到、市场相关客户）照算。
 * 改前 / 改后的圈：
 *   改前圈 = 本人 + 实线下属逐级（按业务线放行）          ← 市场圈 原口径
 *   改后圈 = 本人 + 全部下级（实线按线放行 + 经虚线不按线滤）
 *   改前全看 = 本人 + 直属一级                              ← 市场全看 / 市场的人 / 市场可全看创建人们 / 项目详情「直属下级建的」原口径
 *   改后全看 = 改后圈 ∪ 直属一级                           ← 市场管理看的下级
 * 入口与计数（同一批人的计数，各入口读的是同一个圈；手机、导出、首页 AI、附件跟着对应的列表 / 客户读范围，不另列）：
 *   项目列表 / 项目详情可进   = 负责人在圈里、没删、不在公海的项目数（圈 = 项目页默认范围；负责人不在圈的只看进度）
 *   项目列表（含创建的已分出去） = 负责人在圈里 或「创建人在圈里且有负责人」的项目数（没删、不在公海）
 *   建的项目都看得到（市场全看）= 创建人在全看名单里的项目数（没删，含公海 / 已转 / 无效，只读）
 *   市场相关客户              = 负责人在全看名单里的市场成员名下 或 创建人是他们且不在公海的客户数（没删）
 *   渠道看板「创建人」筛选人数  = 圈里的人数（含自己）
 * 不在表里的入口（不变、理由见交回）：写 / 转让 / 审批 / 通知 / 市场复核人 / 钱的遮法。
 */
"use strict";
const { DatabaseSync } = require("node:sqlite");
const { writeFileSync } = require("node:fs");

/** 同 org-core 全部下级：实线边 / 虚线边混着走，成环不转圈；实线 = 只顺直属链；经虚线 = 路上至少走过一条虚线边 */
function 全部下级(实边, 虚边, 我) {
  const 走 = (起点, 边们, 禁) => {
    const 见过 = new Set(起点);
    let 这层 = [...见过];
    while (这层.length) {
      const 下层 = [];
      for (const a of 这层) for (const 边 of 边们) for (const b of 边.get(a) || []) if (b !== 禁 && !见过.has(b)) { 见过.add(b); 下层.push(b); }
      这层 = 下层;
    }
    return 见过;
  };
  const 实线 = 走([我], [实边]);
  实线.delete(我);
  const 全 = 走([我], [实边, 虚边]);
  const 虚起点 = new Set();
  for (const a of 全) for (const b of 虚边.get(a) || []) 虚起点.add(b);
  虚起点.delete(我); // 同 org-core：虚线上级是自己的实线下属时，自己不当起点、途中也不回头
  const 经虚线 = 走(虚起点, [实边, 虚边], 我);
  经虚线.delete(我);
  return { 实线, 经虚线 };
}

/** 读库算出每位市场管理的 改前 / 改后 名单；导出给对拍用例 */
function 算(db) {
  const users = db.prepare("SELECT id, email, active FROM User").all();
  const members = db.prepare("SELECT userId, bizRole, line, managerId, dottedManagerId FROM EntMember").all();
  const 设 = (key) => { const r = db.prepare("SELECT value FROM Setting WHERE key = ?").get(key); return r ? r.value : null; };
  let 只看 = new Set();
  try { 只看 = new Set(Object.keys(JSON.parse(设("enterprise.watch_only") || "{}"))); } catch { /* 读不出当没有 */ }
  const 在职 = new Set(users.filter((u) => u.active).map((u) => u.id));
  const 行 = new Map(members.map((m) => [m.userId, m]));
  const 角色们 = (id) => new Set(String((行.get(id) || {}).bizRole || "").split(",").map((x) => x.trim()));
  const 线 = (id) => { const l = (行.get(id) || {}).line; return l === "内贸" || l === "外贸" ? l : null; };
  const 上 = (id, 列) => { const m = 行.get(id); const a = m && m[列]; return a && a !== id && 在职.has(a) ? a : null; };
  const 实边 = new Map(), 虚边 = new Map();
  for (const id of 在职) {
    const a = 上(id, "managerId"); if (a) 实边.set(a, [...(实边.get(a) || []), id]);
    const d = 上(id, "dottedManagerId"); if (d) 虚边.set(d, [...(虚边.get(d) || []), id]);
  }
  const 市场成员 = (id) => { const r = 角色们(id); return !只看.has(id) && (r.has("marketing_mgr") || r.has("channel_ops")) && !r.has("sales") && !r.has("sales_mgr"); };
  const 结果 = [];
  const 跳过 = [];
  for (const u of users) {
    if (!u.active || !角色们(u.id).has("marketing_mgr")) continue;
    if (只看.has(u.id)) { 跳过.push({ 登录名: u.email, 原因: "设了只看某人，列表走只看某人那条，不按市场管理放宽" }); continue; }
    // 兼销售管理 / 总管理等的：圈不属于市场视角（同 市场视角of），但市场全看、市场的人照样放宽（permissions 能看项目 / visibility 市场全看 / 市场的人 只认市场管理角色）
    const r = 角色们(u.id);
    const 兼 = r.has("director") || r.has("sales") || r.has("sales_mgr") || r.has("coach") || r.has("admin");
    const { 实线, 经虚线 } = 全部下级(实边, 虚边, u.id);
    const 放行 = (x) => !线(u.id) || !线(x) || 线(x) === 线(u.id);
    const 直属 = new Set(实边.get(u.id) || []);
    const 前圈 = new Set([u.id, ...[...实线].filter(放行)]);
    const 后圈 = new Set([u.id, ...[...实线].filter(放行), ...经虚线]);
    const 前全看 = new Set([u.id, ...直属]);
    const 后全看 = new Set([...后圈, ...直属]);
    结果.push({ id: u.id, 登录名: u.email, 兼, 线: 线(u.id), 前圈, 后圈, 前全看, 后全看, 市场成员 });
  }
  结果.跳过 = 跳过;
  return 结果;
}

function main() {
  const [库, 出] = process.argv.slice(2);
  if (!库) { console.error("用法：node scripts/ent-updown2-impact.cjs <库文件> [输出 CSV]"); process.exit(2); }
  const db = new DatabaseSync(库, { readOnly: true });
  const 数 = (sql, 列) => { const m = new Map(); for (const r of db.prepare(sql).all()) m.set(r[列], r.n); return m; };
  const 项目负责 = 数("SELECT ownerId AS o, COUNT(*) AS n FROM Project WHERE deletedAt IS NULL AND pooledAt IS NULL GROUP BY ownerId", "o");
  const 项目创建且有负责 = 数("SELECT creatorId AS o, COUNT(*) AS n FROM Project WHERE deletedAt IS NULL AND pooledAt IS NULL AND ownerId <> '' GROUP BY creatorId", "o");
  const 项目创建全 = 数("SELECT creatorId AS o, COUNT(*) AS n FROM Project WHERE deletedAt IS NULL GROUP BY creatorId", "o");
  const 客户负责 = 数("SELECT salesOwnerId AS o, COUNT(*) AS n FROM Customer WHERE deletedAt IS NULL AND salesOwnerId IS NOT NULL GROUP BY salesOwnerId", "o");
  const 客户创建非公海 = 数("SELECT cc.userId AS o, COUNT(*) AS n FROM CustomerCreator cc JOIN Customer c ON c.id = cc.customerId WHERE c.deletedAt IS NULL AND c.salesOwnerId IS NOT NULL AND c.id NOT IN (SELECT customerId FROM CustomerPool) GROUP BY cc.userId", "o");
  const 和 = (m, 人们) => { let s = 0; for (const x of 人们) s += m.get(x) || 0; return s; };
  const 角色表 = new Map(db.prepare("SELECT userId, bizRole FROM EntMember").all().map((m) => [m.userId, new Set(String(m.bizRole || "").split(",").map((t) => t.trim()))]));
  const 是市场 = (i) => { const r = 角色表.get(i) || new Set(); return (r.has("marketing_mgr") || r.has("channel_ops")) && !r.has("sales") && !r.has("sales_mgr"); };
  const 行们 = [];
  const 项目线 = db.prepare("SELECT creatorId AS c, ownerId AS o FROM Project WHERE deletedAt IS NULL AND pooledAt IS NULL AND ownerId <> ''").all();
  const 线of = new Map(db.prepare("SELECT userId, line FROM EntMember").all().map((m) => [m.userId, m.line === "内贸" || m.line === "外贸" ? m.line : null]));
  const 全部 = 算(db);
  for (const x of 全部) {
    const 加 = (入口, 前, 后) => 行们.push({ 登录名: x.登录名, 入口, 改前: 前, 改后: 后 });
    if (!x.兼) {
      加("项目列表 / 项目详情可进（负责人在圈里）", 和(项目负责, x.前圈), 和(项目负责, x.后圈));
      // 负责人在圈里 ∪ 创建人在圈里且有负责人：按「负责人在圈 或 创建人在圈」去重要逐行查，这里用上界 = 两项相加会重复，改成直接数 SQL 去重
      const 去重 = (圈) => db.prepare(`SELECT COUNT(*) AS n FROM Project WHERE deletedAt IS NULL AND pooledAt IS NULL AND (ownerId IN (${[...圈].map(() => "?").join(",")}) OR (ownerId <> '' AND creatorId IN (${[...圈].map(() => "?").join(",")})))`).get(...圈, ...圈).n;
      加("项目列表（含圈里的人建的、已分出去的）", 去重(x.前圈), 去重(x.后圈));
      加("渠道看板「创建人」筛选人数", x.前圈.size, x.后圈.size);
    }
    加("建的项目都看得到（市场全看，只读，含公海 / 已转 / 无效）", 和(项目创建全, x.前全看), 和(项目创建全, x.后全看));
    const 市场相关 = (全看) => { const 们 = [...全看].filter((i) => 是市场(i)); return 和(客户负责, 们) + 和(客户创建非公海, 们); };
    加("市场相关客户（负责或创建的市场成员，近似：不含合并并入）", 市场相关(x.前全看), 市场相关(x.后全看));
    // 多看见的项目：建的人是新增下级、不在公海、负责人不在他原来就读得到的范围（兼角色的原读范围 = 后圈，纯市场管理 = 前圈）
    const 新增建人 = new Set([...x.后全看].filter((i) => !x.前全看.has(i)));
    const 原读 = x.兼 ? x.后圈 : x.前圈;
    const 多看 = 项目线.filter((r) => 新增建人.has(r.c) && !原读.has(r.o));
    加("多看见的项目（新增下级建、不在公海、负责人不在原读范围；市场全看口径）", 0, 多看.length);
    加("其中负责人在别的业务线的", 0, x.线 ? 多看.filter((r) => 线of.get(r.o) && 线of.get(r.o) !== x.线).length : 0);
  }
  const 变 = 行们.filter((r) => r.改前 !== r.改后);
  console.log(`有市场管理角色的在职账号 ${new Set(行们.map((r) => r.登录名)).size} 个；至少一个入口数字变了的 ${new Set(变.map((r) => r.登录名)).size} 个；变了的格子 ${变.length} 个`);
  const 跳 = 全部.跳过;
  console.log(`跳过 ${跳.length} 个：` + (跳.length ? 跳.map((t) => `${t.登录名}（${t.原因}）`).join("；") : "无"));
  console.log(`兼销售管理 / 总管理 / 教练 / 管理员的市场管理（圈不报、市场全看与市场相关客户照算）：` + (全部.filter((t) => t.兼).map((t) => t.登录名).join("、") || "无"));
  console.log("登录名\t入口\t改前\t改后\t涨幅");
  for (const r of 变.sort((a, b) => a.登录名.localeCompare(b.登录名) || a.入口.localeCompare(b.入口))) console.log(`${r.登录名}\t${r.入口}\t${r.改前}\t${r.改后}\t+${r.改后 - r.改前}`);
  if (出) {
    writeFileSync(出, "登录名,入口,改前,改后\n" + 行们.map((r) => `${r.登录名},${r.入口.replace(/,/g, "，")},${r.改前},${r.改后}`).join("\n") + "\n");
    console.log(`全部 ${行们.length} 行（含没变的）已写 ${出}`);
  }
}

module.exports = { 全部下级, 算 };
if (require.main === module) main();
