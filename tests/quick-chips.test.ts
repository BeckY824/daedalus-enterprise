/** 常用筛选胶囊（T-0860）的规矩：键和值的名单、坏数据、跳过、比对。写库那一半在 user-pref.test.ts */
import { describe, expect, it } from "vitest";
import { 客户额外条目们 } from "@/lib/enterprise/customer-extra-filters";
import { 能用的, 认选项, 都认, 取筛组, 同一组, 改胶囊, 跳过话, 久未跟进顺带, 读胶囊文, 胶囊xf键, 胶囊最多, 验筛组, 验胶囊名, type 胶囊 } from "@/lib/quick-chips";

const 颗 = (id: string, 名 = id): 胶囊 => ({ id, 名, 筛: { level: "A" } });

describe("验", () => {
  it("只收名单里的键：搜索词、手机号、页码、排序、子集都拒；有一项不对整组不收", () => {
    expect(验筛组("customers", { level: "~A,B", salesOwnerId: "u_1", scope: "mine", idleDays: "30", createdFrom: "2020-02-29", xf: `hasemail:0;lastfollow:2020-01-01~;assignway:${["指定分配", "自动分配", "公海捞取"].map(encodeURIComponent).join(",")}` })).toBeTruthy();
    for (const k of ["keyword", "phone", "page", "pageSize", "sort", "batch", "directOf", "channelIds", "f", "pool", "ownerId", "__proto__", "constructor"])
      expect(验筛组("customers", JSON.parse(`{"level":"A","${k}":"1"}`)), k).toBeNull();
    for (const [k, v] of [["salesOwnerId", "张 三"], ["scope", "all"], ["idleDays", "0"], ["createdFrom", "2020-02-30"], ["xf", "nope:1"], ["xf", "hasphone:138"], ["xf", ""], ["level", ""], ["level", 1], ["level", "长".repeat(61)], ["level", "a\u0000"]])
      expect(验筛组("customers", { [k as string]: v }), `${k}=${v}`).toBeNull();
    for (const v of [null, [], {}, "a"]) expect(验筛组("projects", v)).toBeNull();
  });
  it("xf 的条目和客户页同一份", () => {
    expect([...胶囊xf键].sort()).toEqual(客户额外条目们({ 企业版: true, 看得到电话: true }).map((x) => x.键).sort());
  });
  it("名字：去空白，空的、超长、带看不见的字符的不收", () => {
    expect(验胶囊名("  重点  客户 ")).toBe("重点 客户");
    for (const v of ["", "  ", "十三个字十三个字十三个字十", "a\u202eb", 1, null]) expect(验胶囊名(v)).toBeNull();
  });
  it("坏数据：整格坏当没存过，坏的单颗丢掉、好的留着，多出的不要", () => {
    expect(读胶囊文("customers", "{坏")).toBeUndefined();
    expect(读胶囊文("customers", '{"a":1}')).toBeUndefined();
    expect(读胶囊文("customers", JSON.stringify([颗("a"), "x", null, 颗("a", "重号"), { ...颗("b"), 筛: { level: 1 } }, { ...颗("c"), 名: 3 }, 颗("d")]))!.map((x) => x.id)).toEqual(["a", "d"]);
    expect(读胶囊文("customers", JSON.stringify(Array.from({ length: 20 }, (_, i) => 颗(`x${i}`))))).toHaveLength(胶囊最多);
  });
});

it("改：只动那一颗；同名、满了、删掉了的说清楚", () => {
  const 旧 = [颗("a"), 颗("b")], id = () => "新";
  expect(改胶囊("customers", 旧, { 做: "改名", id: "a", 名: "甲" }, id)).toEqual({ ok: true, 值: [颗("a", "甲"), 颗("b")] });
  expect(改胶囊("customers", 旧, { 做: "删", id: "b" }, id)).toEqual({ ok: true, 值: [颗("a")] });
  expect(改胶囊("customers", 旧, { 做: "改名", id: "没", 名: "甲" }, id)).toMatchObject({ ok: false, error: expect.stringContaining("删掉") });
  expect(改胶囊("customers", 旧, { 做: "存", 名: "a", 筛: { level: "A" } }, id)).toMatchObject({ ok: false, error: expect.stringContaining("同名") });
  expect(改胶囊("customers", Array.from({ length: 胶囊最多 }, (_, i) => 颗(`x${i}`)), { 做: "存", 名: "新", 筛: { level: "A" } }, id)).toMatchObject({ ok: false, error: expect.stringContaining("先删一个") });
  for (const 坏 of [null, "删", { 做: "清空" }, { 做: "存", 名: "新", 筛: { keyword: "某" } }]) expect(改胶囊("customers", 旧, 坏, id).ok).toBe(false);
});

