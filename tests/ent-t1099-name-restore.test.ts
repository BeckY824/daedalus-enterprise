/** 换回原号（name-restore.ts）的认法：假读数，只看认得准不准。号码都是编的 */
import { describe, it, expect, vi } from "vitest";
vi.mock("@/lib/enterprise/switch", async (原) => ({ ...(await 原<object>()), 企业版: () => true }));
import { 名字写前把关, 认回打码名, type 名字读 } from "@/lib/enterprise/name-restore";
import { 名字号打码, 名字里逐个号码, 名字号规整 } from "@/lib/name-phone";
import { 公海名打码 } from "@/lib/pool-phone-mask";
const [甲, 乙, 丙, 同] = ["13811115678", "13822225678", "13833335678", "138****5678"];
type 库 = { 自?: Record<string, unknown>; 客?: Record<string, unknown>; 联?: string[]; 项?: string[] };
const 读 = (m: string, k: 库): 名字读 => {
  const f = (r: unknown[]) => ({ findMany: async () => r as never });
  const o: Record<string, unknown> = { customer: f(k.客 ? [{ id: "c", ...k.客 }] : []), contact: f((k.联 ?? []).map((name) => ({ name }))), project: f((k.项 ?? []).map((name) => ({ name }))) };
  if (k.自) o[m] = f([{ customerId: "c", ...k.自 }]);
  return o as 名字读;
};
const 写 = async (model: string, 列: string, 值: string, k: 库, op = "update") => {
  const m = model[0].toLowerCase() + model.slice(1);
  try {
    const r = await 名字写前把关(读(m, k), model, op, { ...(op === "create" ? {} : { where: { id: "x" } }), data: { [列]: 值, customerId: "c" } });
    return (r.data as Record<string, string>)[列];
  } catch (e) { return (e as Error).name; }
};
const 拒 = "打码名错误";

describe("几个号打码后一样：认不准就不存成别人的号", () => {
  const 客 = { name: `某 ${甲} 和 ${乙}`, shortName: `某${甲}` };
  it("全称两个号、简称一个：全称删掉一个 → 拒；各列原样交回 → 各回各的", async () => {
    expect(await 写("Customer", "name", `某 ${同}`, { 客 })).toBe(拒);
    expect(await 写("Customer", "name", `某 ${同} 和 ${同}`, { 客 })).toBe(客.name);
    expect(await 写("Customer", "shortName", `某${同}`, { 客 })).toBe(客.shortName);
    expect(await 写("Customer", "name", `某 ${同}`, { 客: { name: `某 ${甲}`, shortName: `某${乙}` } })).toBe(`某 ${甲}`);
  });
  it("名下几处的号不一样：新联系人拒，新待办照写星号，都不挑一个", async () => {
    expect(await 写("Contact", "name", `新 ${同}`, { 客: { name: `某 ${甲}` }, 项: [`项 ${丙} 和 ${乙}`] }, "create")).toBe(拒);
    expect(await 写("Task", "title", `回访 ${同}`, { 客: { name: "某" }, 联: [`王 ${甲}`], 项: [`项 ${丙} 和 ${乙}`] }, "create")).toBe(`回访 ${同}`);
  });
  it("收货人：整串对得上哪个就是哪个；对不上又认不准 → 拒", async () => {
    const 认 = (自己: string[], 值: string) => 认回打码名(读("customer", { 客: { name: "某" } }), "c", 自己, [值]);
    expect(await 认([`王 ${甲}`, `李 ${乙}`], `李 ${同}`)).toEqual({ ok: true, 值: [`李 ${乙}`] });
    expect(await 认([`王 ${甲}`, `李 ${甲} ${乙}`], `李 ${同}`)).toMatchObject({ ok: false });
  });
  it("号和人对调了位置 → 拒", async () => {
    const 自 = { title: `张 ${甲}，李 ${乙}` };
    expect(await 写("Task", "title", `李 ${同}，张 ${同}`, { 自 })).toBe(拒);
    expect(await 写("Task", "title", `张 ${同}，李 ${同}，明天`, { 自 })).toBe(`张 ${甲}，李 ${乙}，明天`);
    for (const [一, 二] of [["子总 ", "丑总 "], ["张三电话：", "李四电话："]]) {
      expect(await 写("Task", "title", `${二}${同}，${一}${同}`, { 自: { title: `${一}${甲}，${二}${乙}` } }), 一).toBe(拒);
    }
  });
  it("自己的号删了别的字，不会被名下整串一样的名字顶掉", async () => {
    expect(await 写("Contact", "name", 同, { 自: { name: `老王 ${丙}` }, 客: { name: 甲 } })).toBe(丙);
  });
  it("号码紧挨着加号、星号、别的数字：改了旁边的字也换得回", async () => {
    for (const 号 of ["+14155551234", "+1 415 555 1234", `*${甲}*`, `${甲}*801`, "2+971234995678", `${甲}+971234995678`]) {
      const 自 = { title: `回访 ${号}` }, 码 = 名字号打码(自.title);
      expect(码, 号).toContain("****");
      expect(await 写("Task", "title", `再次${码}`, { 自 }), 号).toBe(`再次回访 ${号}`);
      expect(await 写("Contact", "name", `新${码}`, { 自: { name: 自.title } }), 号).toBe(`新回访 ${号}`);
    }
  });
  it("短的打码样子不套进别的星号里", async () => {
    expect(await 写("Task", "title", "找 4008001278 和 138****7812".replace("4008001278", 名字号打码("4008001278")), { 自: { title: "找 4008001278" } })).toContain("138****7812");
  });
});

