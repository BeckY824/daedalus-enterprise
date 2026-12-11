/* eslint-disable @typescript-eslint/no-require-imports -- 实操造数脚本，CommonJS 单文件 */
// b2 班车（#668 二阶段 int/1209-b2）3703 实操造数：对应实操单 ~/CRM/wt/int-1209b-3703-清单.md 批 1–33（批 26 对应自检「批20-x」，批 27–33 用批 17/18 造的 X、Y、Z、W、YL、ZL、WL 和客户 ya、yb、za、zsub）。全编造、可重跑。
// 账号：复用 handson-pass.cjs 已设密码的 tm 号，只改 EntMember 的 bizRole / line / managerId（原值记进 undo，--undo 还原）；
//       Setting enterprise.watch_only 并入一对（A2 → 编造同事），原值记进 undo。不改任何 User 行（含密码、active）。
// 客户 / 项目 / 申请 / 项目组员行：一律新建，客户名、项目名带前缀「实操b2-」，id 前缀 b2-；undo 时按 id 前缀 + 名称前缀 + 挂在这些客户下的项目（含实操时新建的）一起删。
// 用法：DB=<库路径> node seed-b2.cjs           造数（先自动清掉上次本脚本造的）→ 自检
//       DB=<库路径> node seed-b2.cjs --undo    还原：删造的行、EntMember / Setting / CustomerNoSeq 恢复原值
//       加 --dry 只打印将改什么，不写库。
// 环境变量：UNDO_DIR=<目录>（可选，默认 ./shots-private；临时试跑指向别处，免得覆盖真记录）
// 只打印 id、登录名、角色，不打印号码和名称。号码全是编造的 199 段。时刻全按运行时刻相对推算，不写死日期。
// 注意：实例进程若缓存了组织表，改角色后要等缓存过期或重启实例才生效（由总控起停，本脚本不管）。
//
// 账号分配（登录名 = tm 号；全部是 handson-pass 名单里的）：
//   A  纯教练            tm000002（原渠运）        A2 纯教练 + 只看某人（造 P_HID 看不到）tm000021（原项目组员）
//   B  兼教练·销售       tm000011（原本就是 sales,coach，不改）
//   C  兼教练·销管       tm000039（原销管，加 coach）
//   D  负责人 = S1   tm000012          E 销售 = S2 tm000006          F 销管 = M1（D 的上级）tm000009
//   S3 非 M1 下属销售    tm000030          G 同事（客户 K1–K6 的负责人，不登录）tm000040
//   总管理（条线）tm000001（外贸线）  系统管理员 tm000014  市场 tm000015
//   X  管理员单身份      admin（本来就是 admin，不改）
//   Y  管理员+销售（无线）tm000034   Z 管理员+销管（无线）tm000035   W 管理员+教练（无线）tm000019
//   YL / ZL / WL 设了业务线的版本：tm000052（admin,sales 外贸）/ tm000005（admin,sales_mgr 外贸）/ tm000004（admin,coach 外贸）
//   SUBZ Z 的直属下属    tm000003（改成 sales、上级 = Z）
//   STOPPED 已停用的教练申请人 tm000010（本来就停用，改成 coach；用于批 14-3）
//   SPARE 设置页改角色用的空号 tm000020（批 9 / 批 10 的目标，原值进 undo，实操后自动随 --undo 还原）
const { DatabaseSync } = require("node:sqlite");
const fs = require("node:fs");
const path = require("node:path");
if (!process.env.DB) { console.error("请显式给 DB=<库路径>（防误写正式副本）"); process.exit(2); }
const db = new DatabaseSync(process.env.DB);
db.exec("PRAGMA busy_timeout=20000");
const has = (k) => process.argv.includes("--" + k);
const DRY = has("dry");
const DIR = process.env.UNDO_DIR || path.join(__dirname, "shots-private");
const UNDO = path.join(DIR, "seed-b2-undo.json"), IDS = path.join(DIR, "seed-b2-ids.txt");
const P = "实操b2-", IDP = "b2-";
const now = Date.now(), DAY = 864e5, HOUR = 3600e3;
const WATCH_KEY = "enterprise.watch_only";
const get = (s, ...a) => db.prepare(s).get(...a);
const all = (s, ...a) => db.prepare(s).all(...a);
const cols = (t) => new Set(all(`pragma table_info(${t})`).map((c) => c.name));
const log = [];
function run(sql, ...a) { if (DRY) { log.push(sql.slice(0, 70)); return { changes: 0 }; } return db.prepare(sql).run(...a); }
const cnt = {};
function insert(t, row) {
  const have = cols(t); const k = Object.keys(row).filter((c) => have.has(c) && row[c] !== undefined);
  cnt[t] = (cnt[t] || 0) + 1;
  if (DRY) { log.push(`insert ${t} ${row.id ?? row.customerId ?? ""}`); return; }
  db.prepare(`insert into ${t}(${k.join(",")}) values(${k.map(() => "?").join(",")})`).run(...k.map((c) => row[c]));
}
const readUndo = () => (fs.existsSync(UNDO) ? JSON.parse(fs.readFileSync(UNDO, "utf8")) : null);
const IN = (a) => a.map(() => "?").join(",");
const ORDER = ["director", "admin", "sales_mgr", "sales", "channel_ops", "marketing_mgr", "project_ops", "coach"];
const canon = (rs) => ORDER.filter((r) => rs.includes(r)).join(",");

