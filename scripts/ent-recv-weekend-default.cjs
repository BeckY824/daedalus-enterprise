/* eslint-disable @typescript-eslint/no-require-imports -- 服务器上直接用 node 跑的 CommonJS 脚本（node:sqlite），不进打包 */
/* 「周末、节假日也接收」默认改成开之前，把老成员现在的「关」显式存下来（E-1240，12-12）。
 * 背景：旧代码把「和默认一样」的格删掉，所以「表里没有这一格」= 旧默认（周末假日不接收）。默认翻开后，没有这一格的人会被读成「开」，
 * 本人自己关过又被旧代码删格的人会被悄悄还原。本脚本把「在职、表里没有这一格、建号早于 --before」的人显式写成 { 接收: true, 周末假日接收: false }。
 * 不含人名；只改 Setting enterprise.receive_self；写操作在 AuditLog 留一条；回滚文件只记 id。
 *
 * 先后顺序：等「全员打开」的新代码已经起来之后再跑；--before 取「全员打开」那一刻（这一刻之前建号的算老成员）；空跑数出 0 条就不写。
 * 写入的格带批次标记（批次 = 回滚文件里的批次）；本人在设置页一存，标记就没了，撤回只认批次相同的格。
 *
 * 空跑（默认）：node ent-recv-weekend-default.cjs <db> --before <ISO 时刻>
 * 写：  CONFIRM=yes node … <db> --before <ISO 时刻> --apply --expect N --rollback <新文件> --operator <在职用户 id>
 * 撤回：CONFIRM=yes node … <db> --undo <回滚文件> --operator <在职用户 id>（只撤本脚本写的、批次标记还在的格）
 */
const fs = require("node:fs");
const { randomBytes } = require("node:crypto");
const K = "enterprise.receive_self";
const 关 = Object.freeze({ 接收: true, 周末假日接收: false });
const 是这批关的 = (x, 批次) => !!x && typeof x === "object" && x.批次 === 批次 && x.接收 === 关.接收 && x.周末假日接收 === 关.周末假日接收;

const 毫秒 = (v) => (typeof v === "number" ? v : typeof v === "bigint" ? Number(v) : Date.parse(String(v)));

/** 纯函数：该显式写成关的人 = 在职成员里，表里没有这一格、建号早于 before 的。人们 = [{ id, createdAt }]，before = 毫秒 */
function 算(表, 人们, before) {
  return 人们.filter((u) => !(u.id in 表) && 毫秒(u.createdAt) < before).map((u) => u.id).sort();
}
/** 纯函数：撤回，只撤「现在还带这一批标记、值也没变」的格（本人存过的格没有标记，值一样也不撤）；返回 [新表, 撤了几个] */
function 撤(表, ids, 批次) {
  const 新 = { ...表 };
  let n = 0;
  for (const id of ids) {
    const x = 新[id];
    if (!是这批关的(x, 批次)) continue;
    delete 新[id];
    n++;
  }
  return [新, n];
}

function main(argv, env) {
  const { DatabaseSync } = require("node:sqlite");
  const [db, ...a] = argv;
  const 有 = (k) => a.includes(k);
  const 值 = (k) => { const i = a.indexOf(k); return i < 0 ? null : a[i + 1]; };
  const 写 = 有("--apply"), 回 = 值("--undo");
  if ((写 || 回) && env.CONFIRM !== "yes") { console.error("要 CONFIRM=yes"); return 2; }
  const d = new DatabaseSync(db, { readOnly: !(写 || 回) });
  if (写 || 回) d.exec("PRAGMA busy_timeout=10000");
  const 读 = () => d.prepare("select value from Setting where key=?").get(K)?.value ?? null;
  const 存 = (v) => d.prepare("insert into Setting(key,value,updatedAt) values(?,?,?) on conflict(key) do update set value=excluded.value,updatedAt=excluded.updatedAt").run(K, v, Date.now());
  const 验操作人 = () => {
    const op = 值("--operator");
    const u = op && d.prepare("select name from User where id=? and active=1").get(op);
    if (!u) throw new Error("--operator 要是一个在职用户 id");
    return { op, u };
  };
  const 记 = (summary, detail) => {
    const { op, u } = 验操作人();
    d.prepare("insert into AuditLog(id,at,userId,userName,action,entity,entityId,summary,detail) values(?,?,?,?,?,?,?,?,?)")
      .run("rw" + randomBytes(12).toString("hex"), Date.now(), op, u.name + "（执行：服务商）", "update", "Setting", K, summary, JSON.stringify(detail));
  };
  const 事务 = (f) => { d.exec("BEGIN IMMEDIATE"); try { f(); d.exec("COMMIT"); } catch (e) { d.exec("ROLLBACK"); console.error("没写：" + e.message); return 1; } return 0; };

  if (回) {
    const r = JSON.parse(fs.readFileSync(回, "utf8"));
    return 事务(() => {
      验操作人();
      const [新, n] = 撤(JSON.parse(读() ?? "{}"), r.ids, r.批次);
      存(JSON.stringify(新));
      记(`撤回：老成员「周末、节假日也接收」显式关（${n} 人）`, { 批次: r.批次 });
      console.log(`已撤回 ${n} 人，本人后来改过的跳过 ${r.ids.length - n} 人`);
    });
  }
  const before = 值("--before") ? Date.parse(值("--before")) : NaN;
  if (!Number.isFinite(before)) { console.error("要 --before <ISO 时刻>（这个时刻之前建号的在职成员算老成员）"); return 2; }
  const 现算 = () => {
    const 表 = JSON.parse(读() ?? "{}");
    const 人们 = d.prepare("select u.id as id, u.createdAt as createdAt from User u join EntMember m on m.userId=u.id where u.active=1").all();
    return { 表, 人数: 人们.length, ids: 算(表, 人们, before) };
  };
  if (!写) {
    const o = 现算();
    console.log(`在职成员 ${o.人数} 人；表里已有格 ${Object.keys(o.表).length}；要显式写成关 ${o.ids.length} 人`);
    console.log(`空跑结束，没写。写入时带：--expect ${o.ids.length}`);
    return 0;
  }
  const N = Number(值("--expect")), F = 值("--rollback");
  if (!Number.isInteger(N) || !F || fs.existsSync(F)) { console.error("要 --expect 和一个不存在的 --rollback 文件"); return 2; }
  return 事务(() => {
    验操作人(); // 先验操作人，再生成回滚文件（否则漏写 --operator 会留下文件、重试被拒）
    const o = 现算();
    if (o.ids.length !== N) throw new Error(`实数 ${o.ids.length} ≠ ${N}`);
    const 批次 = "recvdef-" + Date.now();
    for (const id of o.ids) o.表[id] = { ...关, 批次 };
    fs.writeFileSync(F, JSON.stringify({ 批次, ids: o.ids }), { mode: 0o600 });
    存(JSON.stringify(o.表));
    记(`老成员「周末、节假日也接收」显式存成关（${o.ids.length} 人，默认改成开之前）`, { 批次, ids: o.ids, 依据: "E-1240" });
    console.log(`已写 ${o.ids.length} 人，批次 ${批次}`);
  });
}

module.exports = { 算, 撤, 关 };
if (require.main === module) process.exit(main(process.argv.slice(2), process.env));