it("各种写法的号两三个一起，打码后原样交回：号都还是原来的", async () => {
  const 池 = [甲, 乙, 丙, "+8613811115678", "138-1111-5678", "02112345678", "02198765678", "010-12345678", "4008001278", "9712345678", "9898765478", "+9712345678", "+971234995678", "0571-88001278", "+85291234567", "+12345678", "+6581235678"];
  const 号 = (t: string) => { const r: string[] = []; 名字里逐个号码(t, (h) => { r.push(名字号规整(h)); return h; }); return r.join(); };
  const 坏: string[] = [];
  for (const a of 池) for (const b of 池) for (const c of ["", ...池]) for (const 尾 of ["", "，明天"]) {
    const t = `回访 ${a} 和 ${b}${c && ` 再 ${c}`}`, g = await 写("Task", "title", 名字号打码(t) + 尾, { 自: { title: t } });
    if (g !== 拒 && 号(g) !== 号(t)) 坏.push(`${t} → ${g}`);
    if (!尾 && g !== t) 坏.push(`${t} → ${g}`);
  }
  expect(坏.slice(0, 5)).toEqual([]);
});

describe("换回：加字、加空格、同一号两种写法（T-1340）", () => {
  const [A, M, B] = ["02112345678", "13900001111", "02198765678"];
  it("两个同区号座机夹一个手机号，句尾加字：三个号都换回原来那个", async () => {
    const title = `回访 ${A} 和 ${M} 再 ${B}`, 码 = 公海名打码(title, true);
    expect(码).not.toContain(A);
    expect(await 写("Task", "title", `${码}，明天`, { 自: { title } })).toBe(`${title}，明天`);
  });
  it("两个号打码后一样，中间只多个空格：能存不错位；对调照旧拒", async () => {
    const [甲号, 乙号] = ["13900001111", "13900021111"], 码 = "139****1111";
    const 自 = { title: `张 ${甲号}，李 ${乙号}` };
    expect(await 写("Task", "title", `张 ${码}， 李 ${码}`, { 自 })).toBe(`张 ${甲号}， 李 ${乙号}`);
    expect(await 写("Task", "title", `李 ${码}， 张 ${码}`, { 自 })).toBe(拒);
  });
  it("客户名里另有一个号打码后和自己的一样：抄客户名进来加字，拒，不换成自己的号", async () => {
    const [自号, 客号] = ["02112345678", "02198765678"];
    const 客名 = `张 13900001111 李 ${客号} 王 13900021111`;
    const 改 = `${公海名打码(客名, true)}，明天`;
    expect(await 写("Task", "title", 改, { 自: { title: `张 ${自号}` }, 客: { name: 客名 } })).toBe(拒);
    // 自己那条原样加字照旧能存
    const 码 = 公海名打码(`张 ${自号}`, true);
    expect(await 写("Task", "title", `${码}，明天`, { 自: { title: `张 ${自号}` }, 客: { name: 客名 } })).toBe(`张 ${自号}，明天`);
  });
  it("同一号出现两次、原写法不同：各换回各的写法", async () => {
    const title = "电话 139-0000-1111 微信 13900001111";
    expect(await 写("Task", "title", `${名字号打码(title)}，明天`, { 自: { title } })).toBe(`${title}，明天`);
  });
});