// ---------- 还原 ----------
function undo(u) {
  if (!u) { console.log("没有 undo 记录，无需还原"); return; }
  const cs = u.customers || [];
  const d = (t, where, ...a) => { try { const n = run(`delete from ${t} where ${where}`, ...a).changes; if (n) console.log("  删", t, n); } catch (e) { console.log("  跳过", t, String(e.message).slice(0, 60)); } };
  if (!DRY) db.exec("begin");
  // 挂在这些客户下的项目（含实操时新建的）+ 按前缀的项目
  const ps = cs.length ? all(`select id from Project where customerId in (${IN(cs)}) or name like ? or id like ?`, ...cs, P + "%", IDP + "%").map((r) => r.id) : all("select id from Project where name like ? or id like ?", P + "%", IDP + "%").map((r) => r.id);
  if (ps.length) {
    for (const [t, c] of [["ProjectNodeLog", "projectId"], ["FollowUpProject", "projectId"], ["ProjectMember", "projectId"], ["EntBlocker", "projectId"], ["EntReplyOverdue", "projectId"], ["EntCoachTopic", "projectId"], ["ProjectCustomer", "projectId"], ["ProjectContact", "projectId"]]) d(t, `${c} in (${IN(ps)})`, ...ps);
    d("EntProjectMergeRequest", `fromProjectId in (${IN(ps)}) or intoProjectId in (${IN(ps)})`, ...ps, ...ps);
    d("Project", `id in (${IN(ps)})`, ...ps);
  }
  if (cs.length) {
    for (const t of ["CustomerPool", "CustomerCreator", "FollowUp", "Task", "Contact"]) d(t, `customerId in (${IN(cs)})`, ...cs);
    d("Customer", `id in (${IN(cs)})`, ...cs);
  }
  d("Customer", `name like ? or remark like ?`, P + "%", P + "%");
  for (const [uid, o] of Object.entries(u.members || {})) {
    run("update EntMember set bizRole=?, line=?, managerId=?, updatedAt=? where userId=?", o.bizRole, o.line, o.managerId, now, uid);
  }
  if (u.members) console.log("  EntMember 还原", Object.keys(u.members).length, "行");
  if ("watch" in u) {
    if (u.watch === null) { run("delete from Setting where key=?", WATCH_KEY); console.log("  删 Setting", WATCH_KEY); }
    else { run("update Setting set value=?, updatedAt=? where key=?", u.watch, now, WATCH_KEY); console.log("  Setting", WATCH_KEY, "还原"); }
  }
  if (u.seqOrig != null) { run("update CustomerNoSeq set n=? where id=1", u.seqOrig); console.log("  CustomerNoSeq 还原为", u.seqOrig); }
  if (!DRY) db.exec("commit");
}
if (has("undo")) {
  undo(readUndo());
  if (!DRY) { fs.rmSync(UNDO, { force: true }); fs.rmSync(IDS, { force: true }); }
  const left = get("select (select count(*) from Customer where name like ? or remark like ?) c, (select count(*) from Project where name like ? or id like ?) p, (select count(*) from ProjectMember where projectId like ?) m", P + "%", P + "%", P + "%", IDP + "%", IDP + "%");
  console.log("还原后带前缀行：客户", left.c, "项目", left.p, "组员行", left.m); process.exit(0);
}

