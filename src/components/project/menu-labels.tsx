/** 菜单项两行：上面是名字，下面一行淡色小字说明（灰着的原因、会跳过哪几步…） */
export function 两行(名: string, 注?: string) {
  return (
    <div className="menu-2l">
      <div>{名}</div>
      {注 && <div className="menu-2l-note">{注}</div>}
    </div>
  );
}

/** 菜单里项目那组的小标题：「项目 · 名称（节点）」，「发起点评 ▾」「更多操作 ▾」同一句（设计语言 D2 · M1-b） */
export const 项目小标题 = (名: string, 节点?: string | null) => `项目 · ${名}${节点 ? `（${节点}）` : ""}`;
