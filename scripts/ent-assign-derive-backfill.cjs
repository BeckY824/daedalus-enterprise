/* eslint-disable @typescript-eslint/no-require-imports -- 服务器上直接用 node 跑的 CommonJS 脚本（node:sqlite），不依赖应用代码，不进打包 */
/* 客户「分配方式」按项目全量重算存量脚本（1213A-assignstock；Even E-1230 四 / E-1236 一、三、四 / E-1238；依据 E-1236）。
 *
 * 规则 = src/lib/enterprise/assign-derive.ts 同一份（脚本在服务器上直接 node 跑、不能 import 应用代码，所以这里是它的 cjs 版，
 * 由 tests/ent-assign-derive-backfill.test.ts 逐种组合和 TS 版比对，两边改一边另一边用例会红）：
 *   一位没删的客户，名下没删的项目里只看「分配方式」有值的、取最早建的（createdAt 最小、并列 id 小），客户这格 = 它；项目全空 / 没有项目 = 保持原值。
 *   不动的（锁定）：Customer.assignLock 有值（人工锁定 / 存量标记）、现值是「公海捞取」或「个人自持」——名字认字典现名 + 原名（设置里改名后仍锁）。
 *
 * 和 200 位脚本（assign193 分支 scripts/ent-assign-mode-backfill.cjs，c7dd4046；只写「指定分配 / 空 → 自动分配」那 200 位）的关系：
 *   那 200 位 12-14 先写。本脚本**在它写完之后**再 --snap（快照在 200 位写完后取）：那 200 位已是项目的值，本脚本里算「已是」，不重复写、不冲突；
 *   两支写的时候都带「现值还是读到的旧值、没锁定」，谁先谁后都不会盖掉对方；先跑本脚本也行（200 位会被本脚本一起写掉，200 脚本再跑时它们不在名单条件里、按它自己的规矩跳过）。
 *
 * 和锁定标记脚本的先后：**写完本脚本之后不要再跑锁定标记脚本**（它会把本脚本改过的值当成「人工改过」去标锁定）；真跑了的话，
 *   撤回本脚本这一批之前，要先撤锁定标记那一批（再撤本批），不然撤回会因「被人工锁定」整批跳过。
 *
 * 前置：必须已跑过锁定标记脚本（scripts/ent-assign-lock-backfill.cjs）。库里「页面上人工改过分配方式（操作日志有以「修改客户」开头、含「分配方式」的留痕）
 *   却没有任何锁定标记、现值又不是锁定名」的客户还有 → 拒跑（空跑 / --snap / --write 都拒，--undo / --check 不拒），提示「先写锁定标记」。
 *   不然这些人工改过的会被项目盖掉。
 *
 * 留痕：**每位客户一条**操作日志（action=update、entityId=客户，写法同 200 位脚本 ent-assign-mode-backfill.cjs，Even E-1230 六「逐行日志」）：
 *   说明「分配方式：旧 → 新（按名下最早有值的项目）」，不带全公司总数；批次号只在明细里（客户「历史变更」折叠行认得出是系统批量修正，看到的只有这一句，不露批次号 / 依据号）；
 *   同一批次号能整批找到（明细 批次）、整批撤回。不顶 updatedAt、不发通知、不动项目。输出只有计数、（旧值→新值）分布和客户 id，不打印客户名、号码、员工名。
 *
 * 用法（不用的参数一律拒；--write / --undo 要 CONFIRM=yes）：
 *   空跑（只读，默认）： node ent-assign-derive-backfill.cjs <crm.db>
 *                         出分类计数：空→值 / 值A→值B（按旧→新分布）/ 已是 / 锁定不动（人工、公海捞取、个人自持）/ 项目全空不动
 *   快照：              node … <db> --snap <快照文件>
 *                         把要改的每位（客户 id + 旧值 + 新值）存成 JSON（600），打印 sha256 和条数；写之前先让 Even 核数。
 *                         快照文件或 <快照文件>.batch 已经存在就拒绝（不覆盖：覆盖了批次号对不上、撤不回）
 *   写：                CONFIRM=yes node … <db> --write <快照文件> --snapshot-sha256 <--snap 打印的值，必带> --expect N --operator <在职用户 id> [--basis E-1236]
 *                         只写快照里「现值还等于旧值、没锁定、按项目现算仍是快照里的新值」的；其余跳过并按原因计数（列 id）。
 *                         每 500 位一段、一段一个事务（段内每位一条日志），一段失败整段回滚、自动重试 3 次再放弃；放弃的再跑同一条命令接着写（已有本批留痕的不重复）；
 *                         批次号写进 <快照文件>.batch；全部段写完后回读核：本批留痕客户数 = 已写数，对不上退出码 1。撤回过的批次不再续写（要重来先重新 --snap）
 *   写后核：            node … <db> --check <快照文件>
 *                         只读：本批留痕里每位现值 = 新值；快照里没留痕的（没写完 / 漏写）：现值仍是旧值、没锁定、按项目现算仍等于快照新值的单列「漏写」、退出码 1
 *                         （因项目变了 / 被锁 / 现值变了而没写的不算；整批撤回过的不查漏写）；只有 updatedAt 一个痕迹的，现值 ≠ 按项目现算的 = 「待看」单列、退出码 1；写后有人正常改过的（人工锁定 / 之后又改过分配方式 / 客户被改过、删了）单列、不算错（退出码 0）；
 *                         真对不上（现值不是新值、又没有被改过的痕迹）、留痕里有快照外的人、没有批次文件，退出码 1；再算一遍还剩多少要改
 *   撤：                CONFIRM=yes node … <db> --undo <快照文件> --operator <在职用户 id>
 *                         按批次号找本批每位的留痕，只还「现值仍是本批写的新值、且没被人工锁定」的；其余跳过并列 id。每位记一条撤回日志（批次号 <批次>-undo）；
 *                         **不删原批次留痕**；本批留痕里有人快照里找不到 → 报错、整体不撤、退出码 1（不混进「没动」）；
 *                         撤前先核每位留痕里的原值 / 新值和快照一致，不一致整体不撤、退出码 1；批次文件内容必须是「14 位数字-assign-derive」，否则 --write / --undo / --check 都拒
 */
