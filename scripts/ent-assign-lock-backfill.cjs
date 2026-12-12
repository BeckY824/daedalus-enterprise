/* eslint-disable @typescript-eslint/no-require-imports -- 服务器上直接用 node 跑的 CommonJS 脚本（node:sqlite），不依赖应用代码，不进打包 */
/* 分配方式「锁定」标记存量补写（1213A-B3；Even E-1236 四：公海捞取 149 + 个人自持 4,940 + 人工改过 29 = 5,097 位；脚本批量改过的 118 位不算人工、不锁）。
 *
 * 写的只有 Customer.assignLock 一格（取值：人工锁定 / 公海捞取 / 个人自持，哪类就写哪类），原来有值的不动；不顶 updatedAt，不发通知，不动项目。
 * 一次写只记**一条**批次操作日志（action=update，对象栏空），涉及的客户逐个记进 AuditLogTarget（和产品里批量操作同一套，按客户可查）。
 * 「人工改过」只认页面上手动改的（操作日志里有以「修改客户」开头、含「分配方式」的留痕）；批次脚本写的留痕以「[批次」开头，不算。
 * 输出只有计数和客户 id，不打印客户名、号码、员工名。
 *
 * 四步（不用的参数一律拒）：
 *   空跑（只读）：node ent-assign-lock-backfill.cjs <db> [--list-out <名单文件>]            出分类计数；名单每行：客户 id、标记值；打印名单 sha256
 *   快照：        node … <db> --snapshot-out <快照文件>                                   把将要写的每位的现值（assignWay / assignLock）存成 JSON（600），打印 sha256
 *   写：          CONFIRM=yes node … <db> --apply --snapshot <快照文件> --expect N --operator <在职用户 id> [--snapshot-sha256 <值>] [--basis E-1236]
 *                 事务内重算；快照里的人现值或标记变了的跳过并计数；写完回读条数、对象清单条数不符整笔回滚；批次号写进 <快照文件>.batch
 *   撤：          CONFIRM=yes node … <db> --undo <快照文件> --operator <在职用户 id>
 *                 只撤本批对象清单里的（批次号读 <快照文件>.batch；写时跳过的、快照里有但没写的不碰）：标记还是本批写的值、分配方式也还是写时那个值的才还成快照里的值；
 *                 写后分配方式又变过 / 标记被人改过的跳过，单列打印客户 id、写进撤回日志；删已撤回那几位的对象清单；记一条撤回日志
 *                 批次号文件、先写 .batch.tmp 再在提交成功后改名，崩溃不丢
 * 前提：库里已有 Customer.assignLock 列和 AuditLogTarget 表（迁移 20261213200000 / 20261213200100）；没有就不跑。
 */
const fs = require("node:fs");
const { randomBytes, createHash } = require("node:crypto");

const 脚本名 = "ent-assign-lock-backfill.cjs";
const 执行 = "Becky（服务商）";
const 空 = (v) => v == null || String(v).trim() === "";
const 北京 = (ms) => new Date(ms + 8 * 3600e3).toISOString().slice(0, 19).replace(/[-: T]/g, "");

/** 纯函数：客户们 = [{ id, assignWay, assignLock }]（没删），人工 = Set<客户 id> → { 行: [{id, 值}], 统计 }。原来标记有值的不动 */
function 分类(客户们, 人工) {
  const 行 = [], 统计 = { 客户数: 客户们.length, 公海捞取: 0, 个人自持: 0, 人工锁定: 0, 原来已有标记: 0 };
  for (const c of 客户们) {
    if (!空(c.assignLock)) { 统计.原来已有标记++; continue; }
    const 现 = 空(c.assignWay) ? "" : String(c.assignWay).trim();
    const 值 = 现 === "公海捞取" || 现 === "个人自持" ? 现 : 人工.has(c.id) ? "人工锁定" : null;
    if (!值) continue;
    行.push({ id: c.id, 值 });
    统计[值]++;
  }
  行.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { 行, 统计 };
}

