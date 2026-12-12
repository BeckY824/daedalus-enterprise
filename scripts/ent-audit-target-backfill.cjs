/* eslint-disable @typescript-eslint/no-require-imports -- 服务器上直接用 node 跑的 CommonJS 脚本（node:sqlite），不依赖应用代码，不进打包 */
/* 历史批量操作记录回填成「按客户可查」（1213A-B3；Even E-1236 六.1：799 条带编号清单的回填，101 条补不回的以后按批次号翻）。
 *
 * 只写 AuditLogTarget（对象清单）一张表的新行（INSERT OR IGNORE），不改 AuditLog 任何一行、不碰客户和项目。
 * 取哪些日志：对象类型 Customer、对象栏为空（entityId 空）、还没有对象清单的；从明细 JSON 里递归捞出长得像 id 的字符串，
 *   只留库里真有的客户 id（含进了回收站的；用户 id、项目 id 不在 Customer 表里，自然筛掉）。捞不到任何客户的 = 补不回的那一类，只计数。
 * 输出只有计数和日志 id，不打印客户名、号码、员工名。
 *
 * 空跑（只读）：node ent-audit-target-backfill.cjs <db> [--list-out <文件>]      出条数（日志条数、能补的、补不回的、涉及客户数、按动作分），名单每行：日志 id、客户 id；打印 sha256
 * 写：          CONFIRM=yes node … <db> --apply --expect N（= 名单行数，空跑打印的）--rollback <新文件> --operator <在职用户 id> [--basis E-1236]
 *               事务内重算，行数不符整笔不写；写完回读；回滚文件（本批写的每一行）提交后才落名；另记一条批次日志（对象栏空）说明条数
 * 撤：          CONFIRM=yes node … <db> --undo <回滚文件> --operator <在职用户 id>   删回滚文件里的那些行，只删这些
 */
const fs = require("node:fs");
const { randomBytes, createHash } = require("node:crypto");

const 脚本名 = "ent-audit-target-backfill.cjs";
const 执行 = "Becky（服务商）";
const 像id = /^c[a-z0-9]{20,}$/;
const 北京 = (ms) => new Date(ms + 8 * 3600e3).toISOString().slice(0, 19).replace(/[-: T]/g, "");

/** 纯函数：从明细 JSON 文本里递归捞出像 id 的字符串（去重、保持出现顺序）。不是 JSON / 空 = [] */
function 捞ids(detail) {
  if (!detail || typeof detail !== "string") return [];
  let v;
  try { v = JSON.parse(detail); } catch { return []; }
  const 出 = new Set();
  const 走 = (x) => {
    if (typeof x === "string") { if (像id.test(x)) 出.add(x); }
    else if (Array.isArray(x)) x.forEach(走);
    else if (x && typeof x === "object") Object.values(x).forEach(走);
  };
  走(v);
  return [...出];
}

