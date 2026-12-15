/**
 * 换人状态模块（src/lib/swap-state.ts）的带种子随机顺序测试：事件乱序、超时、失败、忽略、撤销。
 * 每步核：① 卡的「现」只在对得上的令号 + 取到现值时才变，且变成最近一次点的那位；② 写入的客户 = 行上那位；
 * ③ 没有在途请求时不在换、也没有永久灰（项目要么在途有请求，要么给了重试）。
 * 故意写错的变体（忽略令号 / 写入取原来那位 / 超时不放卡 / 项目超时后晚到丢掉）各自要在不少于三成种子上红。
 * 数据编造；不碰时钟（令号由测试自己递增）。
 */
import { describe, expect, it } from "vitest";
import { 初始状态, 归约, 在换, 批能确认, 项目提示, 写给谁, 行标, 说明句, 卡可确认, type 事件, type 换人态 } from "../src/lib/swap-state";

const 种子数 = Number(process.env.SWAP_FUZZ_SEEDS ?? 300);
function rng(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
type 变体 = "无" | "忽略令" | "写原" | "超时不放" | "项目晚到丢";
type 请求 = { 类: "候选" | "现值" | "项目"; id: string; 令?: number; 客户?: string };
const 文们 = { c1: "星河 · NO.00001", c2: "星河 · NO.00002", c3: "星河 · NO.00003" };
const 种类 = ["add_followup", "add_plan", "set_status", "update_customer", "set_status", "update_customer"];

function 跑(seed: number, 变: 变体): string | null {
  const r = rng(seed);
  const 选 = <T,>(a: readonly T[]) => a[Math.floor(r() * a.length)];
  const n = 3 + Math.floor(r() * 3);
  const 卡种 = Array.from({ length: n }, (_, i) => ({ id: `p${i}`, kind: 选(种类), customerId: i === n - 1 && r() < 0.3 ? "c9" : "c1" }));
  let s: 换人态 = 初始状态(卡种);
  let 令 = 0;
  const 待: 请求[] = [];
  const 目标记 = new Map<string, { 令: number; 目标: string }>();
  const 取到 = new Set<string>();
  const 原 = (id: string) => 卡种.find((k) => k.id === id)!.customerId;
  for (const c of s.卡们) if (c.可换) 待.push({ 类: "候选", id: c.id });
  const 卡 = (id: string) => s.卡们.find((c) => c.id === id)!;
  const 发 = (e: 事件): string | null => {
    let ev = e;
    if (变 === "忽略令" && (e.类 === "现值到" || e.类 === "现值败")) { const 要 = 卡(e.id).要; if (要) ev = { ...e, 令: 要.令 }; }
    if (变 === "超时不放" && e.类 === "现值败" && e.话 === "超时") return null;
    if (变 === "项目晚到丢" && e.类 === "项目到" && 卡(e.id).项目?.态 === "超时") return null;
    const 前 = s;
    s = 归约(s, ev);
    if (e.类 === "点换" || e.类 === "只换这张") {
      for (const c of s.卡们) {
        const p0 = 前.卡们.find((x) => x.id === c.id)!;
        const 新要 = c.要 && c.要 !== p0.要 ? c.要 : null;
        if (新要) 目标记.set(c.id, { 令: 新要.令, 目标: 新要.目标 });
        else if (p0.现 !== c.现) 目标记.set(c.id, { 令: e.令, 目标: c.现! });
      }
    }
    // 同步卡侧动作：要取现值的发请求；项目在途且没有请求的发请求
    for (const c of s.卡们) {
      if (c.要?.段 === "取现值" && !待.some((q) => q.类 === "现值" && q.id === c.id && q.令 === c.要!.令) && !取到.has(`${c.id}|${c.要.令}|发`)) { 取到.add(`${c.id}|${c.要.令}|发`); 待.push({ 类: "现值", id: c.id, 令: c.要.令 }); }
      if (c.项目?.态 === "在途" && !待.some((q) => q.类 === "项目" && q.id === c.id && q.客户 === c.项目!.客户)) 待.push({ 类: "项目", id: c.id, 客户: c.项目.客户 });
    }
    for (const c of s.卡们) {
      const p = 前.卡们.find((x) => x.id === c.id)!;
      if (p.现 !== c.现) {
        const 记 = 目标记.get(c.id);
        if (!记 || 记.目标 !== c.现) return `${c.id} 现变成 ${c.现}，最近一次点的是 ${记?.目标}`;
        if (c.要现值 && !取到.has(`${c.id}|${记.令}|到`)) return `${c.id} 没取到本次现值就换了`;
      }
    }
    return null;
  };
  const 在途 = () => 待.some((q) => q.类 !== "项目");
  const 查灰 = (): string | null => {
    if (!在途() && 在换(s)) return "没有在途请求却一直在换（永久灰）";
    for (const c of s.卡们) if (c.写 === "idle" && c.项目?.态 === "在途" && c.项目.客户 === c.现 && !待.some((q) => q.类 === "项目" && q.id === c.id && q.客户 === c.现)) return `${c.id} 项目在途却没有请求`;
    return null;
  };
  for (const c of s.卡们) if (c.项目) 待.push({ 类: "项目", id: c.id, 客户: c.项目.客户 });
  // 开场：多数种子候选先到齐（真实里常是这样），少数留着乱序
  if (r() < 0.85) while (待.some((q) => q.类 === "候选")) { const q = 待.splice(待.findIndex((x) => x.类 === "候选"), 1)[0]; const e = 发({ 类: "候选到", id: q.id, 文们: 原(q.id) === "c1" ? 文们 : null }); if (e) return e; }
  for (let step = 0; step < 60; step++) {
    const 动 = r();
    let 错: string | null = null;
    if (动 < 0.22 && 待.length) {
      const 迟 = 待.filter((x) => x.类 === "项目" && 卡(x.id).项目?.态 === "超时"); const q = 待.splice(待.indexOf(迟.length && r() < 0.5 ? 选(迟) : 待[Math.floor(r() * 待.length)]), 1)[0], 败 = r() < 0.2;
      if (q.类 === "候选") 错 = 败 ? 发({ 类: "候选败", id: q.id }) : 发({ 类: "候选到", id: q.id, 文们: 原(q.id) === "c1" ? 文们 : null });
      else if (q.类 === "现值") { if (败) 错 = 发({ 类: "现值败", id: q.id, 令: q.令!, 话: "x" }); else { 取到.add(`${q.id}|${q.令}|到`); 错 = 发({ 类: "现值到", id: q.id, 令: q.令!, 值: { followStatus: "初次接触" } }); } }
      else {
        const 超 = 卡(q.id).项目?.态 === "超时" && 卡(q.id).项目?.客户 === q.客户;
        错 = 败 ? 发({ 类: "项目败", id: q.id, 客户: q.客户! }) : 发({ 类: "项目到", id: q.id, 客户: q.客户! });
        if (!败 && 超 && !错 && 卡(q.id).项目?.态 !== "到了") 错 = "超时后晚到的项目没认";
      }
    } else if (动 < 0.36 && 待.length) {
      const 项 = 待.filter((x) => x.类 === "项目"); const q = 项.length && r() < 0.9 ? 选(项) : 待[Math.floor(r() * 待.length)];
      if (q.类 === "现值") {
        错 = 发({ 类: "现值败", id: q.id, 令: q.令!, 话: "超时" });
        const c = 卡(q.id);
        if (!错 && r() < 0.8 && c.写 === "idle" && c.候选.态 === "到了" && !在换(s)) { const 目标 = 选(["c1", "c2", "c3"].filter((x) => x !== c.现)); 令 += 1; 错 = 发({ 类: "点换", 来自: c.id, 目标, 文: 文们[目标 as "c1"], 令 }); }
      }
      else if (q.类 === "项目") 错 = 发({ 类: "项目超时", id: q.id, 客户: q.客户! });
      else 错 = 发({ 类: "候选败", id: q.id });
      if (!错 && q.类 === "候选") 待.splice(待.indexOf(q), 1);
    } else if (动 < 0.66) {
      const c = 选(s.卡们.filter((x) => x.可换 && x.候选.态 === "到了" && x.写 === "idle"));
      if (c) { const 目标 = 选(["c1", "c2", "c3"].filter((x) => x !== c.现)); 令 += 1; 错 = 发({ 类: "点换", 来自: c.id, 目标, 文: 文们[目标 as "c1"], 令 }); }
    } else if (动 < 0.7) { 令 += 1; 错 = 发({ 类: "只换这张", 令 }); }
    else if (动 < 0.86) {
      const ids = s.卡们.filter((c) => c.写 === "idle").map((c) => c.id).filter(() => r() < 0.8);
      if (批能确认(s, ids)) for (const id of ids) {
        错 = 发({ 类: "写中", id }) ?? 错;
        const 写 = 变 === "写原" ? 原(id) : 写给谁(s, id);
        if (写 !== 卡(id).现) 错 = 错 ?? `${id} 写给 ${写}，行上是 ${卡(id).现}`;
        if (行标(s, id).文 !== undefined && 卡(id).候选.态 === "到了" && 文们[卡(id).现 as "c1"] !== 行标(s, id).文) 错 = 错 ?? `${id} 行标签对不上`;
        错 = 发({ 类: "写好", id }) ?? 错;
      }
    } else if (动 < 0.89) { const c = 选(s.卡们.filter((x) => x.写 === "idle")); if (c) 错 = 发({ 类: "忽略", id: c.id }); }
    else if (动 < 0.95) { const c = 选(s.卡们.filter((x) => x.写 === "done")); if (c) { 错 = 发({ 类: "撤销好", id: c.id }); } }
    else { const c = 选(s.卡们.filter((x) => 项目提示(s, x.id))); if (c) 错 = 发({ 类: "项目请求", id: c.id, 客户: c.现! }); }
    说明句(s);
    错 = 错 ?? 查灰();
    if (错) return `seed ${seed} step ${step}: ${错}`;
  }
  // 收尾：现值、候选全部超时放掉，项目有提示的点重试，再把项目结果都送到；能确认的得能确认
  while (待.some((q) => q.类 !== "项目")) {
    const q = 待.splice(待.findIndex((x) => x.类 !== "项目"), 1)[0];
    const e = q.类 === "候选" ? 发({ 类: "候选败", id: q.id }) : 发({ 类: "现值败", id: q.id, 令: q.令!, 话: "超时" });
    if (e) return `seed ${seed} 收尾: ${e}`;
  }
  for (const c of s.卡们) if (c.写 === "idle" && 项目提示(s, c.id) === "失败") 发({ 类: "项目请求", id: c.id, 客户: c.现! });
  while (待.length) { const q = 待.shift()!; const e = 发({ 类: "项目到", id: q.id, 客户: q.客户! }); if (e) return `seed ${seed} 收尾: ${e}`; }
  const 余 = s.卡们.filter((c) => c.写 === "idle").map((c) => c.id);
  if (余.length && !批能确认(s, 余)) return `seed ${seed} 收尾后仍不能确认：${余.filter((id) => !卡可确认(s, id)).join(",")}`;
  return null;
}

describe("换人状态：随机顺序", () => {
  it(`正常实现 ${种子数} 个种子都不红`, () => {
    const 红: string[] = [];
    for (let i = 1; i <= 种子数; i++) { const e = 跑(i, "无"); if (e) 红.push(e); }
    expect(红.slice(0, 3)).toEqual([]);
  });
  for (const 变 of ["忽略令", "写原", "超时不放", "项目晚到丢"] as const) {
    it(`故意写错「${变}」红的种子不少于三成`, () => {
      let 红 = 0;
      for (let i = 1; i <= 种子数; i++) if (跑(i, 变)) 红 += 1;
      console.log("变体", 变, "红", 红, "/", 种子数);
      expect(红).toBeGreaterThanOrEqual(种子数 * 0.3);
    });
  }
});
