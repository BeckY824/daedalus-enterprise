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
 * 前置：必须已跑过锁定标记脚本（scripts/ent-assign-lock-backfill.cjs）。库里「页面上人工改过分配方式（操作日志有以「修改客户」开头、含「分配方式」的留痕）
 *   却没有任何锁定标记、现值又不是锁定名」的客户还有 → 拒跑（空跑 / --snap / --write 都拒，--undo / --check 不拒），提示「先写锁定标记」。
 *   不然这些人工改过的会被项目盖掉。
 *
 * 一次写只记**一条**批次操作日志（action=update，对象栏空），涉及的客户逐个记进 AuditLogTarget（和产品里批量操作、B3 锁定标记脚本同一套，客户「历史变更」按客户可查）；
 * 不顶 updatedAt、不发通知、不动项目。输出只有计数、（旧值→新值）分布和客户 id，不打印客户名、号码、员工名。
 *
 * 用法（不用的参数一律拒；--write / --undo 要 CONFIRM=yes）：
 *   空跑（只读，默认）： node ent-assign-derive-backfill.cjs <crm.db>
 *                         出分类计数：空→值 / 值A→值B（按旧→新分布）/ 已是 / 锁定不动（人工、公海捞取、个人自持）/ 项目全空不动
 *   快照：              node … <db> --snap <快照文件>
 *                         把要改的每位（客户 id + 旧值 + 新值）存成 JSON（600），打印 sha256 和条数；写之前先让 Even 核数
 *   写：                CONFIRM=yes node … <db> --write <快照文件> --expect N --operator <在职用户 id> [--snapshot-sha256 <值>] [--basis E-1236]
 *                         只写快照里「现值还等于旧值、没锁定、按项目现算仍是快照里的新值」的；其余跳过并按原因计数（列 id）。
 *                         每 500 位一段、一段一个事务，一段失败自动重试 3 次再放弃；放弃的再跑同一条命令接着写（已写的不重复）；
 *                         批次号写进 <快照文件>.batch，全部段写完后回读核条数、改批次日志的说明
 *   写后核：            node … <db> --check <快照文件>
 *                         只读：本批对象清单里每位现值 = 新值；没写的仍是旧值；本批没碰锁定的；现在再算还剩多少要改
 *   撤：                CONFIRM=yes node … <db> --undo <快照文件> --operator <在职用户 id>
 *                         只撤本批对象清单里的：现值仍是本批写的新值、且没被人工锁定的才还成旧值；其余跳过并列 id。记一条撤回日志，删已撤回的对象清单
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

