"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, Drawer, Grid, Select, Table, Tag } from "antd";
import { SchemeBar, WhyOff } from "@/components/SchemeC";
import type { ColumnsType } from "antd/es/table";
import { useDirtyMark } from "@/lib/settings-dirty";
import { UserCell } from "@/components/ui";
import { 角色名, 角色组合问题 } from "@/lib/sync/dept-policy";
import { 部门路径 } from "@/lib/enterprise/settings-page";
import { 拆角色, 合角色 } from "@/lib/enterprise/org-core";
import { 动作出错话 } from "@/lib/stale-deploy";
import BizRoleSelect, { 总管级, 业务角色选项 } from "../BizRoleSelect";
import { 设成员, 设只看某人, type 成员改动 } from "../org-actions";
import { 预览批量改接收, 批量改接收 } from "../receive-actions";
import type { 组织架构 } from "../OrgTab";
import type { Row } from "../MembersTab";
import DeptTree from "./DeptSeg";
import { useOrgShared, type OrgCtx } from "./org-shared";
import { 没改话 } from "@/lib/disabled-why";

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

/** 成员与部门：左部门树（带人数，点部门筛右表）+ 一张成员表 + 右侧抽屉（部门、角色、上级一处改全）+ 勾选后的批量条。写入全走现有 设成员 / 设只看某人 */
export default function MemberTree({
  users, 组织, 能停, 飞书开, 能批量, 清点中, 恢复中, 旗们, 编辑账号, 停用, 恢复, 批量停用,
}: {
  users: Row[];
  组织: 组织架构;
  能停: (r: Row) => boolean;
  飞书开: boolean;
  能批量: boolean;
  清点中: string | null;
  恢复中: string | null;
  旗们: (r: Row) => ReactNode;
  编辑账号?: (r: Row) => void;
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
  const [开着, set开着] = useState<string | null>(null);
  /** 抽屉里「放弃」流程的入口：右上角 X / Esc 也走它（有未存改动先问） */
  const 放弃Ref = useRef<(() => void) | null>(null);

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
  const 人数 = new Map(组织.部门.map((d) => { const 集 = 子孙(d.id); return [d.id, 组织.成员.filter((m) => m.deptId && 集.has(m.deptId)).length] as const; }));
  const 未分数 = 组织.成员.filter((m) => !m.deptId || !有部门.has(m.deptId)).length;
  const 在选 = (u: Row) => {
    if (!选中) return true;
    const m = 组织人.get(u.id);
    if (!m) return false;
    if (选中 === "__无") return !m.deptId || !有部门.has(m.deptId);
    return !!m.deptId && 子孙(选中).has(m.deptId);
  };
  const 行们 = users.filter(在选);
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
      后果: [{ 标: "范围", 话: `${们.length} 人：${们.map((m) => m.name).join("、")}` }, { 标: "说明", 话: "逐人保存，服务端不让改的人会列出原因，其余照改" }],
      是: "确定改",
      做: async () => {
        const 败: string[] = [];
        const 自己: string[] = [];
        const 提示们: string[] = [];
        let 成 = 0;
        for (const m of 们) {
          const 改 = 算(m);
          if (typeof 改 === "string") { 败.push(`${m.name}：${改}`); continue; }
          if (!改得({ id: m.id } as Row)) { 败.push(`${m.name}：没有权限改他`); continue; }
          try {
            const r = await 设成员(m.id, 改);
            if (r.ok) { 成 += 1; if (r.提示) 提示们.push(r.提示); }
            else if (r.要确认) 自己.push(m.name);
            else 败.push(`${m.name}：${r.error}`);
          } catch (出错) { 败.push(`${m.name}：${动作出错话(出错, "没改成，请稍后再试")}`); }
        }
        const 话们 = [
          败.length ? `没改成：${败.join("；")}` : "",
          自己.length ? `${自己.join("、")}：改自己的请在抽屉里改` : "",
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
          { 标: "之后", 话: `${开 ? `${时段}新线索可以分给他们${除外.length ? `（下面${除外.join("，")}）` : ""}；之前留在待分配里的不会自动补分` : `${时段}新线索不再分给他们${项 === "接收" ? "，他们自己也不能去公海领、不能新建自己名下的客户" : ""}`}${r.停表 && r.日历 ? "；单独点亮、点灭的日子和请假照旧" : ""}` },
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

  const 列: ColumnsType<Row> = [
    { title: "姓名", dataIndex: "name", width: "22%", render: (v: string, r) => <button type="button" className="member-name-btn" aria-label={`打开 ${v} 的详情`} onClick={() => set开着(r.id)}><UserCell name={v} size={26} /></button> },
    { title: "部门", key: "dept", width: "26%", ellipsis: true, render: (_: unknown, r) => { const d = 组织人.get(r.id)?.deptId; const 路 = d && 有部门.has(d) ? 部门路径(组织.部门, d) : ""; return <span className="member-cell-ell" title={路 || undefined}>{路 || "—"}</span>; } },
    { title: <span data-set-id="member.col.role">角色</span>, key: "role", width: "20%", ellipsis: true, render: (_: unknown, r) => { const t = (r.业务角色 ?? []).map((x) => 角色名[x]).join("、"); return <span className="member-cell-ell" title={t || undefined}>{t || "—"}</span>; } },
    { title: "直属上级", key: "boss", width: "16%", responsive: ["xl"], ellipsis: true, render: (_: unknown, r) => { const n = 姓名.get(组织人.get(r.id)?.managerId ?? ""); return <span className="member-cell-ell" title={n}>{n ?? "—"}</span>; } },
    ...(飞书开 ? [{ title: <span data-set-id="member.col.bind">飞书</span>, key: "fs", width: 56, responsive: ["xl"] as ["xl"], render: (_: unknown, r: Row) => (r.飞书已绑 ? <span className="member-fs-col">已绑</span> : <span className="member-fs-col member-fs-off" title="未绑：他收不到飞书通知">未绑</span>) }] : []),
    { title: <span data-set-id="member.col.status">状态</span>, dataIndex: "active", width: 64, render: (v: boolean) => <Tag color={v ? "success" : "default"} className="member-tag-flush">{v ? "在职" : "已停用"}</Tag> },
  ];

  const 开的行 = users.find((u) => u.id === 开着) ?? null;
  const 开的组织 = 开着 ? 组织人.get(开着) : undefined;

  return (
    <div className="member-split" data-testid="member-split">
      {后果框}
      {提示条}
      <div className="member-tree-side">
        {手机 && (
          <div className="member-tree-sel">
            <Select data-set-id="member.tree_sel" aria-label="按部门筛选" value={选中} onChange={选}
              options={[{ value: "", label: `全部（${users.length}）` }, ...组织.部门.length ? 树.map(({ d, 层 }) => ({ value: d.id, label: `${"　".repeat(层 - 1)}${d.name}（${人数.get(d.id) ?? 0}）` })) : [], { value: "__无", label: `未分部门（${未分数}）` }]} />
            <Button data-set-id="member.tree_manage" size="small" onClick={() => set管理开((x) => !x)}>{管理开 ? "收起部门管理" : "部门管理"}</Button>
          </div>
        )}
        {(!手机 || 管理开) && <DeptTree ctx={ctx} 选中={选中} 选={选} 人数={人数} 全部数={users.length} 未分数={未分数} />}
      </div>
      <div className="member-main">
        <Table<Row> data-set-id="member.table" rowKey="id" className="member-table member-table-one" size="middle" tableLayout="fixed" pagination={false}
          dataSource={行们} columns={列}
          locale={{ emptyText: "这个部门下没有人" }}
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
      <Drawer open={!!开的行} onClose={() => (放弃Ref.current ? 放弃Ref.current() : set开着(null))} title={开的行 ? `成员 · ${开的行.name}` : ""} destroyOnHidden mask={{ closable: false }}
        rootClassName="member-drawer" styles={{ wrapper: { width: 手机 ? "100vw" : 420 } }}>
        {开的行 && (
          <MemberDrawer key={开的行.id} 行={开的行} 组织人={开的组织} ctx={ctx} 组织={组织} 能动={改得(开的行)} 关={() => set开着(null)} 登记放弃={(f) => { 放弃Ref.current = f; }}
            旗们={旗们} 编辑账号={编辑账号} 能停={能停(开的行)} 停用={停用} 恢复={恢复} 清点中={清点中} 恢复中={恢复中} />
        )}
      </Drawer>
    </div>
  );
}

function MemberDrawer({ 行, 组织人, ctx, 组织, 能动, 关, 登记放弃, 旗们, 编辑账号, 能停, 停用, 恢复, 清点中, 恢复中 }: {
  行: Row; 组织人?: 组织成员; ctx: OrgCtx; 组织: 组织架构; 能动: boolean; 关: () => void; 登记放弃: (f: (() => void) | null) => void;
  旗们: (r: Row) => ReactNode; 编辑账号?: (r: Row) => void; 能停: boolean; 停用: (r: Row) => void; 恢复: (r: Row) => void; 清点中: string | null; 恢复中: string | null;
}) {
  const { 能改, 是老板, 问后果, 就地, 刷新, 部门选项, 名 } = ctx;
  const 原 = {
    deptId: 组织人?.deptId ?? null,
    roles: 组织人 ? 拆角色(组织人.bizRole) : [],
    line: 组织人?.line ?? null,
    managerId: 组织人?.managerId ?? null,
    dottedManagerId: 组织人?.dottedManagerId ?? null,
    onlySee: (组织.只看某人 ?? {})[行.id] ?? null,
  };
  const [草, set草] = useState(原);
  const [错, set错] = useState<string | null>(null);
  const [存着, set存着] = useState(false);
  const 变了 = {
    deptId: 草.deptId !== 原.deptId,
    roles: 草.roles.join(",") !== 原.roles.join(","),
    line: 草.line !== 原.line,
    managerId: 草.managerId !== 原.managerId,
    dottedManagerId: 草.dottedManagerId !== 原.dottedManagerId,
    onlySee: 草.onlySee !== 原.onlySee,
  };
  const 几项 = Object.values(变了).filter(Boolean).length;
  // 登记未保存：设置页离开提示（单 2）认这个键
  useDirtyMark("seg-member-drawer", 几项);
  const 别人 = 组织.成员.filter((x) => x.id !== 行.id).map((x) => ({ value: x.id, label: x.name }));
  // 只看某人的目标已停用（T-0676）：设置照留，选项里补一项「（已停用）」，不显示成编号；新选只给在职的（服务端 设只看某人 同样拦）
  const 只看选项 = [...别人, ...(组织.只看某人停用 ?? []).filter((u) => u.id === 草.onlySee).map((u) => ({ value: u.id, label: `${u.name}（已停用）` }))];
  const 禁 = !能动 || 存着;
  // 本人已停用、原来设着只看某人（T-0720）：只能取消这一条（服务端 设只看某人 同样只放取消），下拉里只有原来那个人、不能换别人
  const 只能取消只看 = !行.active && !组织人 && 能改 && !!原.onlySee;
  const 原只看选项 = [...别人, ...(组织.只看某人停用 ?? []).map((u) => ({ value: u.id, label: `${u.name}（已停用）` }))].filter((x) => x.value === 原.onlySee);
  const 能存 = 能动 || 只能取消只看;
  const 只看格 = (
    <label>只看某人（只看他建的、负责的；设了的人不能当别人的直属上级）
      <Select data-set-id="org.member.only_see" aria-label={`${行.name} 只看某人`} disabled={只能取消只看 ? 存着 : 禁} allowClear showSearch optionFilterProp="label" placeholder="没设" value={草.onlySee} onChange={(v) => set草({ ...草, onlySee: v ?? null })} options={只能取消只看 ? 原只看选项 : 只看选项} />
    </label>
  );

  const 收尾 = async (): Promise<string | null> => {
    if (变了.onlySee) {
      const r2 = await 设只看某人(行.id, 草.onlySee);
      if (!r2.ok) return 几项 > 1 ? `其余已保存；「只看某人」没存上：${r2.error}` : `「只看某人」没${草.onlySee ? "存上" : "取消成"}：${r2.error}`;
    }
    return null;
  };
  const 存 = async () => {
    if (存着 || !几项) return;
    set存着(true);
    set错(null);
    try {
      const 改: 成员改动 = {};
      if (变了.deptId) 改.deptId = 草.deptId;
      if (变了.roles) 改.bizRole = 合角色(草.roles as ReturnType<typeof 拆角色>);
      if (变了.line) 改.line = 草.line;
      if (变了.managerId) 改.managerId = 草.managerId;
      if (变了.dottedManagerId) 改.dottedManagerId = 草.dottedManagerId;
      const r = Object.keys(改).length ? await 设成员(行.id, 改) : ({ ok: true } as { ok: true; 提示?: string });
      if (!r.ok && r.要确认) {
        void 问后果({
          题: "你将不再是系统管理员",
          后果: [{ 标: "收回", 级: "危", 话: r.要确认 }],
          是: "确定改",
          做: async () => {
            const again = await 设成员(行.id, 改, true);
            if (!again.ok) return again;
            const 话 = await 收尾();
            刷新(`成员-${行.id}`);
            const 全 = [again.提示, 话].filter(Boolean).join("；");
            if (全) 就地.warning(全); else 就地.success(`已保存「${行.name}」`);
            关();
            return again;
          },
        });
        return;
      }
      if (!r.ok) { set错(r.error); return; }
      const 话 = await 收尾();
      刷新(`成员-${行.id}`);
      if (r.提示) 就地.warning(r.提示);
      if (话) { set错(话); return; }
      if (!r.提示) 就地.success(`已保存「${行.name}」`);
      关();
    } catch (出错) {
      set错(动作出错话(出错, "没改成，请稍后再试"));
    } finally {
      set存着(false);
    }
  };
  const 放弃 = () => {
    if (!几项) return 关();
    void 问后果({ 题: "放弃没保存的改动", 后果: [{ 标: "未保存", 级: "警", 话: `「${行.name}」有 ${几项} 项改动还没保存` }], 是: "放弃改动", 危: true, 做: async () => { 关(); return { ok: true }; } });
  };

  useEffect(() => { 登记放弃(放弃); return () => 登记放弃(null); });

  return (
    <div className="member-drawer-body" data-testid="member-drawer">
      {!能动 && <p className="muted">{组织人 ? "你不能改他的部门、角色和上级（总管理、管理员只有账号管理员能动）。" : 只能取消只看 ? "已停用的成员不在组织架构里，先恢复再改；「只看某人」可以直接取消。" : "已停用的成员不在组织架构里，先恢复再改。"}</p>}
      {错 && <SchemeBar kind="err" label="没存上" role="alert" testid="member-drawer-err">{错}</SchemeBar>}
      {组织人 && (
        <div className="member-drawer-form">
          <label>部门
            <Select data-set-id="org.member.dept" aria-label={`${行.name} 的部门`} disabled={禁} value={草.deptId ?? "__无"} onChange={(v) => set草({ ...草, deptId: v === "__无" ? null : v })}
              labelRender={({ value: v }) => 名.get(String(v)) ?? "未分部门"} options={[{ value: "__无", label: "未分部门" }, ...部门选项]} />
          </label>
          <label>业务角色
            <BizRoleSelect data-set-id="org.member.role" aria-label={`${行.name} 的角色`} disabled={禁} value={草.roles} 能给总管级={是老板}
              onChange={(v: string[]) => { if (v.length && !角色组合问题(v as typeof 草.roles)) set草({ ...草, roles: v as typeof 草.roles }); }} />
          </label>
          <label>业务线
            <Select data-set-id="org.member.line" aria-label={`${行.name} 的业务线`} disabled={禁} value={草.line ?? "__都"} onChange={(v) => set草({ ...草, line: v === "__都" ? null : v })}
              options={[{ value: "__都", label: "两边都做" }, { value: "内贸", label: "内贸" }, { value: "外贸", label: "外贸" }]} />
          </label>
          <label>直属上级
            <Select data-set-id="org.member.boss" aria-label={`${行.name} 的直属上级`} disabled={禁} allowClear showSearch optionFilterProp="label" placeholder="没有" value={草.managerId} onChange={(v) => set草({ ...草, managerId: v ?? null })} options={别人} />
          </label>
          <label>虚线上级（只能看他的客户）
            <Select data-set-id="org.member.dotted" aria-label={`${行.name} 的虚线上级`} disabled={禁} allowClear showSearch optionFilterProp="label" placeholder="没有" value={草.dottedManagerId} onChange={(v) => set草({ ...草, dottedManagerId: v ?? null })} options={别人} />
          </label>
          {只看格}
        </div>
      )}
      {只能取消只看 && <div className="member-drawer-form">{只看格}</div>}
      <div className="member-drawer-flags">{旗们(行)}</div>
      <div className="member-drawer-foot">
        <WhyOff why={能存 && !几项 && 没改话}><Button data-set-id="member.drawer.save" type="primary" disabled={!能存 || !几项} loading={存着} onClick={() => void 存()}>保存{几项 ? `（${几项} 项）` : ""}</Button></WhyOff>
        <Button data-set-id="member.drawer.cancel" onClick={放弃}>关闭</Button>
        {编辑账号 && <Button data-set-id="members.act.memberstab2" onClick={() => 编辑账号(行)}>账号设置</Button>}
        {能停 && 行.active && <Button data-set-id="members.act.memberstab3" danger loading={清点中 === 行.id} onClick={() => 停用(行)}>{编辑账号 ? "停用" : "办离职"}</Button>}
        {!行.active && 编辑账号 && <Button data-set-id="members.act.memberstab4" loading={恢复中 === 行.id} disabled={恢复中 !== null} onClick={() => 恢复(行)}>恢复</Button>}
      </div>
    </div>
  );
}