// ---------- 账号 ----------
const TM = { A: "tm000002", A2: "tm000021", B: "tm000011", C: "tm000039", D: "tm000012", E: "tm000006", F: "tm000009", S3: "tm000030", G: "tm000040",
  DIR_LINE: "tm000001", SYSADM: "tm000014", MKT: "tm000015", Y: "tm000034", Z: "tm000035", W: "tm000019", YL: "tm000052", ZL: "tm000005", WL: "tm000004",
  SUBZ: "tm000003", STOPPED: "tm000010", SPARE: "tm000020" };
const uid = (t) => { const r = get("select id from User where email like ?", t + "%"); if (!r) throw new Error("没有账号 " + t); return r.id; };
const U_ = Object.fromEntries(Object.entries(TM).map(([k, t]) => [k, uid(t)]));
const A = U_.A, A2 = U_.A2, B = U_.B, C = U_.C, D = U_.D, E = U_.E, F = U_.F, S3 = U_.S3, G = U_.G;
const POOLOWN = get("select c.salesOwnerId id from CustomerPool p join Customer c on c.id=p.customerId group by 1 order by count(*) desc limit 1").id;
const who = (id) => Object.entries(U_).find(([, v]) => v === id)?.[0] ?? "?";

// 要改的 EntMember：key → 新值（只写出要变的字段）
const PLAN = {
  A: { bizRole: "coach" },
  A2: { bizRole: "coach" },
  C: { bizRole: canon(["sales_mgr", "coach"]) },
  Y: { bizRole: canon(["admin", "sales"]), line: null },
  Z: { bizRole: canon(["admin", "sales_mgr"]), line: null },
  W: { bizRole: canon(["admin", "coach"]), line: null },
  YL: { bizRole: canon(["admin", "sales"]), line: "外贸" },
  ZL: { bizRole: canon(["admin", "sales_mgr"]), line: "外贸" },
  WL: { bizRole: canon(["admin", "coach"]), line: "外贸" },
  SUBZ: { bizRole: "sales", managerId: U_.Z },
  STOPPED: { bizRole: "coach" },
  SPARE: {}, // 不改，只记原值，供批 9 / 批 10 在设置页改完后 --undo 一并还原
};

// ---------- 先清上次的（保留最初的原值）----------
const prev = readUndo();
if (prev) { console.log("清上次造数…"); undo(prev); }
const seqOrig = prev?.seqOrig ?? get("select n from CustomerNoSeq where id=1").n;
const members = {};
for (const k of Object.keys(PLAN)) {
  const id = U_[k]; const m = get("select bizRole, line, managerId from EntMember where userId=?", id);
  if (!m) throw new Error("账号 " + TM[k] + " 没有 EntMember 行");
  members[id] = prev?.members?.[id] ?? m;
}
const watchRow = get("select value v from Setting where key=?", WATCH_KEY);
const watchOrig = prev && "watch" in prev ? prev.watch : (watchRow ? watchRow.v : null);