function 读名表(d) {
  const 行们 = d.prepare("select id, name from EntDictItem where id in (?, ?)").all(锁定项id.公海捞取, 锁定项id.个人自持);
  const 加 = (原, id) => [...new Set([...原, ...行们.filter((r) => r.id === id).map((r) => 规(r.name)).filter(Boolean)])];
  return { 公海捞取: 加(原名锁定名表.公海捞取, 锁定项id.公海捞取), 个人自持: 加(原名锁定名表.个人自持, 锁定项id.个人自持) };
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
  const 依据 = 值("--basis") ?? "E-1236";
  if (!/^E-\d{3,}$/.test(依据)) { 错("--basis 要写成 E-编号"); return 2; }

  const 要写库 = 写 != null || 撤 != null;
  const d = new DatabaseSync(库, { readOnly: !要写库 });
  d.exec("PRAGMA busy_timeout=15000");
  const 有列 = d.prepare("select count(*) c from pragma_table_info('Customer') where name='assignLock'").get().c;
  const 有表 = d.prepare("select count(*) c from sqlite_master where type='table' and name in ('AuditLogTarget','EntDictItem')").get().c;
  if (!Number(有列) || Number(有表) !== 2) { 错("库里没有 Customer.assignLock 列或 AuditLogTarget / EntDictItem 表（先跑迁移），不跑"); return 2; }

  const 落文件 = (路径, 文本) => { fs.writeFileSync(路径, 文本, { mode: 0o600 }); fs.chmodSync(路径, 0o600); return createHash("sha256").update(文本).digest("hex"); };
  const 操作人 = () => {
    const op = 值("--operator");
    const u = op && d.prepare("select id, name from User where id=? and active=1").get(op);
    if (!u) throw new Error("--operator 要是一个在职用户 id");
    return u;
  };
  const 新日志 = (T, op, 批次, 句, 明细) => {
    const id = "c" + (T.toString(36) + randomBytes(10).toString("hex")).slice(0, 24);
    d.prepare("insert into AuditLog(id,at,userId,userName,action,entity,entityId,summary,detail) values(?,?,?,?,?,?,?,?,?)")
      .run(id, T, op.id, op.name, "update", "Customer", null, `[批次 ${批次} · 执行：${执行}· 依据 ${依据}] ${句}`, JSON.stringify({ 脚本: 脚本名, 批次, 执行, 依据, ...明细 }));
    return id;
  };
  const 记对象 = (日志id, ids) => { const ins = d.prepare("insert or ignore into AuditLogTarget(auditLogId,entity,entityId) values(?,?,?)"); for (const x of ids) ins.run(日志id, "Customer", x); };
  const 事务 = (f) => { d.exec("BEGIN IMMEDIATE"); try { const r = f(); d.exec("COMMIT"); return r; } catch (e) { try { d.exec("ROLLBACK"); } catch { /* 已回滚 */ } throw e; } };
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
      const 批次 = fs.readFileSync(撤 + ".batch", "utf8").trim();
      return (() => {
        const 结 = 事务(() => {
          const op = 操作人();
          const T = 现在();
          const 原日志 = d.prepare("select id from AuditLog where json_valid(detail) and json_extract(detail,'$.批次')=? and entity='Customer' and entityId is null").get(批次);
          if (!原日志) throw new Error(`找不到批次 ${批次} 的写入日志，不撤`);
          const 本批 = d.prepare("select entityId from AuditLogTarget where auditLogId=?").all(原日志.id).map((r) => r.entityId);
          const 快照行 = new Map(rows.map((x) => [x.id, x]));
          const 还了 = [], 跳 = [];
          const 还 = d.prepare("update Customer set assignWay=? where id=? and assignWay is ? and (assignLock is null or assignLock='')");
          const 现 = d.prepare("select assignWay, assignLock from Customer where id=?");
          for (const id of 本批) {
            const x = 快照行.get(id);
            const c = 现.get(id);
            if (!x || !c || !空(c.assignLock) || (c.assignWay ?? null) !== x.新) { 跳.push(id); continue; }
            if (Number(还.run(x.原 ?? null, id, x.新).changes) === 1) 还了.push(id); else 跳.push(id);
          }
          const del = d.prepare("delete from AuditLogTarget where auditLogId=? and entityId=?");
          for (const id of 还了) del.run(原日志.id, id);
          const 撤日志 = 新日志(T, op, `${批次}-undo`, `撤回：分配方式按项目重算（撤回批次 ${批次}）还回 ${还了.length} 位，没动 ${跳.length} 位`, { 撤回批次: 批次, 还: 还了.length, 没动: 跳.length, 没动的客户: 跳 });
          记对象(撤日志, 还了);
          return { 还: 还了.length, 跳 };
        });
        出(`已撤回 ${结.还} 位；写后分配方式变过、或被人工锁定、没动 ${结.跳.length} 位${结.跳.length ? "：" + 结.跳.slice(0, 50).join("、") : ""}`);
        return 0;
      })();
    }

    /* ── 写后核（只读）── */
    if (核 != null) {
      const { rows } = 读快照(核);
      const 批次 = fs.existsSync(核 + ".batch") ? fs.readFileSync(核 + ".batch", "utf8").trim() : null;
      const 原日志 = 批次 && d.prepare("select id from AuditLog where json_valid(detail) and json_extract(detail,'$.批次')=? and entity='Customer' and entityId is null").get(批次);
      const 本批 = new Set(原日志 ? d.prepare("select entityId from AuditLogTarget where auditLogId=?").all(原日志.id).map((r) => r.entityId) : []);
      const 现 = new Map(d.prepare("select id, assignWay, assignLock, deletedAt from Customer").all().map((r) => [r.id, r]));
      let 对, 不对 = 0, 没写仍旧 = 0, 没写变了 = 0, 碰了锁定 = 0, 清单外 = 0;
      对 = 0;
      const 不对ids = [];
      for (const x of rows) {
        const c = 现.get(x.id);
        if (本批.has(x.id)) {
          if (c && (c.assignWay ?? null) === x.新) 对++; else { 不对++; 不对ids.push(x.id); }
          if (c && !空(c.assignLock)) 碰了锁定++;
        } else if (c && (c.assignWay ?? null) === (x.原 ?? null)) 没写仍旧++;
        else 没写变了++;
      }
      const 快照ids = new Set(rows.map((x) => x.id));
      for (const id of 本批) if (!快照ids.has(id)) 清单外++;
      const { 客户们, 项目们 } = 读全部(d);
      const 还剩 = 推导们(客户们, 项目们, 读名表(d));
      出(`写后核：本批对象清单 ${本批.size} 位（快照 ${rows.length} 位）；清单内现值 = 新值 ${对}、不符 ${不对}${不对 ? "：" + 不对ids.slice(0, 50).join("、") : ""}；清单内带锁定标记 ${碰了锁定}；清单外多出 ${清单外}`);
      出(`没写的（跳过的）${rows.length - 本批.size} 位：仍是旧值 ${没写仍旧}、之后被改过 ${没写变了}`);
      出(`现在再算一遍：\n${摘要(还剩)}`);
      return 不对 || 碰了锁定 || 清单外 || (原日志 ? 0 : 1) ? 1 : 0;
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
    const sha = 值("--snapshot-sha256");
    if (sha && sha !== createHash("sha256").update(文本).digest("hex")) { 错("快照文件 sha256 对不上，不写"); return 2; }
    if (String(rows.length) !== 值("--expect")) { 错(`--expect ${值("--expect")} ≠ 快照行数 ${rows.length}，不写`); return 2; }
    const op = 操作人();
    const 批次文件 = 写 + ".batch";
    const T0 = 现在();
    const 批次 = fs.existsSync(批次文件) ? fs.readFileSync(批次文件, "utf8").trim() : `${北京(T0)}-assign-derive`;
    if (!fs.existsSync(批次文件)) fs.writeFileSync(批次文件, 批次, { mode: 0o600 });
    // 接着写：本批日志已经有就沿用（已写的客户记在它的对象清单里，不重复写）
    let 日志id = d.prepare("select id from AuditLog where json_valid(detail) and json_extract(detail,'$.批次')=? and entity='Customer' and entityId is null").get(批次)?.id ?? null;
    const 已写 = new Set(日志id ? d.prepare("select entityId from AuditLogTarget where auditLogId=?").all(日志id).map((r2) => r2.entityId) : []);
    const 待写 = rows.filter((x) => !已写.has(x.id));
    const 跳 = { 现值变了: [], 被锁定: [], 项目变了: [], 客户没了: [], 段放弃: [] };
    let 写数 = 0;
    const 取客户 = (ids) => d.prepare(`select id, assignWay, assignLock, deletedAt from Customer where id in (${ids.map(() => "?").join(",")})`).all(...ids);
    const 取项目 = (ids) => d.prepare(`select id, customerId, assignMode, createdAt from Project where deletedAt is null and customerId in (${ids.map(() => "?").join(",")})`).all(...ids);
    const 更新 = d.prepare("update Customer set assignWay=? where id=? and deletedAt is null and (assignLock is null or assignLock='') and assignWay is ?");
    const 段们 = 分段(待写, 每段);
    for (let 段号 = 0; 段号 < 段们.length; 段号++) {
      const 段 = 段们[段号];
      let 成 = false, 末错 = null;
      for (let 次 = 1; 次 <= 重试次数 && !成; 次++) {
        try {
          if (钩子.段前) 钩子.段前(段号, 次);
          const 结 = 事务(() => {
            const T = 现在();
            if (!日志id) 日志id = 新日志(T, op, 批次, "分配方式按项目重算：写入中", { 状态: "写入中" });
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
              if (Number(更新.run(x.新, x.id, x.原 ?? null).changes) === 1) 写了.push(x.id); else 本段跳.现值变了.push(x.id);
            }
            记对象(日志id, 写了);
            const 对象 = Number(d.prepare(`select count(*) c from AuditLogTarget where auditLogId=? and entityId in (${ids.map(() => "?").join(",")})`).get(日志id, ...ids).c);
            if (对象 !== 写了.length) throw new Error(`回读：对象清单 ${对象} ≠ 本段写入 ${写了.length}`);
            return { 写了, 本段跳 };
          });
          写数 += 结.写了.length;
          for (const k of Object.keys(结.本段跳)) 跳[k].push(...结.本段跳[k]);
          成 = true;
        } catch (e) { 末错 = e; 错(`第 ${段号 + 1} 段第 ${次} 次没写成（该段整体回滚）：${e.message}`); }
      }
      if (!成) { 跳.段放弃.push(...段.map((x) => x.id)); 错(`第 ${段号 + 1} 段重试 ${重试次数} 次仍失败，放弃（${段.length} 位没写）；原因：${末错 && 末错.message}。再跑同一条命令会接着写`); }
    }
    // 收尾：回读核条数、改批次日志的说明
    const 共写 = 日志id ? Number(d.prepare("select count(*) c from AuditLogTarget where auditLogId=?").get(日志id).c) : 0;
    if (日志id) {
      const 本批ids = new Set(d.prepare("select entityId from AuditLogTarget where auditLogId=?").all(日志id).map((r2) => r2.entityId));
      const 句 = `分配方式按项目重算：${共写} 位（${分布(rows.filter((x) => 本批ids.has(x.id))).map(([k, n]) => `${k} ${n} 位`).join("；")}）；可按批次号撤回`;
      d.prepare("update AuditLog set summary=?, detail=? where id=?").run(`[批次 ${批次} · 执行：${执行}· 依据 ${依据}] ${句}`, JSON.stringify({ 脚本: 脚本名, 批次, 执行, 依据, 条数: 共写, 快照条数: rows.length, 跳过: Object.fromEntries(Object.entries(跳).map(([k, l]) => [k, l.length])) }), 日志id);
    }
    const 放弃 = 跳.段放弃.length;
    出(`已写 ${写数} 位（本批共 ${共写} 位，批次 ${批次}）；跳过：现值变了 ${跳.现值变了.length}、被锁定 ${跳.被锁定.length}、项目变了 ${跳.项目变了.length}、客户没了 ${跳.客户没了.length}；段放弃 ${放弃} 位`);
    for (const k of ["现值变了", "被锁定", "项目变了", "客户没了", "段放弃"]) if (跳[k].length) 出(`  ${k}：${跳[k].slice(0, 20).join("、")}${跳[k].length > 20 ? " …" : ""}`);
    if (共写 !== 已写.size + 写数) { 错(`回读：对象清单 ${共写} ≠ 已写 ${已写.size + 写数}，用 --check 查、必要时 --undo`); return 1; }
    return 放弃 ? 1 : 0;
  } catch (e) {
    错("没跑成：" + e.message);
    return 1;
  } finally {
    try { d.close(); } catch { /* 已关 */ }
  }
}

module.exports = { 推导客户分配, 推导们, 最早有值的项目, 锁定类, 查锁定标记, main };
if (require.main === module) process.exit(main(process.argv.slice(2), process.env));