const fs = require("node:fs");
const { randomBytes, createHash } = require("node:crypto");

const 脚本名 = "ent-assign-derive-backfill.cjs";
const 执行 = "Becky（服务商）";
const 每段 = 500;
const 重试次数 = 3;
const 人工锁定 = "人工锁定";
/** 字典里这两项的固定 id（assign-derive.ts 锁定项id，用例钉住一致），改名不变 */
const 锁定项id = { 公海捞取: "dict-assign-2", 个人自持: "dict-assign-4" };
const 原名锁定名表 = { 公海捞取: ["公海捞取"], 个人自持: ["个人自持"] };

const 空 = (v) => v == null || String(v).trim() === "";
const 规 = (v) => (v == null ? "" : String(v).trim());
const 毫秒 = (v) => (v instanceof Date ? v.getTime() : typeof v === "number" ? v : typeof v === "bigint" ? Number(v) : Date.parse(String(v)));
const 北京 = (ms) => new Date(ms + 8 * 3600e3).toISOString().slice(0, 19).replace(/[-: T]/g, "");
const 分段 = (xs, n) => { const 出 = []; for (let i = 0; i < xs.length; i += n) 出.push(xs.slice(i, i + n)); return 出; };

/* ───────── 规则（assign-derive.ts 的 cjs 版）───────── */

/** 现值是哪一类锁定（按名字表）；不是 = null */
function 锁定类(现, 名 = 原名锁定名表) {
  const v = 规(现);
  if (!v) return null;
  if (名.公海捞取.includes(v)) return "公海捞取";
  if (名.个人自持.includes(v)) return "个人自持";
  return null;
}

/** 这位客户名下「分配方式有值」的项目里最早建的那个；没有 null */
function 最早有值的项目(项目们) {
  let 最 = null;
  for (const p of 项目们) {
    if (空(p.assignMode)) continue;
    const t = 毫秒(p.createdAt);
    if (!最 || t < 最.t || (t === 最.t && p.id < 最.id)) 最 = { id: p.id, t, 值: String(p.assignMode).trim() };
  }
  return 最 ? { id: 最.id, 值: 最.值 } : null;
}

/** 一位客户：锁定先于一切；再看项目；算出来和现值一样 = 已是 */
function 推导客户分配(客户, 项目们, 名 = 原名锁定名表) {
  if (!空(客户.assignLock)) { const 锁 = String(客户.assignLock).trim(); return { 动作: "锁定", 原因: 锁 === "公海捞取" || 锁 === "个人自持" ? 锁 : "人工锁定" }; }
  const 现 = 空(客户.assignWay) ? "" : String(客户.assignWay).trim();
  const 类 = 锁定类(现, 名);
  if (类) return { 动作: "锁定", 原因: 类 };
  const 早 = 最早有值的项目(项目们);
  if (!早) return { 动作: "项目全空" };
  if (早.值 === 现) return { 动作: "已是", 值: 现 };
  return { 动作: "改", 新: 早.值, 旧: 现 === "" ? null : 客户.assignWay };
}