const U = { seqOrig, members, watch: watchOrig, customers: [], named: {} };
const out = [];
let seq = get("select n from CustomerNoSeq where id=1").n;
let phoneN = 0;
const nextPhone = () => { for (;;) { const p = "199" + "0008" + String(1000 + ++phoneN).padStart(4, "0"); if (!get("select 1 x from Customer where phone=? union select 1 from Contact where phone=?", p, p)) return p; } };
function mkCustomer(key, owner, o = {}) {
  const id = IDP + "c-" + key, no = ++seq, phone = nextPhone(), name = P + "客户" + key;
  insert("Customer", { id, name, phone, salesOwnerId: owner, followStatus: "待跟进", decisionStatus: "了" + "解中", remark: name, customerNo: no, createdAt: now - 40 * DAY, updatedAt: now });
  insert("Contact", { id: IDP + "ct-" + key, name: P + "联系人" + key, phone: nextPhone(), isPrimary: 1, customerId: id, createdAt: now - 40 * DAY, updatedAt: now });
  if (o.pool) insert("CustomerPool", { customerId: id, userId: POOLOWN, reason: "手动", at: now - DAY });
  U.customers.push(id); U.named["c-" + key] = id;
  out.push(`客户 ${key} NO.${no} id=${id} 负责人=${o.pool ? "公海占位" : who(owner)}${o.pool ? "（公海）" : ""}`);
  return id;
}
function mkProject(key, customerId, owner, o = {}) {
  const id = IDP + "p-" + key, name = P + "项目" + key;
  insert("Project", { id, name, customerId, ownerId: owner, creatorId: owner, phase: "商机", node: "明确需求", result: o.result ?? null, closedAt: o.result ? now - DAY : null, pooledAt: o.pooled ? now - DAY : null, amount: 0, createdAt: now - 20 * DAY, updatedAt: now });
  U.named["p-" + key] = id;
  const mem = (o.members || []).map(([w, st, ago]) => {
    insert("ProjectMember", { id: IDP + "pm-" + key + "-" + w, projectId: id, userId: U_[w], inviteStatus: st, invitedById: st === "APPLYING" ? null : owner, createdAt: now - (ago ?? 0) });
    return `${w}:${st}`;
  });
  out.push(`项目 ${key} id=${id} 负责人=${who(owner)}${o.result ? " 已结束" : ""}${o.pooled ? " 公海" : ""} 组员行=[${mem.join(",")}]`);
  return id;
}
const APPLY = "APPLYING";