it("套用：没有的项、停用的值跳过，多选剩几个用几个；只报筛选项名、不带值", () => {
  const r = 能用的("customers", { salesOwnerId: "u9", level: "~A,B", dept: "d1", idleDays: "30" }, { salesOwnerId: 认选项(["u1"]), level: 认选项(["A"], true), idleDays: 都认 });
  expect(r).toEqual({ 筛: { level: "A", idleDays: "30" }, 跳过: ["负责人", "级别"], 没有: ["部门"] });
  expect(JSON.stringify(r)).not.toContain("u9");
  expect(跳过话(r)).toBe("负责人、级别里有现在选不到或看不到的；这一页没有部门这一项");
});

it("筛选项下线了：老胶囊留着，那一项不套、不参与比对；改名、存别的、删别的都不把它从库里弄丢", () => {
  const 库 = JSON.stringify([{ id: "a", 名: "老", 筛: { level: "A", 下线的: "1", scope: "all" } }, 颗("b")]);
  const 读 = 读胶囊文("customers", 库)!;
  expect(读[0].筛).toEqual({ level: "A", 下线的: "1", scope: "all" });
  expect(能用的("customers", 读[0].筛, { level: 都认, scope: 都认 })).toEqual({ 筛: { level: "A" }, 跳过: ["范围"], 没有: ["其他条件"] });
  for (const 做 of [{ 做: "改名", id: "a", 名: "新名" }, { 做: "删", id: "b" }, { 做: "存", 名: "再存", 筛: { level: "B" } }]) {
    const r = 改胶囊("customers", 读, 做, () => "n");
    expect(r.ok && 读胶囊文("customers", JSON.stringify(r.值))![0].筛).toEqual({ level: "A", 下线的: "1", scope: "all" });
  }
  expect(改胶囊("customers", 读, { 做: "存", 名: "混", 筛: { level: "A", 下线的: "1" } }, () => "n").ok).toBe(false);
});

it("选得太多：说清是太多，不说存不了", () => {
  const 多 = "~" + Array.from({ length: 60 }, (_, i) => `cmabcdefghijklmnopqrstuv${i}`).join(",");
  expect(改胶囊("customers", [], { 做: "存", 名: "多", 筛: { channelId: 多 } }, () => "n")).toEqual({ ok: false, error: "选得太多，少选几项" });
});

it("更多条件：选的先后、一项里几个值的先后不算两组", () => {
  expect(同一组({ xf: "hasemail:1;assignway:a,b" }, { xf: "assignway:b,a;hasemail:1" })).toBe(true);
  expect(同一组({ xf: "hasemail:1" }, { xf: "hasemail:0" })).toBe(false);
});

it("久未跟进：没在排序时顺带最久没跟进的在前，已在排的不动", () => {
  expect(久未跟进顺带("30", "")).toEqual({ sort: "follow-asc" });
  expect(久未跟进顺带("30", "level-asc")).toEqual({});
  expect(久未跟进顺带("", "")).toEqual({});
});

it("取现在的条件：搜索词、手机号、停在默认的范围都不带；比对不看先后", () => {
  expect(取筛组("customers", { keyword: "某", phone: "1", sort: "x", scope: "mine", level: "~B,A", dept: "" }, { scope: "mine" })).toEqual({ level: "~B,A" });
  expect(同一组({ level: "~B,A", dept: "d" }, { dept: "d", level: "~A,B" })).toBe(true);
  expect(同一组({ level: "A" }, { level: "A", dept: "d" })).toBe(false);
});