function main(argv, env, 现在 = () => Date.now(), 出 = console.log, 错 = console.error) {
  const { DatabaseSync } = require("node:sqlite");
  const 开关 = ["--apply"], 带值 = ["--list-out", "--snapshot-out", "--snapshot", "--snapshot-sha256", "--expect", "--operator", "--undo", "--basis"];
  let 库 = null;
  const 见过 = new Set();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("-")) {
      if (!开关.includes(a) && !带值.includes(a)) { 错(`不认识的参数「${a}」，不跑（什么都没写）`); return 2; }
      if (见过.has(a)) { 错(`参数「${a}」给了两遍，不跑`); return 2; }
      见过.add(a);
      if (带值.includes(a)) { const v = argv[i + 1]; if (v == null || v.startsWith("--")) { 错(`参数「${a}」后面缺值，不跑`); return 2; } i++; }
    } else if (库 == null) 库 = a;
    else { 错(`多出来的参数「${a}」，不跑`); return 2; }
  }
  if (!库) { 错("用法：<crm.db> [--list-out F | --snapshot-out F | --apply --snapshot F --expect N --operator ID | --undo F --operator ID]"); return 2; }
  const 值 = (k) => { const i = argv.indexOf(k); return i < 0 ? null : argv[i + 1]; };
  const 写 = argv.includes("--apply"), 撤 = 值("--undo"), 快照出 = 值("--snapshot-out");
  if ((写 ? 1 : 0) + (撤 ? 1 : 0) + (快照出 ? 1 : 0) > 1) { 错("--apply、--undo、--snapshot-out 只能给一个"); return 2; }
  if ((写 || 撤) && env.CONFIRM !== "yes") { 错("要 CONFIRM=yes"); return 2; }
  const 依据 = 值("--basis") ?? "E-1236";
  if (!/^E-\d{3,}$/.test(依据)) { 错("--basis 要写成 E-编号"); return 2; }

  const d = new DatabaseSync(库, { readOnly: !(写 || 撤) });
  d.exec("PRAGMA busy_timeout=15000");
  const 有列 = d.prepare("select count(*) c from pragma_table_info('Customer') where name='assignLock'").get().c;
  const 有表 = d.prepare("select count(*) c from sqlite_master where type='table' and name='AuditLogTarget'").get().c;
  if (!Number(有列) || !Number(有表)) { 错("库里没有 Customer.assignLock 列或 AuditLogTarget 表（先跑迁移 20261213200000 / 20261213200100），不跑"); return 2; }
  const 现算 = () => {
    const 客户们 = d.prepare("select id, assignWay, assignLock from Customer where deletedAt is null").all();
    const 人工 = new Set(d.prepare("select distinct entityId from AuditLog where entity='Customer' and action='update' and entityId is not null and summary like '修改客户%' and summary like '%分配方式%'").all().map((r) => r.entityId));
    return 分类(客户们, 人工);
  };
  const 摘要 = (s) => `没删客户 ${s.客户数} 位；要标：公海捞取 ${s.公海捞取}、个人自持 ${s.个人自持}、人工锁定 ${s.人工锁定}，合计 ${s.公海捞取 + s.个人自持 + s.人工锁定} 位；原来已有标记 ${s.原来已有标记} 位不动`;
  const 落文件 = (路径, 文本) => { fs.writeFileSync(路径, 文本, { mode: 0o600 }); fs.chmodSync(路径, 0o600); return createHash("sha256").update(文本).digest("hex"); };
  const 操作人 = () => {
    const op = 值("--operator");
    const u = op && d.prepare("select id, name from User where id=? and active=1").get(op);
    if (!u) throw new Error("--operator 要是一个在职用户 id");
    return u;
  };
  const 事务 = (f, 提交前 = () => {}, 提交后 = () => {}, 回滚后 = () => {}) => {
    d.exec("BEGIN IMMEDIATE");
    try { f(); 提交前(); d.exec("COMMIT"); } catch (e) { try { d.exec("ROLLBACK"); } catch { /* 已回滚 */ } 回滚后(); 错("没写（整体回滚）：" + e.message); return 1; }
    提交后();
    return 0;
  };
  const 日志 = (T, op, 批次, 句, 明细, 对象ids) => {
    const id = "c" + (T.toString(36) + randomBytes(10).toString("hex")).slice(0, 24);
    d.prepare("insert into AuditLog(id,at,userId,userName,action,entity,entityId,summary,detail) values(?,?,?,?,?,?,?,?,?)")
      .run(id, T, op.id, op.name, "update", "Customer", null, `[批次 ${批次} · 执行：${执行}· 依据 ${依据}] ${句}`, JSON.stringify({ 脚本: 脚本名, 批次, 执行, 依据, ...明细 }));
    const ins = d.prepare("insert or ignore into AuditLogTarget(auditLogId,entity,entityId) values(?,?,?)");
    for (const x of 对象ids) ins.run(id, "Customer", x);
    return id;
  };

  if (撤) {
    const 快照 = JSON.parse(fs.readFileSync(撤, "utf8"));
    const 批次 = fs.readFileSync(撤 + ".batch", "utf8").trim();
    return 事务(() => {
      const op = 操作人();
      const T = 现在();
      // 只撤本批**真写进去的**：以本批日志的对象清单为准（写步跳过的、快照里有但没写的不在清单里，一概不碰）
      const 原日志 = d.prepare("select id from AuditLog where json_valid(detail) and json_extract(detail,'$.批次')=? and entity='Customer' and entityId is null").get(批次);
      if (!原日志) throw new Error(`找不到批次 ${批次} 的写入日志，不撤`);
      const 本批 = new Set(d.prepare("select entityId from AuditLogTarget where auditLogId=?").all(原日志.id).map((r) => r.entityId));
      const 快照行 = new Map(快照.rows.map((x) => [x.id, x]));
      let 还 = 0;
      const 还了 = [], 跳 = [];
      for (const id of 本批) {
        const x = 快照行.get(id);
        const c = d.prepare("select assignWay, assignLock from Customer where id=?").get(id);
        // 写后分配方式又变过、或锁标记已不是本批写的值（被人改过 / 清掉）：不碰，单列
        if (!x || !c || c.assignLock !== x.值 || (c.assignWay ?? null) !== (x.现分配方式 ?? null)) { 跳.push(id); continue; }
        if (Number(d.prepare("update Customer set assignLock=? where id=? and assignLock=? and assignWay is ?").run(x.旧标记 ?? null, id, x.值, x.现分配方式 ?? null).changes) === 1) 还了.push(id);
        else 跳.push(id);
      }
      还 = 还了.length;
      const del = d.prepare("delete from AuditLogTarget where auditLogId=? and entityId=?");
      for (const id of 还了) del.run(原日志.id, id);
      日志(T, op, `${批次}-undo`, `撤回：分配方式锁定标记（撤回批次 ${批次}）还回 ${还} 位，没动 ${跳.length} 位`, { 撤回批次: 批次, 还, 没动: 跳.length, 没动的客户: 跳 }, 还了);
      出(`已撤回 ${还} 位；写后分配方式变过或标记被改过、没动 ${跳.length} 位${跳.length ? "：" + 跳.slice(0, 50).join("、") : ""}`);
    });
  }

  const o = 现算();
  if (!写) {
    出(摘要(o.统计));
    const 文本 = o.行.map((x) => `${x.id}\t${x.值}`).join("\n") + (o.行.length ? "\n" : "");
    const 名单 = 值("--list-out");
    if (名单) 出(`名单 ${o.行.length} 行已存 ${名单}，sha256 ${落文件(名单, 文本)}`);
    if (快照出) {
      const 现值 = new Map(d.prepare("select id, assignWay, assignLock from Customer where deletedAt is null").all().map((r) => [r.id, r]));
      const 内容 = JSON.stringify({ 脚本: 脚本名, 依据, 条数: o.行.length, rows: o.行.map((x) => ({ id: x.id, 值: x.值, 旧标记: 现值.get(x.id)?.assignLock ?? null, 现分配方式: 现值.get(x.id)?.assignWay ?? null })) });
      出(`快照 ${o.行.length} 位已存 ${快照出}，sha256 ${落文件(快照出, 内容)}`);
    }
    return 0;
  }
  const 路径 = 值("--snapshot");
  if (!路径) { 错("--apply 要 --snapshot <快照文件>"); return 2; }
  const 文本 = fs.readFileSync(路径, "utf8");
  const sha = 值("--snapshot-sha256");
  if (sha && sha !== createHash("sha256").update(文本).digest("hex")) { 错("快照文件 sha256 对不上，不写"); return 2; }
  const 快照 = JSON.parse(文本);
  if (String(快照.rows.length) !== 值("--expect")) { 错(`--expect ${值("--expect")} ≠ 快照行数 ${快照.rows.length}，不写`); return 2; }
  const 批次 = `${北京(现在())}-assign-lock`;
  const 批次文件临时 = 路径 + ".batch.tmp";
  const 码 = 事务(() => {
    const op = 操作人();
    const T = 现在();
    const 现 = new Map(d.prepare("select id, assignWay, assignLock from Customer where deletedAt is null").all().map((r) => [r.id, r]));
    let 写数 = 0; const 跳 = [], 写了 = [];
    const 更新 = d.prepare("update Customer set assignLock=? where id=? and assignLock is null");
    for (const x of 快照.rows) {
      const c = 现.get(x.id);
      if (!c || !空(c.assignLock) || (c.assignWay ?? null) !== (x.现分配方式 ?? null)) { 跳.push(x.id); continue; }
      if (Number(更新.run(x.值, x.id).changes) === 1) { 写数++; 写了.push(x.id); } else 跳.push(x.id);
    }
    const 日志id = 日志(T, op, 批次, `分配方式锁定标记补写：${写数} 位（公海捞取 / 个人自持 / 人工锁定）`, { 条数: 写数, 跳过: 跳.length }, 写了);
    const 对象 = Number(d.prepare("select count(*) c from AuditLogTarget where auditLogId=?").get(日志id).c);
    if (对象 !== 写数) throw new Error(`回读：对象清单 ${对象} ≠ 写入 ${写数}`);
    const 标 = Number(d.prepare("select count(*) c from Customer where id in (select entityId from AuditLogTarget where auditLogId=?) and assignLock is not null").get(日志id).c);
    if (标 !== 写数) throw new Error(`回读：有标记 ${标} ≠ 写入 ${写数}`);
    出(`已写 ${写数} 位（批次 ${批次}）；现值或标记变了、跳过 ${跳.length} 位${跳.length ? "：" + 跳.slice(0, 20).join("、") : ""}`);
  }, () => fs.writeFileSync(批次文件临时, 批次, { mode: 0o600 }), () => fs.renameSync(批次文件临时, 路径 + ".batch"), () => { try { fs.unlinkSync(批次文件临时); } catch { /* 没写出来 */ } });
  // 批次号文件：提交前先写临时文件，提交成功才改名（提交后才写会在崩溃时丢；提交失败则删掉临时文件）
  return 码;
}

module.exports = { 分类, main };
if (require.main === module) process.exit(main(process.argv.slice(2), process.env));
