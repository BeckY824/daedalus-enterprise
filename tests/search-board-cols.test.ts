import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { 搜索时显示的列 } from "@/lib/project-core/board-search";
import { 造组字筛 } from "@/lib/composition-search";

const 列 = (名: string, 数: number, 卡数 = 0) => ({ 名, 数, 行: Array.from({ length: 卡数 }) });
const 九列 = [列("甲", 0), 列("乙", 0), 列("丙", 0), 列("丁", 0), 列("戊", 3, 3), 列("己", 0)];

describe("搜索时看板只画有结果的列", () => {
  it("搜索词只命中一列：只画那一列", () => {
    expect(搜索时显示的列(九列, "某词").map((c) => c.名)).toEqual(["戊"]);
  });
  it("没搜词：列数不变（拖动要用空列）；空白词也算没搜", () => {
    expect(搜索时显示的列(九列, "")).toHaveLength(6);
    expect(搜索时显示的列(九列, "   ")).toHaveLength(6);
  });
  it("按列总数判，不按已取出的卡数", () => {
    const r = 搜索时显示的列([列("甲", 25, 0), 列("乙", 0, 2)], "词");
    expect(r.map((c) => c.名)).toEqual(["甲"]);
  });
  it("多列命中时顺序不变", () => {
    expect(搜索时显示的列([列("甲", 1), 列("乙", 0), 列("丙", 2)], "词").map((c) => c.名)).toEqual(["甲", "丙"]);
  });
  it("0 个结果：没有任何列（页面走空状态）", () => {
    expect(搜索时显示的列([列("甲", 0), 列("乙", 0)], "词")).toEqual([]);
  });
  it("ProjectsView 接上了：空状态文案、重算列、只留搜索词按钮、只看：标签进筛选行", () => {
    const s = readFileSync("src/app/(app)/projects/ProjectsView.tsx", "utf8");
    const parts = readFileSync("src/app/(app)/projects/BoardParts.tsx", "utf8");
    expect(parts).toContain("没有搜到「${词}」");
    expect(parts).toContain("没有对得上的项目");
    expect(parts).toContain("去掉其他筛选再搜");
    expect(parts).toContain("当前还带着别的筛选");
    expect(parts).toContain("搜到 {n} 个项目");
    expect(s).toContain("<看板搜索无结果");
    expect(s).toMatch(/useKanbanMoreCols\(看板框, 看法 === "看板" \? 显示列 : null/);
    // 拖动换阶段去掉了（T-1007），原来核的拖动那份列清单随之没了；改核画列用的就是 显示列
    expect(s).toContain("{显示列.map(");
    expect(s).toMatch(/\{筛选外露\}\s*\{卡标\}/);
    expect(s).not.toMatch(/titleAside=\{卡标/);
    expect(s).toContain('<span className="proj-card-filter-t">只看：{项目页卡口径(卡).名}</span>');
    expect(s).toMatch(/\[每列取数, 看法, 客户页, 看板框在\]/);
  });
});

function 装() {
  let 现 = 0;
  const 队: { id: number; fn: () => void; 到: number }[] = [];
  let id = 0;
  const 筛们: string[] = [];
  const c = 造组字筛((v) => 筛们.push(v), 300, {
    排: (fn, ms) => { const h = ++id; 队.push({ id: h, fn, 到: 现 + ms }); return h; },
    撤: (h) => { const i = 队.findIndex((x) => x.id === h); if (i >= 0) 队.splice(i, 1); },
  });
  const 走 = (ms: number) => { 现 += ms; for (const x of 队.filter((y) => y.到 <= 现)) { 队.splice(队.indexOf(x), 1); x.fn(); } };
  return { c, 筛们, 走 };
}

describe("搜索框输入法组字", () => {
  it("组字期间 0 次筛选，选好后停顿一次", () => {
    const { c, 筛们, 走 } = 装();
    c.开始();
    c.变("n", true); 走(1000);
    c.变("ni", true); 走(1000);
    expect(筛们).toEqual([]);
    c.选好("你"); 走(299);
    expect(筛们).toEqual([]);
    走(1);
    expect(筛们).toEqual(["你"]);
  });
  it("Chrome 顺序：compositionend 在 change 之前，合并成 1 次", () => {
    const { c, 筛们, 走 } = 装();
    c.开始(); c.变("ni", true);
    c.选好("你"); c.变("你", false); 走(1000);
    expect(筛们).toEqual(["你"]);
  });
  it("Safari 顺序：change（仍在组字）在 compositionend 之前，1 次", () => {
    const { c, 筛们, 走 } = 装();
    c.开始(); c.变("你", true); 走(1000);
    expect(筛们).toEqual([]);
    c.选好("你"); 走(1000);
    expect(筛们).toEqual(["你"]);
  });
  it("组字中回车不筛；非组字回车立刻筛", () => {
    const { c, 筛们 } = 装();
    c.开始(); c.回车("ni", true); expect(筛们).toEqual([]);
    c.选好("你"); c.回车("你"); expect(筛们).toEqual(["你"]);
    c.回车("x", true); expect(筛们).toEqual(["你"]);
    c.回车("y", false, 229); expect(筛们).toEqual(["你"]);
  });
  it("清空照旧立刻筛；平常打字照原停顿", () => {
    const { c, 筛们, 走 } = 装();
    c.变("abc"); 走(299); expect(筛们).toEqual([]); 走(1); expect(筛们).toEqual(["abc"]);
    c.变(""); expect(筛们).toEqual(["abc", ""]);
  });
  it("组字中框被外部改回、浏览器没发 compositionend：input 收到 isComposing=false 就归零，之后打字、回车都筛", () => {
    const { c, 筛们, 走 } = 装();
    c.开始(); c.变("ni", true);
    c.变("a", false); 走(300);
    expect(筛们).toEqual(["a"]);
    c.开始(); c.回车("b", false); // 开始后没收到 end，但回车自带 isComposing=false
    expect(筛们).toEqual(["a", "b"]);
  });
  it("失焦把组字归零", () => {
    const { c, 筛们, 走 } = 装();
    c.开始(); c.失焦(); c.变("x"); 走(300);
    expect(筛们).toEqual(["x"]);
  });
  it("值和上次发出的一样不再发；空框里拼音删光不发；外部改值后重新算", () => {
    const { c, 筛们, 走 } = 装();
    c.开始(); c.变("n", true); c.变("", true); expect(筛们).toEqual([]);
    c.变("ab"); 走(300); c.变("ab"); 走(300);
    expect(筛们).toEqual(["ab"]);
    c.外部改(""); c.变("ab"); 走(300);
    expect(筛们).toEqual(["ab", "ab"]);
    expect(c.忙()).toBe(false);
  });
  it("接线：ListSearch 与 CommandBar 都挂了组字事件", () => {
    const l = readFileSync("src/components/ListSearch.tsx", "utf8");
    expect(l).toContain("onCompositionStart");
    expect(l).toContain("onCompositionEnd");
    const b = readFileSync("src/components/CommandBar.tsx", "utf8");
    expect(b).toContain("onCompositionStart");
    expect(b).toContain("onBlur={() => set组字(false)}");
    expect(b).toContain("keyCode === 229");
    expect(l).toContain("keyCode");
    expect(l).toContain("onBlur");
    expect(b).toMatch(/要搜 = [^\n]*!组字/);
  });
});