if (!DRY) db.exec("begin");
// ---- EntMember 改动 ----
for (const [k, v] of Object.entries(PLAN)) {
  if (!Object.keys(v).length) continue;
  const o = members[U_[k]];
  const nb = v.bizRole ?? o.bizRole, nl = "line" in v ? v.line : o.line, nm = "managerId" in v ? v.managerId : o.managerId;
  run("update EntMember set bizRole=?, line=?, managerId=?, updatedAt=? where userId=?", nb, nl, nm, now, U_[k]);
  out.push(`账号 ${k}=${TM[k]} bizRole ${o.bizRole} → ${nb}；line ${o.line || "无"} → ${nl || "无"}${nm !== o.managerId ? "；上级改为 " + who(nm) : ""}`);
}
// ---- 只看某人：A2 → G（P_HID 由 D 负责，A2 看不到）----
{
  let o = {}; try { const j = watchOrig == null ? {} : JSON.parse(watchOrig); o = typeof j === "string" ? JSON.parse(j) : (j && typeof j === "object" && !Array.isArray(j) ? j : {}); } catch { o = {}; }
  const n0 = Object.keys(o).length;
  o[A2] = G;
  const v = JSON.stringify(o);
  if (DRY) log.push("upsert Setting " + WATCH_KEY);
  else if (watchRow) db.prepare("update Setting set value=?, updatedAt=? where key=?").run(v, now, WATCH_KEY);
  else db.prepare("insert into Setting(key,value,updatedAt) values(?,?,?)").run(WATCH_KEY, v, now);
  out.push(`Setting ${WATCH_KEY} 并入 A2 → G（原条数 ${n0}）`);
}
// ---- 客户 ----
const K = {};
for (const k of ["k1", "k2", "k3", "k4", "k5", "k6"]) K[k] = mkCustomer(k, G);
K.kpool = mkCustomer("kpool", POOLOWN, { pool: true });
for (const k of ["d1a", "d1b", "d1c", "dp", "merge"]) K[k] = mkCustomer(k, D);
for (const k of ["m1a", "m1b", "m1c", "pm1"]) K[k] = mkCustomer(k, F);
K.s3c = mkCustomer("s3c", S3); K.ps3 = mkCustomer("ps3", S3);
K.e1 = mkCustomer("e1", E);
K.dir = mkCustomer("dir", U_.SYSADM);
K.ya = mkCustomer("ya", U_.Y); K.yb = mkCustomer("yb", U_.Y); K.yl = mkCustomer("yl", U_.YL);
K.za = mkCustomer("za", U_.Z); K.zl = mkCustomer("zl", U_.ZL); K.zsub = mkCustomer("zsub", U_.SUBZ);
// ---- 项目 / 申请 / 组员 ----
mkProject("p1", K.k3, D, { members: [["E", "JOINED"]] });                                  // 批 2 / 12 / 16：P1，组员 E，挂 G 的客户 K3
mkProject("inv", K.dp, D, { members: [["E", "INVITED"]] });                                  // 批 2：E 的邀请
mkProject("p1b", K.dp, D, { members: [["A", APPLY, HOUR], ["B", APPLY, HOUR], ["C", APPLY, HOUR]] }); // 批 12-2：存量待批 3 条
mkProject("rej", K.dp, D, { members: [["C", APPLY, HOUR]] });                                // 批 13-1：拒绝后再申请
mkProject("exp", K.dp, D, { members: [["A", APPLY, 8 * DAY], ["B", APPLY, 2 * DAY]] });      // 批 13-2：A 已过期（8 天前）、B 没过期
mkProject("void", K.dp, D, { members: [["A", APPLY, HOUR]] });                               // 批 13-3 / 15-3：去掉 A 的教练角色再批
mkProject("invt", K.dp, D, { members: [["B", APPLY, HOUR]] });                               // 批 13-3：D 直接邀请申请中的 B
mkProject("end", K.dp, D, { result: "丢单", members: [["A", APPLY, DAY]] });                 // 批 14-1：已结束项目上的存量申请
mkProject("hid", K.dp, D);                                                                   // 批 14-2：A2 看不到
mkProject("stop", K.dp, D, { members: [["STOPPED", APPLY, HOUR]] });                         // 批 14-3：申请人已停用
mkProject("ma", K.merge, D, { members: [["A", APPLY, HOUR]] });                              // 批 15-1：被并项目（带待批申请）
mkProject("mb", K.merge, D);                                                                 // 批 15-1：留下的项目
mkProject("pool", K.dp, D, { pooled: true });                                                // 批 12-1：公海项目不出申请按钮
mkProject("b", K.k2, B);                                                                     // 批 16：B 负责、挂 G 的客户 K2
mkProject("j", K.k4, D, { members: [["A", "JOINED"], ["B", "JOINED"]] });                    // 批 20-1 / 20-3：A、B 已加入，挂 K4
mkProject("k5", K.k5, D, { members: [["C", APPLY, HOUR]] });                                 // 批 20-2：C 只有待批申请，挂 K5
mkProject("k6", K.k6, D, { members: [["C", "INVITED", HOUR]] });                             // 批 20-2 补：C 只有邀请未回，挂 K6
mkProject("m1", K.pm1, F, { members: [["A", APPLY, HOUR], ["B", APPLY, HOUR]] });                                // 批 5：F 负责
mkProject("s3", K.ps3, S3, { members: [["A", APPLY, HOUR], ["B", APPLY, HOUR]] });                               // 批 5：S3 负责（非 F 下属）
mkProject("d", K.e1, E, { members: [["A", APPLY, HOUR]] });                                  // 批 8-1：另一个销售负责
mkProject("a", K.e1, E, { members: [["A", APPLY, HOUR]] });                                  // 批 10-3：系统管理员批被拒
mkProject("dir", K.dir, U_.SYSADM, { members: [["A", APPLY, HOUR], ["B", APPLY, HOUR]] });                       // 批 8-1：总管理自己负责的项目

