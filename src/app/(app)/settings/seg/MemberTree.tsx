"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button, Grid, Input, Select, Table } from "antd";
import SideDrawer from "@/components/kit/SideDrawer";
import { RightOutlined, SearchOutlined } from "@/components/icons";
import type { ColumnsType } from "antd/es/table";
import { UserCell } from "@/components/ui";
import { 角色名, 角色组合问题 } from "@/lib/role-policy";
import { 部门路径 } from "@/lib/enterprise/settings-page";
import { 拆角色, 合角色 } from "@/lib/project-core/org-core";
import { 动作出错话 } from "@/lib/stale-deploy";
import { 总管级, 业务角色选项 } from "../BizRoleSelect";
import { 设成员 } from "../org-actions";
import type { 成员改动 } from "../member-change";
import { 预览批量改接收, 批量改接收 } from "../receive-actions";
import type { 组织架构 } from "../OrgTab";
import type { Row } from "../MembersTab";
import DeptTree from "./DeptSeg";
import { useOrgShared } from "./org-shared";
import MemberDrawer, { type 建后 } from "./MemberDrawer";
import type { 账号环境 } from "./MemberAccount";
import { useListKeep } from "@/lib/list-keep";
import RoleChips from "./RoleChips";

type 组织成员 = 组织架构["成员"][number];

/** 批量条「接收设置…」的四项（T-0427）：值 = 项|开关 */
const 接收项们 = [
  { value: "接收|开", label: "打开「接收新线索」" }, { value: "接收|关", label: "关闭「接收新线索」" },
  { value: "周末假日接收|开", label: "打开「周末、节假日也接收」" }, { value: "周末假日接收|关", label: "关闭「周末、节假日也接收」" },
];
/** 跳过的人按原因并成一句：甲、乙（已停用）；丙（…） */
const 跳过话 = (们: { name: string; 因: string }[]) => [...new Set(们.map((x) => x.因))].map((因) => `${们.filter((x) => x.因 === 因).map((x) => x.name).join("、")}（${因}）`).join("；");
/** 名单长时限高、框里自己滚，确定键不被挤出屏幕 */
const 名单框 = (话: string) => <div className="csq-names">{话}</div>;