/** 一批客户 + 他们名下没删的项目 → 要改的清单（按客户 id 排序）和计数；和 TS 版 推导们 同形 */
function 推导们(客户们, 项目们, 名 = 原名锁定名表) {
  const 按客户 = new Map();
  for (const p of 项目们) {
    const 行 = 按客户.get(p.customerId);
    if (行) 行.push(p); else 按客户.set(p.customerId, [p]);
  }
  const 变 = [];
  const 统计 = { 客户数: 客户们.length, 要改: 0, 已是: 0, 人工锁定: 0, 公海捞取: 0, 个人自持: 0, 项目全空: 0 };
  for (const c of 客户们) {
    const r = 推导客户分配(c, 按客户.get(c.id) ?? [], 名);
    if (r.动作 === "改") { 变.push({ id: c.id, 旧: r.旧, 新: r.新, 原: c.assignWay ?? null }); 统计.要改++; }
    else if (r.动作 === "已是") 统计.已是++;
    else if (r.动作 === "项目全空") 统计.项目全空++;
    else 统计[r.原因]++;
  }
  变.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { 变, 统计 };
}

/* ───────── 取数 / 前置 ───────── */

/** 名字表怎么认（assign-derive.ts 锁定名表认法的 cjs 版）：固定 id 那一项现名 + 原名；原名被设置里别的项占了就不再认原名；那一项不在 = 只认原名 */
function 锁定名表认法(行们) {
  const 认 = (id, 原名们) => {
    const 那项 = 行们.find((r) => r.id === id);
    if (!那项) return [...原名们];
    const 现名 = 规(那项.name);
    const 被占 = (原) => 行们.some((r) => r.id !== id && 规(r.name) === 原);
    return [...new Set([...原名们.filter((原) => !被占(原)), ...(现名 ? [现名] : [])])];
  };
  return { 公海捞取: 认(锁定项id.公海捞取, 原名锁定名表.公海捞取), 个人自持: 认(锁定项id.个人自持, 原名锁定名表.个人自持) };
}

function 读名表(d) {
  return 锁定名表认法(d.prepare("select id, name from EntDictItem where kind='assign'").all());
}

function 读全部(d) {
  const 客户们 = d.prepare("select id, assignWay, assignLock from Customer where deletedAt is null").all();
  const 项目们 = d.prepare("select p.id id, p.customerId customerId, p.assignMode assignMode, p.createdAt createdAt from Project p where p.deletedAt is null and p.customerId in (select id from Customer where deletedAt is null)").all();
  return { 客户们, 项目们 };
}

/** 页面上人工改过分配方式的客户 id 集合（脚本批量写的留痕以「[批次」开头，不算） */
function 读人工(d) {
  return new Set(d.prepare("select distinct entityId from AuditLog where entity='Customer' and action='update' and entityId is not null and summary like '修改客户%' and summary like '%分配方式%'").all().map((r) => r.entityId));
}

/** 前置：人工改过却没有标记、现值又不是锁定名的客户（不先写标记，这些会被项目盖掉）。回 { 人工锁定标记数, 人工改过数, 未标记数 } */
function 查锁定标记(客户们, 人工, 名) {
  let 标记数 = 0, 改过数 = 0, 未标记 = 0;
  for (const c of 客户们) {
    if (规(c.assignLock) === 人工锁定) 标记数++;
    if (!人工.has(c.id)) continue;
    改过数++;
    if (空(c.assignLock) && !锁定类(c.assignWay, 名)) 未标记++;
  }
  return { 人工锁定标记数: 标记数, 人工改过数: 改过数, 未标记数: 未标记 };
}

