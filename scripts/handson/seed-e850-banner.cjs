/* eslint-disable @typescript-eslint/no-require-imports */
// E-1158 ② / E-850 实操造数（不跑，由 3703 实操时手动执行）：已批准二次新建撞号，卡头不再挂「本次录入已拦截」；撞待分配号码仍拦。
// 全编造：号码 199 段、客户名 / 项目名带前缀「实操e850-」、id 前缀 e850-；不改 User / EntMember，只借用已有的两个销售号（环境变量给 userId）。
// 用法：DB=<库路径> SALES_ID=<销售 userId> APPROVER_ID=<销售管理 userId> node seed-e850-banner.cjs         造数（先清掉上次本脚本造的）
//       DB=<库路径> node seed-e850-banner.cjs --undo                                                        删掉本脚本造的行
// 造出三组（号码在输出里，只打印编造号码和 id）：
//   A：号码 A 的老客户（负责人 = OWNER_ID，有真人在跟的项目）+ 本人已批准二次新建 → 应放行：向导查号码 / 首页「+」查重卡头不含「本次录入已拦截」，保存放行
//   B：号码 B 的老客户无项目 + 已批准 → 同 A（老客户无项目分支）
//   C：号码 C 的老客户是待分配（待分配线索占着）+ 已批准 → 仍拦：卡头仍是「本次录入已拦截」，保存被挡
// 实操三项：① 销售号走建档向导输号码 A；② 同号走首页「+」查重（或 AI 建档）输 A / B，卡头不再红「已拦截」；③ 输 C 仍拦。
const { DatabaseSync } = require("node:sqlite");
if (!process.env.DB) { console.error("请显式给 DB=<库路径>（防误写正式副本）"); process.exit(2); }
const db = new DatabaseSync(process.env.DB);
db.exec("PRAGMA busy_timeout=20000");
const UNDO = process.argv.includes("--undo");
const P = "实操e850-", IDP = "e850-";
const all = (s, ...a) => db.prepare(s).all(...a);
const now = new Date().toISOString();
function ins(table, obj) {
  const cols = all(`pragma table_info("${table}")`);
  const row = { ...obj };
  for (const c of cols) {
    if (c.name in row || c.pk || c.dflt_value != null || !c.notnull) continue;
    row[c.name] = /INT|BOOL|REAL|FLOAT|DOUBLE/i.test(c.type) ? 0 : /DATE|TIME/i.test(c.type) ? now : "";
  }
  const ks = Object.keys(row);
  db.prepare(`insert into "${table}" (${ks.map((k) => `"${k}"`).join(",")}) values (${ks.map(() => "?").join(",")})`).run(...ks.map((k) => (row[k] instanceof Date ? row[k].toISOString() : row[k])));
}
function 清() {
  const cids = all(`select id from Customer where id like ?`, IDP + "%").map((r) => r.id);
  for (const id of cids) {
    db.prepare(`delete from Project where customerId=?`).run(id);
    db.prepare(`delete from Contact where customerId=?`).run(id);
    db.prepare(`delete from Customer where id=?`).run(id);
  }
  db.prepare(`delete from EntRepeatCreateGate where id like ?`).run(IDP + "%");
  return cids.length;
}
console.log(`清掉上次造的客户 ${清()} 个`);
if (UNDO) process.exit(0);
const { SALES_ID, APPROVER_ID, OWNER_ID } = process.env;
if (!SALES_ID || !APPROVER_ID || !OWNER_ID) { console.error("需要 SALES_ID（录入人）、APPROVER_ID（批准人）、OWNER_ID（老客户负责人，≠ SALES_ID）"); process.exit(2); }
const DAY = 864e5, t = Date.now();
const 组 = [
  { 键: "A", 号: "19900085001", 项目: true, 待: false },
  { 键: "B", 号: "19900085002", 项目: false, 待: false },
  { 键: "C", 号: "19900085003", 项目: true, 待: true },
];
for (const g of 组) {
  const cid = `${IDP}c-${g.键}`;
  ins("Customer", { id: cid, name: `${P}客户${g.键}`, phone: "", salesOwnerId: OWNER_ID, createdAt: new Date(t - 400 * DAY), updatedAt: new Date(t - 400 * DAY) });
  ins("Contact", { id: `${IDP}k-${g.键}`, customerId: cid, name: "", phone: g.号, isPrimary: 1, createdAt: new Date(t - 400 * DAY) });
  if (g.项目) ins("Project", { id: `${IDP}p-${g.键}`, name: `${P}项目${g.键}`, customerId: cid, ownerId: OWNER_ID, creatorId: OWNER_ID, phase: "线索", node: "潜客培育", bizLine: "内贸", ...(g.待 ? { awaitAssignAt: new Date(t - 2 * DAY) } : {}), createdAt: new Date(t - 400 * DAY), updatedAt: new Date(t - 400 * DAY) });
  ins("EntRepeatCreateGate", { id: `${IDP}g-${g.键}`, numberValue: g.号, userId: SALES_ID, payload: "{}", prevAt: new Date(t - 2 * DAY), approverId: APPROVER_ID, status: "已批准", decidedAt: new Date(t - 1 * DAY), createdAt: new Date(t - 2 * DAY) });
  console.log(`${g.键}：号码 ${g.号}，客户 id ${cid}，${g.项目 ? (g.待 ? "待分配线索" : "有项目") : "无项目"}`);
}