if (!DRY) {
  db.prepare("update CustomerNoSeq set n=? where id=1").run(seq);
  db.exec("commit");
  fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
  fs.writeFileSync(UNDO, JSON.stringify(U, null, 1), { mode: 0o600 });
  fs.writeFileSync(IDS, ["# 实操b2 造数对象清单（全编造，只有 id / 登录名 / 角色）", ...Object.entries(TM).map(([k, t]) => `账号 ${k} = ${t}`), ...out, ""].join("\n"), { mode: 0o600 });
  console.log("造数完成：", JSON.stringify(cnt), "\n清单", IDS, "\n还原记录", UNDO);
} else { console.log("dry：将写入", JSON.stringify(cnt)); console.log(log.slice(0, 8).join("\n"), "\n…"); process.exit(0); }

// ---------- 自检（只读）：每条 = 清单里哪一批的数据要求 + 查库核实 ----------
const chk = [];
const ok = (batch, name, cond, extra = "") => chk.push(`${cond ? "满足" : "不满足"}  [${batch}] ${name}${extra ? "（" + extra + "）" : ""}`);
const roles = (id) => (get("select bizRole b from EntMember where userId=?", id)?.b ?? "").split(",").filter(Boolean);
const eq = (id, rs) => canon(roles(id)) === canon(rs);
const line = (id) => get("select line l from EntMember where userId=?", id)?.l || null;
const pid = (k) => IDP + "p-" + k, cid = (k) => IDP + "c-" + k;
const proj = (k) => get("select ownerId o, customerId c, result r, pooledAt pa, deletedAt del from Project where id=?", pid(k));
const mem = (k, w) => get("select inviteStatus s, createdAt t from ProjectMember where projectId=? and userId=?", pid(k), U_[w]);
const has2 = (k, w, st) => mem(k, w)?.s === st;
const custOwner = (k) => get("select salesOwnerId o from Customer where id=?", cid(k))?.o;
const hasPw = (k) => !!get("select password p from User where id=?", U_[k])?.p;
const active = (k) => get("select active a from User where id=?", U_[k])?.a === 1;
const mgr = (id) => get("select managerId m from EntMember where userId=?", id)?.m;