/** 成员与部门：汇总和工具条 + 左部门树（带人数，点部门筛右表）+ 一张成员表（默认只列在用的） + 右侧抽屉（部门、角色、上级一处改全）+ 勾选后的批量条。写入全走现有 设成员 / 设只看某人 */
export default function MemberTree({
  users, 全员, 筛键, 工具钮, 组织, 能停, 飞书开, 能批量, 清点中, 恢复中, 旗们, 账号环境: 环境, 新建, 关新建, 停用, 恢复, 批量停用,
}: {
  users: Row[];
  /** 汇总行数人用：不受飞书筛影响的全部成员 */
  全员: Row[];
  /** 飞书筛当前值：换了就清勾 */
  筛键?: string;
  /** 工具条上由外面给的：飞书筛、岗位接任、新增成员 */
  工具钮?: ReactNode;
  组织: 组织架构;
  能停: (r: Row) => boolean;
  飞书开: boolean;
  能批量: boolean;
  清点中: string | null;
  恢复中: string | null;
  旗们: (r: Row, 带字?: boolean) => ReactNode;
  账号环境: 账号环境;
  /** 「新增成员」点开了没有 */
  新建: boolean;
  关新建: () => void;
  停用: (r: Row) => void;
  恢复: (r: Row) => void;
  批量停用: (ids: string[], 清: () => void) => void;
}) {
  const ctx = useOrgShared(组织);
  const { 能改, 是老板, 后果框, 提示条, 问后果, 就地, 刷新, 树, 部门选项 } = ctx;
  const 屏 = Grid.useBreakpoint();
  const 手机 = 屏.md === false;
  const [选中, set选中] = useState("");
  const [管理开, set管理开] = useState(false);
  const [勾, set勾] = useState<string[]>([]);
  const [搜, set搜] = useListKeep("list-keep:members:q", "");
  const [角色筛, set角色筛] = useListKeep("list-keep:members:role", "");
  const [状态筛, set状态筛] = useListKeep<"在用" | "停用" | "全部">("list-keep:members:status", "在用");
  /** 换筛选时勾选清掉：不留看不见的勾 */
  const 换筛 = <T,>(set: (v: T) => void) => (v: T) => { set(v); set勾([]); };
  const [上次筛键, set上次筛键] = useState(筛键);
  if (上次筛键 !== 筛键) { set上次筛键(筛键); set勾([]); }
  const [开着, set开着] = useState<string | null>(null);
  /** 抽屉里「放弃」流程的入口：右上角 X / Esc 也走它（有未存改动先问） */
  const 放弃Ref = useRef<(() => void) | null>(null);

  const [带来, set带来] = useState<建后 | null>(null);
  const 组织人 = new Map(组织.成员.map((m) => [m.id, m]));
  const 姓名 = new Map(组织.成员.map((m) => [m.id, m.name]));
  const 有部门 = new Set(组织.部门.map((d) => d.id));
  /** 部门 → 它和所有下级的编号 */
  const 子孙 = (id: string): Set<string> => {
    const 集 = new Set([id]);
    for (let 变 = true; 变; ) {
      变 = false;
      for (const d of 组织.部门) if (d.parentId && 集.has(d.parentId) && !集.has(d.id)) { 集.add(d.id); 变 = true; }
    }
    return 集;
  };
  // 树上人数跟着状态筛走（默认只数在用的）
  const 按状态 = users.filter((u) => 状态筛 === "全部" || u.active === (状态筛 === "在用"));
  const 状态人 = 按状态.map((u) => 组织人.get(u.id)).filter((m): m is 组织成员 => !!m);
  const 人数 = new Map(组织.部门.map((d) => { const 集 = 子孙(d.id); return [d.id, 状态人.filter((m) => m.deptId && 集.has(m.deptId)).length] as const; }));
  const 未分数 = 状态人.filter((m) => !m.deptId || !有部门.has(m.deptId)).length;
  const 在选 = (u: Row) => {
    if (!选中) return true;
    const m = 组织人.get(u.id);
    if (!m) return false;
    if (选中 === "__无") return !m.deptId || !有部门.has(m.deptId);
    return !!m.deptId && 子孙(选中).has(m.deptId);
  };
  const 词 = 搜.trim().toLowerCase();
  const 行们 = 按状态.filter((u) => 在选(u) && (!角色筛 || !!u.业务角色?.some((x) => x === 角色筛)) && (!词 || u.name.toLowerCase().includes(词) || u.email.toLowerCase().includes(词)));
  const 在用数 = 全员.filter((u) => u.active).length;
  const 选 = (键: string) => { set选中(键); set勾([]); set管理开(false); };
  const 改得 = (u: Row) => { const m = 组织人.get(u.id); return !!m && 能改 && (是老板 || !拆角色(m.bizRole).some(总管级)); };
  const 可勾 = (u: Row) => 改得(u) || (能批量 && 能停(u));
  const 可见勾 = 勾.filter((id) => 行们.some((u) => u.id === id));

  /** 批量：逐个调 设成员，服务端拒绝的原话收齐一起说，成功的不回滚 */
  const 批量改 = (题: string, 算: (m: 组织成员) => 成员改动 | string) => {
    const 们 = 可见勾.map((id) => 组织人.get(id)).filter((m): m is 组织成员 => !!m);
    if (!们.length) return;
    void 问后果({
      题,
      后果: [{ 标: "范围", 话: `${们.length} 人：${们.map((m) => m.name).join("、")}` }, { 标: "说明", 话: "逐人保存，不让改的人会列出原因，其余照改" }],
      是: "确定改",
      做: async () => {
        const 败: string[] = [];
        const 自己: string[] = [];
        const 名下们: string[] = [];
        const 提示们: string[] = [];
        let 成 = 0;
        for (const m of 们) {
          const 改 = 算(m);
          if (typeof 改 === "string") { 败.push(`${m.name}：${改}`); continue; }
          if (!改得({ id: m.id } as Row)) { 败.push(`${m.name}：没有权限改他`); continue; }
          try {
            const r = await 设成员(m.id, 改);
            if (r.ok) { 成 += 1; if (r.提示) 提示们.push(r.提示); }
            else if (r.名下 && r.名下.话 === r.要确认) 名下们.push(r.名下.话);
            else if (r.要确认) 自己.push(m.name);
            else 败.push(`${m.name}：${r.error}`);
          } catch (出错) { 败.push(`${m.name}：${动作出错话(出错, "没改成，请稍后再试")}`); }
        }
        const 话们 = [
          败.length ? `没改成：${败.join("；")}` : "",
          自己.length ? `${自己.join("、")}：改自己的请在抽屉里改` : "",
          名下们.length ? `${名下们.join("")}仍要改请打开他的详情` : "",
          ...提示们,
        ].filter(Boolean);
        if (话们.length) 就地.warning(`改了 ${成} 人；${话们.join("；")}`); else 就地.success(`已改 ${成} 人`);
        set勾([]);
        刷新("成员-批量");
        return { ok: true };
      },
    });
  };
  /** 批量开关别人的接收设置（T-0427）：先问服务端改几个、跳过谁、关完还有没有人接，再弹后果框；确定后一个事务写完 */
  const [查接收, set查接收] = useState(false);
  const 批量接收 = async (值: string) => {
    if (查接收) return; // 查的时候不把下拉置灰：置灰会让它收不起来，压在后果框上
    const [项, 态] = 值.split("|") as ["接收" | "周末假日接收", "开" | "关"];
    const 开 = 态 === "开", ids = 可见勾, 叫 = 接收项们.find((x) => x.value === 值)!.label;
    set查接收(true);
    try {
      const r = await 预览批量改接收(ids, 项, 开);
      if (!r.ok) return void 就地.error(r.error);
      if (!r.要改.length) return void 就地.warning(`没有要改的：${跳过话(r.跳过)}`);
      const 时段 = 项 === "接收" ? "" : "周末、节假日";
      const 除外 = [r.仍停.length ? "「还停着」的除外" : "", r.休息日仍不分.length ? "「休息日仍不分」的只在工作日分" : ""].filter(Boolean);
      void 问后果({
        题: `给 ${r.要改.length} 人${叫}`,
        危: !开,
        后果: [
          ...(r.没人接.length ? [{ 标: "注意", 级: "危" as const, 话: `关掉后${r.没人接.join("和")}没有销售能接新线索，新来的会留在待分配里；重复咨询挑不到人时不建单，只记台账` }] : []),
          { 标: "范围", 话: 名单框(`${r.要改.length} 人：${r.要改.join("、")}`) },
          { 标: "之后", 话: `${开 ? `${时段}新线索可以分给他们${除外.length ? `（下面${除外.join("，")}）` : ""}；之前留在待分配里的不会自动补分` : `${时段}新线索不再分给他们${项 === "接收" ? "，他们自己也不能去公海领、不能新建自己名下的客户" : ""}`}${r.停表 && r.日历 ? "；单独点亮、点灭的日子照旧" : ""}${开 && 项 === "接收" ? "；因请假自己关掉的人也会一起打开" : ""}` },
          { 标: "不动", 话: `这次操作不收回手上已有的；${r.停表 ? "计时跟着各人的接收设置走，关着时停、打开后接着算" : `计时照走，超时仍会按规则转走${r.周末计时 ? "；周末、节假日白天计不计时跟着各人的接收设置走" : ""}`}` },
          { 标: "本人", 话: "他们之后仍可以在自己的「个人资料 → 接收设置」里改" },
          ...(r.仍停.length ? [{ 标: "还停着", 级: "警" as const, 话: <>打开后这 {r.仍停.length} 人仍分不到，要等下面的原因解除：{名单框(跳过话(r.仍停))}</> }] : []),
          ...(r.休息日仍不分.length ? [{ 标: "休息日仍不分", 级: "警" as const, 话: 名单框(跳过话(r.休息日仍不分)) }] : []),
          ...(r.会变一样.length ? [{ 标: "一并改", 级: "警" as const, 话: 名单框(`${r.会变一样.join("、")} 的周末和节假日原来设得不一样，会改成都${开 ? "开" : "关"}着`) }] : []),
          ...(r.跳过.length ? [{ 标: "跳过", 话: 名单框(`${r.跳过.length} 人：${跳过话(r.跳过)}`) }] : []),
        ],
        是: 开 ? "确定打开" : "确定关闭",
        做: async () => {
          const 出 = await 批量改接收(ids, 项, 开);
          if (!出.ok) return 出;
          const 话 = `已${叫} ${出.改了} 人`;
          if (出.跳过.length) 就地.warning(`${话}；跳过 ${出.跳过.length} 人：${跳过话(出.跳过)}`); else 就地.success(话);
          set勾([]);
          刷新("成员-批量");
          return { ok: true };
        },
      });
    } catch (出错) {
      就地.error(动作出错话(出错, "没改成，请稍后再试"));
    } finally { set查接收(false); }
  };
  const 别人选项 = 组织.成员.map((m) => ({ value: m.id, label: m.name }));

  const 部门话 = (id: string) => { const d = 组织人.get(id)?.deptId; return d && 有部门.has(d) ? 部门路径(组织.部门, d) : ""; };
  // 次要列收不收看表自己有多宽，不只看窗口：1280 宽把左栏拉到最宽时，定宽列加起来就把「业务角色」挤没了（表头字伸出格子）
  const 主区 = useRef<HTMLDivElement>(null);
  const [主区宽, set主区宽] = useState(0);
  useLayoutEffect(() => {
    const el = 主区.current;
    if (!el) return;
    const ro = new ResizeObserver(() => set主区宽(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const 全列 = !!屏.xl && (主区宽 === 0 || 主区宽 >= 480);
  const 列: ColumnsType<Row> = [
    // 窄于 1200 或表本身窄时部门列收起，部门写在姓名下面
    { title: "姓名", dataIndex: "name", width: 全列 ? 132 : 112, render: (v: string, r) => (
      <>
        <button type="button" className="member-name-btn" aria-label={`打开 ${v} 的详情`} onClick={() => set开着(r.id)}><UserCell name={v} size={30} /></button>
        {!全列 && 部门话(r.id) && <span className="member-cell-ell member-name-dept" title={部门话(r.id)}>{部门话(r.id)}</span>}
      </>
    ) },
    { title: "部门", key: "dept", responsive: ["xl"], render: (_: unknown, r) => { const 路 = 部门话(r.id); return <span className={路 ? "member-cell-ell" : "member-cell-ell muted"} title={路 || undefined}>{路 || "—"}</span>; } },
    { title: <span data-set-id="member.col.role">业务角色</span>, key: "role", render: (_: unknown, r) => <RoleChips 角色={r.业务角色 ?? []} /> },
    { title: "直属上级", key: "boss", width: 84, responsive: ["xl"], render: (_: unknown, r) => { const n = 姓名.get(组织人.get(r.id)?.managerId ?? ""); return <span className={n == null ? "member-cell-ell muted" : "member-cell-ell"} title={n}>{n ?? "—"}</span>; } },
    ...(飞书开 ? [{ title: <span data-set-id="member.col.bind">飞书</span>, key: "fs", width: 52, responsive: ["xl"] as ["xl"], render: (_: unknown, r: Row) => (r.飞书已绑 ? <span className="member-fs-col">已绑</span> : <span className="member-fs-col member-fs-off" title="未绑：他收不到飞书通知">未绑</span>) }] : []),
    { title: <span data-set-id="member.col.status">状态</span>, dataIndex: "active", width: 62, render: (v: boolean) => (v ? "在用" : "已停用") },
    { title: "", key: "arr", width: 26, responsive: ["xl"], render: () => <RightOutlined className="member-arr" aria-hidden /> },
  ];

  const 带的 = 带来 && 带来.id === 开着 ? 带来 : undefined;
  // 刚建好、刷新还没回来时先用手上的那几项顶着
  const 开的行: Row | null = 新建 ? null : 全员.find((u) => u.id === 开着) ?? (带的 ? { id: 带的.id, name: 带的.name, email: 带的.email, title: 带的.title, role: 带的.role, active: true, customerCount: 0, oppCount: 0, followCount: 0 } : null);
  const 开的组织 = 开的行 ? 组织人.get(开的行.id) ?? (带的 && { id: 带的.id, name: 带的.name, deptId: null, bizRole: "", line: null, managerId: null, dottedManagerId: null } as unknown as 组织成员) : undefined;
  const 关抽屉 = () => { set开着(null); set带来(null); 关新建(); };

  return (
    <div className="member-people">
      {后果框}
      {提示条}
      <p className="member-summary" data-testid="member-summary">{在用数} 人在用，{全员.length - 在用数} 人停用</p>
      <div className="member-bar">
        <Input data-set-id="member.search" className="member-find" aria-label="搜姓名或登录名" placeholder="姓名、登录名" allowClear prefix={<SearchOutlined />} value={搜} onChange={(e) => 换筛(set搜)(e.target.value)} />
        <Select data-set-id="member.role_filter" className="member-bar-sel" aria-label="按业务角色筛" popupMatchSelectWidth={false} value={角色筛} onChange={换筛(set角色筛)}
          options={[{ value: "", label: "全部角色" }, ...Object.entries(角色名).map(([value, label]) => ({ value, label }))]} />
        <Select data-set-id="member.status_filter" className="member-bar-sel" aria-label="按账号状态筛" popupMatchSelectWidth={false} value={状态筛} onChange={换筛(set状态筛)}
          options={[{ value: "在用", label: "在用" }, { value: "停用", label: "已停用" }, { value: "全部", label: "全部状态" }]} />
        {工具钮}
      </div>
      <div className="member-split" data-testid="member-split">
      {/* 搜「部门」「成员树」的落点：桌面是整棵树，手机是下面的下拉 */}
      <div className="member-tree-side">
        {手机 && (
          <div className="member-tree-sel">
            <Select data-set-id="member.tree_sel" aria-label="按部门筛选" value={选中} onChange={选}
              options={[{ value: "", label: `全部（${按状态.length}）` }, ...组织.部门.length ? 树.map(({ d, 层 }) => ({ value: d.id, label: `${"　".repeat(层 - 1)}${d.name}（${人数.get(d.id) ?? 0}）` })) : [], { value: "__无", label: `未分部门（${未分数}）` }]} />
            <Button data-set-id="member.tree_manage" size="small" onClick={() => set管理开((x) => !x)}>{管理开 ? "收起部门管理" : "部门管理"}</Button>
          </div>
        )}
        {(!手机 || 管理开) && <DeptTree ctx={ctx} 选中={选中} 选={选} 人数={人数} 全部数={按状态.length} 未分数={未分数} />}
      </div>
      <div className="member-main" ref={主区}>
        <Table<Row> data-set-id="member.table" rowKey="id" className="member-table member-table-one" size="middle" rowClassName={(r) => (r.active ? "" : "member-off")} tableLayout="fixed" pagination={false}
          dataSource={行们} columns={全列 ? 列 : 列.filter((c) => !c.responsive)}
          locale={{ emptyText: 词 || 角色筛 || 状态筛 !== "在用" ? "没有符合的人" : "这个部门下没有人" }}
          rowSelection={(能改 || 能批量) ? { selectedRowKeys: 可见勾, onChange: (k) => set勾(k as string[]), getCheckboxProps: (r) => ({ disabled: !可勾(r) }) } : undefined}
          onRow={(r) => ({ onClick: (e) => { if (!(e.target as HTMLElement).closest(".ant-table-selection-column, button, a")) set开着(r.id); } })} />
        {可见勾.length > 0 && (
          <div className="member-batch" role="region" aria-label="批量操作" data-testid="member-batch">
            <b>已选 {可见勾.length} 人</b>
            {能改 && (
              <>
                <Select data-set-id="member.batch.dept" size="small" className="member-batch-sel" placeholder="改部门…" aria-label="批量改部门" value={null}
                  options={[{ value: "__无", label: "未分部门" }, ...部门选项]}
                  onChange={(v: string) => 批量改(`把 ${可见勾.length} 人改到「${v === "__无" ? "未分部门" : ctx.名.get(v) ?? ""}」`, () => ({ deptId: v === "__无" ? null : v }))} />
                <Select data-set-id="member.batch.role" size="small" className="member-batch-sel" placeholder="加角色…" aria-label="批量加角色" value={null}
                  options={业务角色选项([], 是老板).map((o) => ({ value: o.value, label: o.label, disabled: o.disabled }))}
                  onChange={(v: string) => 批量改(`给 ${可见勾.length} 人加角色「${角色名[v as keyof typeof 角色名] ?? v}」`, (m) => {
                    const 他 = 拆角色(m.bizRole);
                    if (他.some((x) => x === v)) return {};
                    const 新 = [...他, v] as typeof 他;
                    return 角色组合问题(新) ?? { bizRole: 合角色(新) };
                  })} />
                <Select data-set-id="member.batch.boss" size="small" className="member-batch-sel" placeholder="改上级…" aria-label="批量改直属上级" value={null} showSearch optionFilterProp="label"
                  options={[{ value: "__无", label: "（清空直属上级）" }, ...别人选项]}
                  onChange={(v: string) => 批量改(`把 ${可见勾.length} 人的直属上级改为「${v === "__无" ? "没有" : 姓名.get(v) ?? ""}」`, (m) => (v === m.id ? "不能是自己" : { managerId: v === "__无" ? null : v }))} />
                <Select data-set-id="member.batch.receive" size="small" className="member-batch-sel" placeholder="接收设置…" aria-label="批量改接收设置" value={null} loading={查接收}
                  popupMatchSelectWidth={false} options={接收项们} onChange={(v: string) => void 批量接收(v)} />
              </>
            )}
            {能批量 && <Button data-set-id="member.deactivate_bulk" size="small" danger loading={清点中 === "批量"} onClick={() => 批量停用(可见勾, () => set勾([]))}>停用（{可见勾.filter((id) => users.some((u) => u.id === id && 能停(u))).length}）</Button>}
            <Button data-set-id="member.batch.clear" size="small" onClick={() => set勾([])}>取消选择</Button>
          </div>
        )}
      </div>
      <SideDrawer open={新建 || !!开的行} onClose={() => (放弃Ref.current ? 放弃Ref.current() : 关抽屉())} title={新建 ? "新增成员" : 开的行 ? `成员 · ${开的行.name}` : ""} destroyOnHidden
        rootClassName="member-drawer" 宽={480}>
        {(新建 || 开的行) && (
          <MemberDrawer key={开的行 ? `${开的行.id}${开的行.active ? "" : ":停"}` : "__新"} 行={开的行} 组织人={开的组织} ctx={ctx} 组织={组织} 能动={开的行 ? (带的 ? 能改 : 改得(开的行)) : 能改} 关={关抽屉} 登记放弃={(f) => { 放弃Ref.current = f; }}
            旗们={旗们} 账号环境={环境} 带来={带的} 建了没存全={(x) => { set带来(x); set开着(x.id); 关新建(); }} 能停={!!开的行 && 能停(开的行)} 停用={停用} 恢复={恢复} 清点中={清点中} 恢复中={恢复中} />
        )}
      </SideDrawer>
      </div>
    </div>
  );
}