function main(argv, env, 现在 = () => Date.now(), 出 = console.log, 错 = console.error) {
  const { DatabaseSync } = require("node:sqlite");
  const 开关 = ["--apply"], 带值 = ["--list-out", "--expect", "--rollback", "--operator", "--undo", "--basis"];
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
  if (!库) { 错("用法：<crm.db> [--list-out F | --apply --expect N --rollback F --operator ID | --undo F --operator ID]"); return 2; }
  const 值 = (k) => { const i = argv.indexOf(k); return i < 0 ? null : argv[i + 1]; };
  const 写 = argv.includes("--apply"), 撤 = 值("--undo");
  if (写 && 撤) { 错("--apply 和 --undo 只能给一个"); return 2; }
  if ((写 || 撤) && env.CONFIRM !== "yes") { 错("要 CONFIRM=yes"); return 2; }
  const 依据 = 值("--basis") ?? "E-1236";
  if (!/^E-\d{3,}$/.test(依据)) { 错("--basis 要写成 E-编号"); return 2; }
  const d = new DatabaseSync(库, { readOnly: !(写 || 撤) });
  d.exec("PRAGMA busy_timeout=15000");
  if (!Number(d.prepare("select count(*) c from sqlite_master where type='table' and name='AuditLogTarget'").get().c)) { 错("库里没有 AuditLogTarget 表（先跑迁移 20261213200100），不跑"); return 2; }
  const 操作人 = () => {
    const op = 值("--operator");
    const u = op && d.prepare("select id, name from User where id=? and active=1").get(op);
    if (!u) throw new Error("--operator 要是一个在职用户 id");
    return u;
  };
  const 事务 = (f, 提交后 = () => {}) => {
    d.exec("BEGIN IMMEDIATE");
    try { f(); d.exec("COMMIT"); } catch (e) { try { d.exec("ROLLBACK"); } catch { /* 已回滚 */ } 错("没写（整体回滚）：" + e.message); return 1; }
    提交后();
    return 0;
  };

  if (撤) {
    const r = JSON.parse(fs.readFileSync(撤, "utf8"));
    return 事务(() => {
      const op = 操作人();
      const del = d.prepare("delete from AuditLogTarget where auditLogId=? and entityId=?");
      let n = 0;
      for (const [a, c] of r.pairs) n += Number(del.run(a, c).changes);
      const T = 现在();
      d.prepare("insert into AuditLog(id,at,userId,userName,action,entity,entityId,summary,detail) values(?,?,?,?,?,?,?,?,?)")
        .run("c" + (T.toString(36) + randomBytes(10).toString("hex")).slice(0, 24), T, op.id, op.name, "update", "Customer", null,
          `[批次 ${r.批次}-undo · 执行：${执行}· 依据 ${依据}] 撤回：历史批量记录的对象清单回填（撤回批次 ${r.批次}）删 ${n} 行`, JSON.stringify({ 脚本: 脚本名, 批次: `${r.批次}-undo`, 执行, 依据, 删: n }));
      出(`已撤回，删 ${n} 行`);
    });
  }

  // 日志们：对象类型 Customer、对象栏空、还没有对象清单
  const 日志们 = d.prepare("select id, action, detail from AuditLog a where entity='Customer' and (entityId is null or entityId='') and not exists (select 1 from AuditLogTarget t where t.auditLogId=a.id) order by at, id").all();
  const 候选 = 日志们.map((l) => ({ ...l, ids: 捞ids(l.detail) }));
  const 全部ids = [...new Set(候选.flatMap((l) => l.ids))];
  const 在库 = new Set();
  for (let i = 0; i < 全部ids.length; i += 5000) {
    for (const r of d.prepare("select id from Customer where id in (select value from json_each(?))").all(JSON.stringify(全部ids.slice(i, i + 5000)))) 在库.add(r.id);
  }
  const 行 = [], 动作计数 = {}; let 能补 = 0, 补不回 = 0; const 客户们 = new Set();
  for (const l of 候选) {
    const 有 = l.ids.filter((x) => 在库.has(x));
    if (!有.length) { 补不回++; continue; }
    能补++;
    动作计数[l.action] = (动作计数[l.action] ?? 0) + 1;
    for (const c of 有) { 行.push([l.id, c]); 客户们.add(c); }
  }
  const 摘要 = () => `没有对象清单、对象栏空的客户批量日志 ${日志们.length} 条：能补 ${能补} 条（共 ${行.length} 行、涉及 ${客户们.size} 位客户），补不回 ${补不回} 条；能补的按动作分：${Object.entries(动作计数).map(([k, v]) => `${k} ${v}`).join("、") || "无"}`;

  if (!写) {
    出(摘要());
    const 名单 = 值("--list-out");
    if (名单) {
      const 文本 = 行.map(([a, c]) => `${a}\t${c}`).join("\n") + (行.length ? "\n" : "");
      fs.writeFileSync(名单, 文本, { mode: 0o600 }); fs.chmodSync(名单, 0o600);
      出(`名单 ${行.length} 行已存 ${名单}，sha256 ${createHash("sha256").update(文本).digest("hex")}`);
    }
    return 0;
  }
  const 回滚 = 值("--rollback");
  if (!回滚 || fs.existsSync(回滚)) { 错("--rollback 要给一个还不存在的新文件"); return 2; }
  if (String(行.length) !== 值("--expect")) { 错(`--expect ${值("--expect")} ≠ 事务外重算行数 ${行.length}，不写`); return 2; }
  const 批次 = `${北京(现在())}-audit-target`;
  const 写了 = [];
  return 事务(() => {
    const op = 操作人();
    const ins = d.prepare("insert or ignore into AuditLogTarget(auditLogId,entity,entityId) values(?,?,?)");
    for (const [a, c] of 行) if (Number(ins.run(a, "Customer", c).changes) === 1) 写了.push([a, c]);
    const 回读 = 写了.filter(([a, c]) => d.prepare("select 1 from AuditLogTarget where auditLogId=? and entityId=?").get(a, c)).length;
    if (回读 !== 写了.length) throw new Error(`回读：${回读} ≠ ${写了.length}`);
    const T = 现在();
    d.prepare("insert into AuditLog(id,at,userId,userName,action,entity,entityId,summary,detail) values(?,?,?,?,?,?,?,?,?)")
      .run("c" + (T.toString(36) + randomBytes(10).toString("hex")).slice(0, 24), T, op.id, op.name, "update", "Customer", null,
        `[批次 ${批次} · 执行：${执行}· 依据 ${依据}] 历史批量记录的对象清单回填：${能补} 条日志、${写了.length} 行（补不回 ${补不回} 条）`, JSON.stringify({ 脚本: 脚本名, 批次, 执行, 依据, 日志条数: 能补, 行数: 写了.length, 补不回 }));
    出(`已写 ${写了.length} 行（${能补} 条日志，批次 ${批次}）；补不回 ${补不回} 条`);
  }, () => fs.writeFileSync(回滚, JSON.stringify({ 批次, pairs: 写了 }), { mode: 0o600 }));
}

module.exports = { 捞ids, main };
if (require.main === module) process.exit(main(process.argv.slice(2), process.env));