ok("通用", "用到的登录号都已有 handson 密码（STOPPED、G 不登录）", Object.keys(TM).filter((k) => !["STOPPED", "G"].includes(k)).every(hasPw), "只核有没有，不读值");
ok("通用", "登录号都在职（STOPPED 例外：用于批 14-3 的已停用申请人）", Object.keys(TM).filter((k) => k !== "STOPPED").every(active));
ok("批1/2/3", "销售 S1(D) 有 3 个自己负责的客户（删、转让、备用）", ["d1a", "d1b", "d1c"].every((c) => custOwner(c) === D) && eq(D, ["sales"]));
ok("批2", "项目 P1 负责人 D，E 是 JOINED 组员", proj("p1")?.o === D && has2("p1", "E", "JOINED") && eq(E, ["sales"]));
ok("批2", "E 另有一条给自己的邀请（INVITED，邀请人 D）", has2("inv", "E", "INVITED") && get("select invitedById i from ProjectMember where projectId=? and userId=?", pid("inv"), E)?.i === D);
ok("批4", "销管 M1(F) 的直属下属含 S1(D)；S3 不是 F 的直属下属；各有客户", eq(F, ["sales_mgr", "sales"]) && mgr(D) === F && mgr(S3) !== F && custOwner("s3c") === S3 && custOwner("m1a") === F && custOwner("m1b") === F);
ok("批5", "P_M1 负责人 F、P_S3 负责人 S3；各挂两条待批申请（A、B，批一条拒一条）", proj("m1")?.o === F && proj("s3")?.o === S3 && ["m1", "s3"].every((k) => has2(k, "A", APPLY) && has2(k, "B", APPLY)));
ok("批6", "F 另有一个自己负责的客户可删（回收站）", custOwner("m1c") === F);
ok("批7/8", "系统管理员 tm000014 是 director、无业务线；条线总管理 tm000001 含 director 且设了业务线", eq(U_.SYSADM, ["director"]) && !line(U_.SYSADM) && roles(U_.DIR_LINE).includes("director") && !!line(U_.DIR_LINE));
ok("批8", "P_D 负责人是另一个销售 E 且有待批申请；P_DIR 负责人是系统管理员且有两条待批申请（A、B，批一条拒一条）", proj("d")?.o === E && has2("d", "A", APPLY) && proj("dir")?.o === U_.SYSADM && has2("dir", "A", APPLY) && has2("dir", "B", APPLY));
ok("批9/10", "设置页改角色的目标空号 tm000020 在职、原值已记 undo", active("SPARE") && !!members[U_.SPARE]);
ok("批10", "P_A 负责人是另一个销售 E 且有待批申请", proj("a")?.o === E && has2("a", "A", APPLY));
ok("批11c/d", "市场 tm000015 是 marketing_mgr；公海里有 1 位测试客户（查重撞公海领取）", eq(U_.MKT, ["marketing_mgr"]) && !!get("select 1 x from CustomerPool where customerId=?", cid("kpool")));
ok("批12", "A 纯教练、B 兼教练·销售、C 兼教练·销管；D 负责人；E 销售；F 销管且是 D 的上级", eq(A, ["coach"]) && eq(B, ["sales", "coach"]) && eq(C, ["sales_mgr", "coach"]) && eq(D, ["sales"]) && eq(E, ["sales"]) && eq(F, ["sales_mgr", "sales"]) && mgr(D) === F);
ok("批12-1", "P1 由 D 负责，A / B / C 都不在 P1 组里（含待批）", proj("p1")?.o === D && !mem("p1", "A") && !mem("p1", "B") && !mem("p1", "C"));
ok("批12-1", "三类不出申请按钮的项目：自己负责（B 的 P_B）、已在组（A、B 在 P_J）、公海项目", proj("b")?.o === B && has2("j", "A", "JOINED") && has2("j", "B", "JOINED") && !!proj("pool")?.pa);
ok("批12-2", "P1b 上 A / B / C 各一条待批（凑够 6 条处理量）", has2("p1b", "A", APPLY) && has2("p1b", "B", APPLY) && has2("p1b", "C", APPLY));
ok("批13-1", "拒绝后再申请：P_REJ 上 C 有一条待批", has2("rej", "C", APPLY));
ok("批13-2", "过期：P_EXP 上 A 的申请已超 7 天、B 的没超", now - mem("exp", "A").t > 7 * DAY && now - mem("exp", "B").t < 7 * DAY);
ok("批13-3", "作废 / 直接邀请：P_VOID 上 A 待批、P_INVT 上 B 待批", has2("void", "A", APPLY) && has2("invt", "B", APPLY));
ok("批14-1", "P_END 已结束且有 A 的存量申请", !!proj("end")?.r && has2("end", "A", APPLY));
{
  const watch = (() => { try { let o = JSON.parse(get("select value v from Setting where key=?", WATCH_KEY).v); if (typeof o === "string") o = JSON.parse(o); return o; } catch { return {}; } })();
  ok("批14-2", "P_HID 由 D 负责；A2 是纯教练、设了只看某人（目标 G，不是 D），所以看不到 P_HID", proj("hid")?.o === D && eq(A2, ["coach"]) && watch[A2] === G && G !== D);
}
ok("批14-3", "STOPPED 已停用、是教练，P_STOP 上有它的待批申请", !active("STOPPED") && eq(U_.STOPPED, ["coach"]) && has2("stop", "STOPPED", APPLY));
ok("批15-1", "被并项目 P_MA（待批 A）和留下的 P_MB 同客户同负责人", proj("ma")?.c === proj("mb")?.c && proj("ma")?.o === proj("mb")?.o && has2("ma", "A", APPLY));
ok("批15-3", "申请中的人 A 不在 P_VOID 的 JOINED 名单里", mem("void", "A")?.s !== "JOINED");
ok("批16", "G 的客户 K1 无任何项目；K2 下有 B 负责的 P_B；K3 下有 P1 且 E 是组员", !get("select 1 x from Project where customerId=?", cid("k1")) && proj("b")?.c === cid("k2") && proj("p1")?.c === cid("k3") && [1, 2, 3].every((i) => custOwner("k" + i) === G));
ok("批17", "X = admin（单身份，无业务线）；Y admin+销售、Z admin+销管、W admin+教练，均无业务线", eq(get("select id from User where email='admin'").id, ["admin"]) && eq(U_.Y, ["admin", "sales"]) && eq(U_.Z, ["admin", "sales_mgr"]) && eq(U_.W, ["admin", "coach"]) && !line(U_.Y) && !line(U_.Z) && !line(U_.W));
ok("批17", "Y / Z 各有自己负责的客户；Z 有直属下属 SUBZ 且其名下有客户（可转）", custOwner("ya") === U_.Y && custOwner("za") === U_.Z && mgr(U_.SUBZ) === U_.Z && custOwner("zsub") === U_.SUBZ && eq(U_.SUBZ, ["sales"]));
ok("批18-1", "设业务线的 YL / ZL / WL 都带业务线「外贸」", eq(U_.YL, ["admin", "sales"]) && eq(U_.ZL, ["admin", "sales_mgr"]) && eq(U_.WL, ["admin", "coach"]) && [U_.YL, U_.ZL, U_.WL].every((x) => line(x) === "外贸") && custOwner("yl") === U_.YL && custOwner("zl") === U_.ZL);
ok("批18-3", "Y 有两个自己负责的客户（合并候选只列自己的），同事 G 的客户作「只能按完整号码」对照", custOwner("ya") === U_.Y && custOwner("yb") === U_.Y && custOwner("k1") === G);
ok("批20-1", "B 兼教练·销售已加入（JOINED）K4 名下项目 P_J；K4 负责人是同事 G", has2("j", "B", "JOINED") && custOwner("k4") === G && proj("j")?.c === cid("k4") && eq(B, ["sales", "coach"]));
ok("批20-2", "C 兼教练·销管在 K5 名下项目 P_K5 只有待批申请（未加入）；另 P_K6 上只有 INVITED；K5 / K6 负责人是 G", has2("k5", "C", APPLY) && !has2("k5", "C", "JOINED") && custOwner("k5") === G && has2("k6", "C", "INVITED") && custOwner("k6") === G && eq(C, ["sales_mgr", "coach"]));
ok("批20-3", "纯教练 A 在 P_J 组员名单里（JOINED）", has2("j", "A", "JOINED") && eq(A, ["coach"]));
ok("（库）", "CustomerNoSeq 已推到最大客户号；带前缀客户数 = 记录数", get("select n from CustomerNoSeq where id=1").n === seq && get("select count(*) c from Customer where name like ?", P + "%").c === U.customers.length);
ok("（库）", "同人同项目只有一行申请 / 组员", get("select count(*) c from (select projectId,userId from ProjectMember where projectId like ? group by 1,2 having count(*)>1)", IDP + "%").c === 0);
console.log("自检：\n" + chk.join("\n"));
if (chk.some((x) => x.startsWith("不满足"))) process.exit(1);