const 分布 = (变) => {
  const m = new Map();
  for (const x of 变) { const k = `${x.旧 == null ? "（空）" : 规(x.旧)} → ${x.新}`; m.set(k, (m.get(k) ?? 0) + 1); }
  return [...m.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
};

const 摘要 = (r) => {
  const s = r.统计;
  const 空到值 = r.变.filter((x) => x.旧 == null).length;
  return [
    `没删客户 ${s.客户数} 位：要改 ${s.要改}（空→值 ${空到值}、值A→值B ${s.要改 - 空到值}）、已是 ${s.已是}、锁定不动 ${s.人工锁定 + s.公海捞取 + s.个人自持}（人工锁定 ${s.人工锁定}、公海捞取 ${s.公海捞取}、个人自持 ${s.个人自持}）、项目全空不动 ${s.项目全空}`,
    ...分布(r.变).map(([k, n]) => `  ${k}：${n} 位`),
  ].join("\n");
};

/* ───────── 主流程 ───────── */

function main(argv, env, 现在 = () => Date.now(), 出 = console.log, 错 = console.error, 钩子 = {}) {
  const { DatabaseSync } = require("node:sqlite");
  const 带值 = ["--snap", "--write", "--undo", "--check", "--expect", "--operator", "--snapshot-sha256", "--basis"];
  let 库 = null;
  const 见过 = new Set();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("-")) {
      if (!带值.includes(a)) { 错(`不认识的参数「${a}」，不跑（什么都没写）`); return 2; }
      if (见过.has(a)) { 错(`参数「${a}」给了两遍，不跑`); return 2; }
      见过.add(a);
      const v = argv[i + 1];
      if (v == null || v.startsWith("--")) { 错(`参数「${a}」后面缺值，不跑`); return 2; }
      i++;
    } else if (库 == null) 库 = a;
    else { 错(`多出来的参数「${a}」，不跑`); return 2; }
  }
  if (!库) { 错("用法：<crm.db> [--snap F | --write F --expect N --operator ID | --check F | --undo F --operator ID]"); return 2; }
  const 值 = (k) => { const i = argv.indexOf(k); return i < 0 ? null : argv[i + 1]; };
  const 快照出 = 值("--snap"), 写 = 值("--write"), 撤 = 值("--undo"), 核 = 值("--check");
  if ([快照出, 写, 撤, 核].filter((x) => x != null).length > 1) { 错("--snap、--write、--undo、--check 只能给一个"); return 2; }
  if (!写 && (见过.has("--expect") || 见过.has("--snapshot-sha256"))) { 错("--expect / --snapshot-sha256 只能和 --write 一起用"); return 2; }
  if (!写 && !撤 && 见过.has("--operator")) { 错("--operator 只能和 --write / --undo 一起用"); return 2; }
  if ((写 != null || 撤 != null) && env.CONFIRM !== "yes") { 错("要 CONFIRM=yes"); return 2; }
  if (写 != null && !/^[0-9a-f]{64}$/.test(值("--snapshot-sha256") ?? "")) { 错("--write 必须带 --snapshot-sha256 <--snap 打印的 64 位值>，不写"); return 2; }
  if (快照出 != null && (fs.existsSync(快照出) || fs.existsSync(快照出 + ".batch"))) { 错(`快照文件或批次文件已存在（${快照出}），不覆盖、不再 --snap（覆盖了批次号对不上、撤不回）；要重取请换一个文件名`); return 2; }
  const 依据 = 值("--basis") ?? "E-1236";
  if (!/^E-\d{3,}$/.test(依据)) { 错("--basis 要写成 E-编号"); return 2; }

  const 要写库 = 写 != null || 撤 != null;
  const d = new DatabaseSync(库, { readOnly: !要写库 });
  d.exec("PRAGMA busy_timeout=15000");
  const 有列 = d.prepare("select count(*) c from pragma_table_info('Customer') where name='assignLock'").get().c;
  const 有表 = d.prepare("select count(*) c from sqlite_master where type='table' and name='EntDictItem'").get().c;
  if (!Number(有列) || Number(有表) !== 1) { 错("库里没有 Customer.assignLock 列或 EntDictItem 表（先跑迁移），不跑"); return 2; }

  const 落文件 = (路径, 文本) => { fs.writeFileSync(路径, 文本, { mode: 0o600 }); fs.chmodSync(路径, 0o600); return createHash("sha256").update(文本).digest("hex"); };
  const 操作人 = () => {
    const op = 值("--operator");
    const u = op && d.prepare("select id, name from User where id=? and active=1").get(op);
    if (!u) throw new Error("--operator 要是一个在职用户 id");
    return u;
  };
  /** 每位客户一条留痕（写法同 200 位脚本）：说明只有「分配方式：旧 → 新…」，批次号 / 依据只在明细里 */
  const 客户日志 = (T, op, 批次, 客户id, 编号, 句, 明细) => {
    const id = "c" + (T.toString(36) + randomBytes(10).toString("hex")).slice(0, 24);
    const 详 = { 脚本: 脚本名, 客户编号: 编号 == null ? null : Number(编号), 表: "Customer", 键列: "id", 操作: "update", 批次, 执行, 依据, ...明细, 对应行: { Customer: 客户id } };
    d.prepare("insert into AuditLog(id,at,userId,userName,action,entity,entityId,summary,detail) values(?,?,?,?,?,?,?,?,?)")
      .run(id, T, op.id, op.name, "update", "Customer", 客户id, `[批次 ${批次} · 执行：${执行}· 依据 ${依据}] ${句}`, JSON.stringify(详));
  };
  const 显 = (v) => (空(v) ? "（空）" : 规(v));
  /** 一个批次号下留过痕的客户：id → { at（最早一条）, n（条数） } */
  const 批次客户 = (批次, ids) => {
    if (ids == null) return new Map(d.prepare("select entityId id, min(at) at, count(*) n from AuditLog where entity='Customer' and entityId is not null and (case when json_valid(detail) then json_extract(detail,'$.批次') end)=? group by entityId").all(批次).map((r) => [r.id, { at: Number(r.at), n: Number(r.n) }]));
    // 带 id 清单：按 entityId 分段查（走索引），不整表扫
    const 出表 = new Map();
    for (const 段 of 分段(ids, 每段)) {
      for (const r of d.prepare(`select entityId id, min(at) at, count(*) n from AuditLog where entity='Customer' and entityId in (${段.map(() => "?").join(",")}) and (case when json_valid(detail) then json_extract(detail,'$.批次') end)=? group by entityId`).all(...段, 批次)) 出表.set(r.id, { at: Number(r.at), n: Number(r.n) });
    }
    return 出表;
  };
  const 事务 = (f) => { d.exec("BEGIN IMMEDIATE"); try { const r = f(); d.exec("COMMIT"); return r; } catch (e) { try { d.exec("ROLLBACK"); } catch { /* 已回滚 */ } throw e; } };
  /** 读 <快照文件>.batch：内容必须是「14 位数字-assign-derive」，否则拒绝（不拿来拼查询、不拿来当批次号） */
  const 读批次 = (路径) => {
    const 批 = fs.readFileSync(路径, "utf8");
    if (!/^\d{14}-assign-derive$/.test(批.trim()) || 批.trim() !== 批.replace(/\n$/, "")) throw new Error(`批次文件内容不对（要是「14 位数字-assign-derive」）：${路径}，不动`);
    return 批.trim();
  };
  const 读快照 = (路径) => {
    const 文本 = fs.readFileSync(路径, "utf8");
    const j = JSON.parse(文本);
    if (j.脚本 !== 脚本名 || !Array.isArray(j.rows)) throw new Error("不是本脚本的快照文件");
    return { 文本, rows: j.rows };
  };

  try {
    /* ── 撤 ── */
    if (撤 != null) {
      const { rows } = 读快照(撤);
      const 批次 = 读批次(撤 + ".batch");
      // 事务外先查一遍（整表扫只在这里做一次）：本批留痕、快照对得上、留痕里的原值 / 新值和快照一致
      const 原们0 = 批次客户(批次);
      if (原们0.size === 0) throw new Error(`找不到批次 ${批次} 的写入留痕，不撤`);
      const 快照行 = new Map(rows.map((x) => [x.id, x]));
      const 缺 = [...原们0.keys()].filter((id) => !快照行.has(id));
      if (缺.length) throw new Error(`本批留痕里有 ${缺.length} 位在快照里找不到（快照文件不是这一批的？）：${缺.slice(0, 20).join("、")}；整体不撤`);
      const 不一致 = [];
      for (const r of d.prepare("select entityId id, detail from AuditLog where entity='Customer' and entityId is not null and (case when json_valid(detail) then json_extract(detail,'$.批次') end)=?").all(批次)) {
        const x = 快照行.get(r.id);
        let 详 = {};
        try { 详 = JSON.parse(r.detail); } catch { /* 当不一致 */ }
        if (!x || 规(详.原值) !== 显(x.原) || 规(详.新值) !== 显(x.新)) 不一致.push(r.id);
      }
      if (不一致.length) throw new Error(`本批留痕里有 ${new Set(不一致).size} 位的原值 / 新值和快照不一致（快照文件被改过或不是这一批的）：${[...new Set(不一致)].slice(0, 20).join("、")}；整体不撤`);
      const 全id = [...原们0.keys()].sort();
      const 结 = 事务(() => {
        const op = 操作人();
        const T = 现在();
        // 事务里按 entityId 分段重查（走索引）：和事务外查到的对得上才继续
        const 原们 = 批次客户(批次, 全id);
        if (原们.size !== 原们0.size) throw new Error(`撤回过程中本批留痕变了（${原们0.size} → ${原们.size} 位），不撤，请重跑`);
        const 已撤 = 批次客户(`${批次}-undo`, 全id);
        const 还了 = [], 跳 = [], 撤过 = [];
        const 还 = d.prepare("update Customer set assignWay=? where id=? and assignWay is ? and (assignLock is null or assignLock='')");
        const 现 = d.prepare("select assignWay, assignLock, customerNo from Customer where id=?");
        for (const id of 全id) {
          if (已撤.has(id)) { 撤过.push(id); continue; }
          const x = 快照行.get(id);
          const c = 现.get(id);
          if (!c || !空(c.assignLock) || (c.assignWay ?? null) !== x.新) { 跳.push(id); continue; }
          if (Number(还.run(x.原 ?? null, id, x.新).changes) !== 1) { 跳.push(id); continue; }
          客户日志(T, op, `${批次}-undo`, id, c.customerNo, `撤回：分配方式：${显(x.新)} → ${显(x.原)}`, { 字段: "分配方式", 原值: 显(x.新), 新值: 显(x.原), 撤回批次: 批次, 说明: "撤回「分配方式按项目重算」" });
          还了.push(id);
        }
        const 回读 = 批次客户(`${批次}-undo`, 全id);
        if (回读.size !== 已撤.size + 还了.length) throw new Error(`回读：撤回留痕 ${回读.size} ≠ ${已撤.size + 还了.length}`);
        return { 还: 还了.length, 跳, 撤过: 撤过.length };
      });
      出(`已撤回 ${结.还} 位；之前已撤回过 ${结.撤过} 位；写后分配方式变过、或被人工锁定、没动 ${结.跳.length} 位${结.跳.length ? "：" + 结.跳.slice(0, 50).join("、") : ""}`);
      return 0;
    }

    /* ── 写后核（只读）── */
    if (核 != null) {
      const { rows } = 读快照(核);
      if (!fs.existsSync(核 + ".batch")) { 错("没有批次文件（<快照文件>.batch）：这份快照还没写过，无从核"); return 1; }
      const 批次 = 读批次(核 + ".batch");
      const 本批 = 批次客户(批次);
      const 快照行 = new Map(rows.map((x) => [x.id, x]));
      const 现 = new Map(d.prepare("select id, assignWay, assignLock, deletedAt, updatedAt from Customer").all().map((r) => [r.id, r]));
      const 后改 = d.prepare("select 1 from AuditLog where entity='Customer' and entityId=? and at>? and summary like '%分配方式%' and (case when json_valid(detail) then coalesce(json_extract(detail,'$.批次'),'') not in (?, ?) else 1 end) limit 1");
      const 名 = 读名表(d);
      const 撤过 = 批次客户(`${批次}-undo`);
      let 对 = 0, 清单外 = 0, 已撤回 = 0;
      const 正常改 = [], 对不上 = [], 待看 = [];
      const { 客户们, 项目们 } = 读全部(d);
      const 按客户项目 = new Map();
      for (const p of 项目们) { const 行 = 按客户项目.get(p.customerId); if (行) 行.push(p); else 按客户项目.set(p.customerId, [p]); }
      for (const [id, 留] of 本批) {
        const x = 快照行.get(id);
        if (!x) { 清单外++; continue; }
        const c = 现.get(id);
        if (c && c.deletedAt == null && (c.assignWay ?? null) === x.新) { 对++; continue; }
        if (c && c.deletedAt == null && 撤过.has(id) && (c.assignWay ?? null) === (x.原 ?? null)) { 已撤回++; continue; } // 本批撤回过、现值已是写前的值
        // 现值不是本批写的新值：有被正常改过的痕迹（人工锁定 / 现值已是锁定名 / 客户之后被改过或删了 / 之后又有分配方式的改动留痕）算「改过」，单列；没有痕迹才是真对不上
        const 强痕 = !c || c.deletedAt != null || !空(c.assignLock) || !!锁定类(c.assignWay, 名) || !!后改.get(id, 留.at, 批次, `${批次}-undo`);
        if (强痕) { 正常改.push(id); continue; }
        if (毫秒(c.updatedAt) > 留.at) { // 只有 updatedAt 一个痕迹：现值 = 按项目现算的才算正常，不等 = 待看
          const 算 = 推导客户分配(c, 按客户项目.get(id) ?? [], 名);
          (算.动作 === "已是" ? 正常改 : 待看).push(id);
          continue;
        }
        对不上.push(id);
      }
      const 没写 = rows.filter((x) => !本批.has(x.id));
      let 没写仍旧 = 0, 没写变了 = 0;
      for (const x of 没写) { const c = 现.get(x.id); if (c && (c.assignWay ?? null) === (x.原 ?? null)) 没写仍旧++; else 没写变了++; }
      const 还剩 = 推导们(客户们, 项目们, 名);
      // 漏写：快照里没留痕的人，现值仍是旧值、没锁定、按项目现算仍等于快照新值（整批撤回过的不查）
      const 漏写 = [];
      if (撤过.size === 0) {
        for (const x of 没写) {
          const c = 现.get(x.id);
          if (!c || c.deletedAt != null || !空(c.assignLock) || (c.assignWay ?? null) !== (x.原 ?? null)) continue;
          const 算 = 推导客户分配(c, 按客户项目.get(x.id) ?? [], 名);
          if (算.动作 === "改" && 算.新 === x.新) 漏写.push(x.id);
        }
      }
      出(`写后核：本批留痕 ${本批.size} 位（快照 ${rows.length} 位）；现值 = 新值 ${对}、已撤回 ${已撤回}、写后有人正常改过 ${正常改.length}（单列、不算错）、对不上 ${对不上.length}${对不上.length ? "：" + 对不上.slice(0, 50).join("、") : ""}、待看 ${待看.length}；留痕里有快照外的 ${清单外}；漏写 ${漏写.length}（快照里没写、现在仍该写的）`);
      if (待看.length) 出(`  待看（写后只有更新时间动过、现值又不等于按项目现算的）客户 id：${待看.slice(0, 50).join("、")}${待看.length > 50 ? " …" : ""}`);
      if (漏写.length) 出(`  漏写客户 id：${漏写.slice(0, 50).join("、")}${漏写.length > 50 ? " …" : ""}；再跑同一条 --write 命令接着写`);
      if (正常改.length) 出(`  写后正常改过的客户 id：${正常改.slice(0, 50).join("、")}${正常改.length > 50 ? " …" : ""}`);
      出(`没写的（跳过的）${没写.length} 位：仍是旧值 ${没写仍旧}、之后被改过 ${没写变了}`);
      出(`现在再算一遍：\n${摘要(还剩)}`);
      return 对不上.length || 清单外 || 待看.length || 漏写.length ? 1 : 0;
    }

    /* ── 空跑 / 快照 / 写：先过前置 ── */
    const 名 = 读名表(d);
    const { 客户们, 项目们 } = 读全部(d);
    const 人工 = 读人工(d);
    const 锁 = 查锁定标记(客户们, 人工, 名);
    if (锁.未标记数 > 0) {
      错(`拒跑：先写锁定标记（scripts/ent-assign-lock-backfill.cjs）。库里页面上人工改过分配方式的 ${锁.人工改过数} 位里，还有 ${锁.未标记数} 位没有锁定标记（现有「人工锁定」标记 ${锁.人工锁定标记数} 位），不先标会被项目盖掉。`);
      return 3;
    }
    const r = 推导们(客户们, 项目们, 名);
    if (写 == null) {
      出(摘要(r));
      出(`前置核过：人工改过 ${锁.人工改过数} 位都已有标记或本来就是锁定名；现有「人工锁定」标记 ${锁.人工锁定标记数} 位`);
      if (快照出) {
        const 内容 = JSON.stringify({ 脚本: 脚本名, 依据, 条数: r.变.length, rows: r.变 });
        出(`快照 ${r.变.length} 位已存 ${快照出}，sha256 ${落文件(快照出, 内容)}`);
      }
      return 0;
    }

    /* ── 写 ── */
    const { 文本, rows } = 读快照(写);
    if (值("--snapshot-sha256") !== createHash("sha256").update(文本).digest("hex")) { 错("快照文件 sha256 对不上，不写"); return 2; }
    if (String(rows.length) !== 值("--expect")) { 错(`--expect ${值("--expect")} ≠ 快照行数 ${rows.length}，不写`); return 2; }
    const op = 操作人();
    const 批次文件 = 写 + ".batch";
    const T0 = 现在();
    const 批次 = fs.existsSync(批次文件) ? 读批次(批次文件) : `${北京(T0)}-assign-derive`;
    if (批次客户(`${批次}-undo`).size > 0) { 错(`批次 ${批次} 已经撤回过，不再续写；要重来请重新 --snap（换一个快照文件）`); return 2; }
    if (!fs.existsSync(批次文件)) { // 先写临时文件再改名（同锁定标记脚本），崩溃不留半截批次文件
      fs.writeFileSync(批次文件 + ".tmp", 批次, { mode: 0o600 });
      fs.renameSync(批次文件 + ".tmp", 批次文件);
    }
    // 接着写：本批已有留痕的客户不重复（撤回不删原留痕，撤回过的批次上面已拒）
    const 已写 = new Set(批次客户(批次).keys());
    const 待写 = rows.filter((x) => !已写.has(x.id));
    const 跳 = { 现值变了: [], 被锁定: [], 项目变了: [], 客户没了: [], 段放弃: [] };
    let 写数 = 0;
    const 取客户 = (ids) => d.prepare(`select id, assignWay, assignLock, deletedAt, customerNo from Customer where id in (${ids.map(() => "?").join(",")})`).all(...ids);
    const 取项目 = (ids) => d.prepare(`select id, customerId, assignMode, createdAt from Project where deletedAt is null and customerId in (${ids.map(() => "?").join(",")})`).all(...ids);
    const 更新 = d.prepare("update Customer set assignWay=? where id=? and deletedAt is null and (assignLock is null or assignLock='') and assignWay is ?");
    const 段们 = 分段(待写, 每段);
    for (let 段号 = 0; 段号 < 段们.length; 段号++) {
      const 段 = 段们[段号];
      let 成 = false, 末错 = null;
      for (let 次 = 1; 次 <= 重试次数 && !成; 次++) {
        try {
          if (钩子.段前) 钩子.段前(段号, 次);
          // 事务里只用局部变量；回滚后外面什么都没留下（不会有「日志 id 留着、日志没了」的情况），重试从库里重新读
          const 结 = 事务(() => {
            const T = 现在();
            const ids = 段.map((x) => x.id);
            const 现 = new Map(取客户(ids).map((c) => [c.id, c]));
            const 按客户 = new Map();
            for (const p of 取项目(ids)) { const 行 = 按客户.get(p.customerId); if (行) 行.push(p); else 按客户.set(p.customerId, [p]); }
            const 写了 = [], 本段跳 = { 现值变了: [], 被锁定: [], 项目变了: [], 客户没了: [] };
            for (const x of 段) {
              const c = 现.get(x.id);
              if (!c || c.deletedAt != null) { 本段跳.客户没了.push(x.id); continue; }
              if (!空(c.assignLock) || 锁定类(c.assignWay, 名)) { 本段跳.被锁定.push(x.id); continue; }
              if ((c.assignWay ?? null) !== (x.原 ?? null)) { 本段跳.现值变了.push(x.id); continue; }
              const 现算 = 推导客户分配(c, 按客户.get(x.id) ?? [], 名);
              if (现算.动作 !== "改" || 现算.新 !== x.新) { 本段跳.项目变了.push(x.id); continue; }
              if (Number(更新.run(x.新, x.id, x.原 ?? null).changes) !== 1) { 本段跳.现值变了.push(x.id); continue; }
              客户日志(T, op, 批次, x.id, c.customerNo, `分配方式：${显(x.原)} → ${x.新}（按名下最早有值的项目）`, { 字段: "分配方式", 原值: 显(x.原), 新值: x.新, 说明: "客户分配方式跟项目走（取名下最早有值的项目）" });
              写了.push(x.id);
            }
            if (钩子.段内) 钩子.段内(段号, 次, 写了.length);
            const 留 = Number(d.prepare(`select count(distinct entityId) c from AuditLog where entity='Customer' and entityId in (${ids.map(() => "?").join(",")}) and (case when json_valid(detail) then json_extract(detail,'$.批次') end)=?`).get(...ids, 批次).c);
            if (留 !== 写了.length) throw new Error(`回读：本段留痕 ${留} 位 ≠ 本段写入 ${写了.length}`);
            return { 写了, 本段跳 };
          });
          写数 += 结.写了.length;
          for (const k of Object.keys(结.本段跳)) 跳[k].push(...结.本段跳[k]);
          成 = true;
        } catch (e) { 末错 = e; 错(`第 ${段号 + 1} 段第 ${次} 次没写成（该段整体回滚）：${e.message}`); }
      }
      if (!成) { 跳.段放弃.push(...段.map((x) => x.id)); 错(`第 ${段号 + 1} 段重试 ${重试次数} 次仍失败，放弃（${段.length} 位没写）；原因：${末错 && 末错.message}。再跑同一条命令会接着写`); }
    }
    // 收尾：回读本批留痕，客户数、条数都要对得上（每位恰好一条）
    const 实 = d.prepare("select count(*) n, count(distinct entityId) m from AuditLog where entity='Customer' and entityId is not null and (case when json_valid(detail) then json_extract(detail,'$.批次') end)=?").get(批次);
    const 共写 = Number(实.m);
    const 本批快照 = (() => { const 留 = 批次客户(批次); return rows.filter((x) => 留.has(x.id)); })();
    const 放弃 = 跳.段放弃.length;
    出(`已写 ${写数} 位（本批共 ${共写} 位，批次 ${批次}）；跳过：现值变了 ${跳.现值变了.length}、被锁定 ${跳.被锁定.length}、项目变了 ${跳.项目变了.length}、客户没了 ${跳.客户没了.length}；段放弃 ${放弃} 位`);
    for (const [k, n] of 分布(本批快照)) 出(`  ${k}：${n} 位`);
    for (const k of ["现值变了", "被锁定", "项目变了", "客户没了", "段放弃"]) if (跳[k].length) 出(`  ${k}：${跳[k].slice(0, 20).join("、")}${跳[k].length > 20 ? " …" : ""}`);
    if (Number(实.n) !== 共写 || 共写 !== 已写.size + 写数) { 错(`回读：本批留痕 ${实.n} 条 / ${共写} 位 ≠ 应有 ${已写.size + 写数} 位，用 --check 查、必要时 --undo`); return 1; }
    return 放弃 ? 1 : 0;
  } catch (e) {
    错("没跑成：" + e.message);
    return 1;
  } finally {
    try { d.close(); } catch { /* 已关 */ }
  }
}

module.exports = { 推导客户分配, 推导们, 最早有值的项目, 锁定类, 锁定名表认法, 查锁定标记, main };
if (require.main === module) process.exit(main(process.argv.slice(2), process.env));
