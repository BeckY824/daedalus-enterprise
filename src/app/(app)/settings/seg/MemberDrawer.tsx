"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { LinkPending } from "@/components/NavProgress";
import { Button, Form, Grid, Row as 栅, Select, Switch } from "antd";
import { useViewAs, ViewOnlyArea } from "@/components/ViewAsContext";
import { SchemeBar, WhyOff } from "@/components/SchemeC";
import { useDirtyMark } from "@/lib/settings-dirty";
import { UserCell } from "@/components/ui";
import { 角色组合问题 } from "@/lib/role-policy";
import { 拆角色, 合角色 } from "@/lib/project-core/org-core";
import { 动作出错话 } from "@/lib/stale-deploy";
import { 没改话 } from "@/lib/disabled-why";
import { 包没装 } from "@/lib/packs-off";
import { useBusiness } from "@/lib/business-client";
import { 三阶段 } from "@/lib/project-core/member-count";
import BizRoleSelect from "../BizRoleSelect";
import { 设成员, 设只看某人 } from "../org-actions";
import type { 成员改动 } from "../member-change";
import type { 组织架构 } from "../OrgTab";
import type { Row } from "../MembersTab";
import MemberTenure from "./MemberTenure";
import { useMemberAccount, MemberFields, MemberFeishu, type 账号环境 } from "./MemberAccount";
import type { OrgCtx } from "./org-shared";

type 组织成员 = 组织架构["成员"][number];
export type 组织草稿 = { deptId: string | null; roles: ReturnType<typeof 拆角色>; line: 组织成员["line"]; bothLines: boolean; canCoach: boolean; managerId: string | null; dottedManagerId: string | null; onlySee: string | null };
/** 新建成功但组织那几项没存上：带着人、原话和没存上的草稿，停在这位的抽屉里 */
export type 建后 = { id: string; name: string; email: string; title: string; role: string; 话: string; 草: 组织草稿 };

/** 成员抽屉（T-1091）：看人、改人、新建都是它。账号字段走 MemberAccount，组织字段走 设成员 / 设只看某人 */
export default function MemberDrawer({ 行, 组织人, ctx, 组织, 能动, 关, 登记放弃, 旗们, 账号环境: 环境, 带来, 建了没存全, 能停, 停用, 恢复, 清点中, 恢复中 }: {
  /** null = 新建 */
  行: Row | null; 组织人?: 组织成员; ctx: OrgCtx; 组织: 组织架构; 能动: boolean; 关: () => void; 登记放弃: (f: (() => void) | null) => void;
  旗们: (r: Row, 带字?: boolean) => ReactNode; 账号环境: 账号环境; 带来?: 建后; 建了没存全: (x: 建后) => void; 能停: boolean; 停用: (r: Row) => void; 恢复: (r: Row) => void; 清点中: string | null; 恢复中: string | null;
}) {
  const { 能改, 是老板, 问后果, 就地, 刷新, 部门选项, 名 } = ctx;
  const 新 = !行;
  const b = useBusiness();
  const 视图中 = useViewAs();
  const 手机 = Grid.useBreakpoint().md === false;
  const 账号 = useMemberAccount(行, true, 环境);
  const 原: 组织草稿 = {
    deptId: 组织人?.deptId ?? null,
    roles: 组织人 ? 拆角色(组织人.bizRole) : [],
    line: 组织人?.line ?? null,
    bothLines: !!组织人?.bothLines,
    canCoach: !组织人?.教练关了,
    managerId: 组织人?.managerId ?? null,
    dottedManagerId: 组织人?.dottedManagerId ?? null,
    onlySee: (行 && (组织.只看某人 ?? {})[行.id]) || null,
  };
  const [手改, set草] = useState<组织草稿>(带来?.草 ?? 原);
  // 刚建好那位的角色是账号表单里选的、草稿里是空的：没在这儿动过角色就跟着刷新后的真角色走
  const [角色动过, set角色动过] = useState(false);
  const 草: 组织草稿 = 带来 && !角色动过 ? { ...手改, roles: 原.roles } : 手改;
  const [错, set错] = useState<string | null>(带来?.话 ?? null);
  const [存着, set存着] = useState(false);
  const 变了 = {
    deptId: 草.deptId !== 原.deptId,
    roles: 草.roles.join(",") !== 原.roles.join(","),
    line: 草.line !== 原.line || 草.bothLines !== 原.bothLines,
    bothLines: false, // 并在 line 那一项里算
    canCoach: 草.canCoach !== 原.canCoach,
    managerId: 草.managerId !== 原.managerId,
    dottedManagerId: 草.dottedManagerId !== 原.dottedManagerId,
    onlySee: 草.onlySee !== 原.onlySee,
  };
  const 组织几项 = Object.values(变了).filter(Boolean).length;
  const 几项 = 组织几项 + 账号.改了;
  const 称 = 行?.name ?? "新成员";
  // 登记未保存：设置页离开提示（单 2）认这个键
  useDirtyMark("seg-member-drawer", 几项);
  const 别人 = 组织.成员.filter((x) => x.id !== 行?.id).map((x) => ({ value: x.id, label: x.name }));
  // 只看某人的目标已停用（T-0676）：设置照留，选项里补一项「（已停用）」，不显示成编号；新选只给在职的（服务端 设只看某人 同样拦）
  const 只看选项 = [...别人, ...(组织.只看某人停用 ?? []).filter((u) => u.id === 草.onlySee).map((u) => ({ value: u.id, label: `${u.name}（已停用）` }))];
  const 禁 = !能动 || 存着;
  // 本人已停用、原来设着只看某人（T-0720）：只能取消这一条（服务端 设只看某人 同样只放取消），下拉里只有原来那个人、不能换别人
  const 只能取消只看 = !!行 && !行.active && !组织人 && 能改 && !!原.onlySee;
  const 原只看选项 = [...别人, ...(组织.只看某人停用 ?? []).map((u) => ({ value: u.id, label: `${u.name}（已停用）` }))].filter((x) => x.value === 原.onlySee);
  const 能存 = !视图中 && (能动 || 只能取消只看 || 环境.isAdmin);
  const 只看格 = (
    <label><span>只看某人</span>
      <Select data-set-id="org.member.only_see" aria-label={`${称} 只看某人`} disabled={只能取消只看 ? 存着 : 禁} allowClear showSearch optionFilterProp="label" placeholder="没设" value={草.onlySee} onChange={(v) => set草({ ...草, onlySee: v ?? null })} options={只能取消只看 ? 原只看选项 : 只看选项} />
      <small>只看他建的、负责的；设了的人不能当别人的直属上级</small>
    </label>
  );

  /** 只看某人单独一个动作：没成时返回服务端原话 */
  const 收尾 = async (id: string): Promise<string | null> => {
    if (!变了.onlySee) return null;
    const r2 = await 设只看某人(id, 草.onlySee);
    return r2.ok ? null : r2.error;
  };
  const 只看话 = (错话: string) => (组织几项 > 1 ? `其余已保存；「只看某人」没存上：${错话}` : `「只看某人」没${草.onlySee ? "存上" : "取消成"}：${错话}`);
  const 项名: Record<keyof 组织草稿, string> = { deptId: "部门", roles: "业务角色", line: "业务线", bothLines: "业务线", canCoach: "能用教练", managerId: "上级", dottedManagerId: "虚线上级", onlySee: "只看某人" };
  /** 账号那几项已经存好（或没改）之后：存组织字段。新建的人没存全，停在他的抽屉里 */
  const 存组织 = async (id: string, 名字: string) => {
    /** 哪几项 = 没存上的；编辑时只摆原因 */
    const 没全 = (因: string, 哪几项 = (Object.keys(变了) as (keyof 组织草稿)[]).filter((k) => 变了[k])) => {
      if (!新) return set错(账号.改了 ? `账号信息已保存；${因}` : 因);
      const v = 账号.form.getFieldsValue() as { email?: string; title?: string; role?: string };
      建了没存全({ id, name: 名字, email: v.email ?? "", title: v.title?.trim() ?? "", role: v.role ?? "SALES", 话: `人已建好，${哪几项.map((k) => 项名[k]).join("、")}没存上：${因}`, 草 });
    };
    set存着(true);
    try {
      const 改: 成员改动 = {};
      if (变了.deptId) 改.deptId = 草.deptId;
      if (变了.roles) 改.bizRole = 合角色(草.roles);
      if (变了.line) Object.assign(改, { line: 草.line, bothLines: 草.bothLines });
      if (变了.canCoach) 改.canCoach = 草.canCoach;
      if (变了.managerId) 改.managerId = 草.managerId;
      if (变了.dottedManagerId) 改.dottedManagerId = 草.dottedManagerId;
      const r = Object.keys(改).length ? await 设成员(id, 改) : ({ ok: true } as { ok: true; 提示?: string });
      if (!r.ok && r.要确认) {
        const { 名下 } = r;
        const 只名下 = 名下?.话 === r.要确认;
        void 问后果({
          题: 只名下 ? `改「${名字}」的业务角色` : "你将不再是系统管理员",
          后果: [
            ...(只名下 ? [] : [{ 标: "收回", 级: "危" as const, 话: r.要确认 }]),
            ...(名下 ? [{ 标: "名下", 级: "警" as const, 话: <>{名下.话}{名下.去处 && <> <Link href={名下.去处.链接} target="_blank">{名下.去处.字}<LinkPending /></Link></>}</> }] : []),
          ],
          危: !只名下,
          是: 只名下 ? "仍要改" : "确定改",
          做: async () => {
            const again = await 设成员(id, 改, true);
            if (!again.ok) return again;
            const 错话 = await 收尾(id);
            刷新(`成员-${id}`);
            const 全 = [again.提示, 错话 && 只看话(错话)].filter(Boolean).join("；");
            if (全) 就地.warning(全); else 就地.success(`已保存「${名字}」`);
            关();
            return again;
          },
        });
        return;
      }
      if (!r.ok) return 没全(r.error);
      const 错话 = await 收尾(id);
      刷新(`成员-${id}`);
      if (r.提示) 就地.warning(r.提示);
      if (错话) return 没全(新 ? 错话 : 只看话(错话), ["onlySee"]);
      if (!r.提示) 就地.success(新 ? "成员已创建" : `已保存「${名字}」`);
      关();
    } catch (出错) {
      没全(动作出错话(出错, "没改成，请稍后再试"));
    } finally {
      set存着(false);
    }
  };
  const 存 = async () => {
    if (存着 || 账号.存着 || !几项) return;
    set错(null);
    const 名字 = String((账号.form.getFieldValue("name") as string | undefined)?.trim() || 称);
    if (!新 && !账号.改了) return void (await 存组织(行.id, 名字));
    try {
      await 账号.保存({
        静: true,
        出错: set错,
        成了: (新id) => {
          const id = 行?.id ?? 新id;
          if (id) return void 存组织(id, 名字);
          就地.success("成员已创建");
          关();
        },
      });
    } catch (出错) {
      set错(动作出错话(出错, "没保存上，请稍后再试"));
    }
  };
  const 放弃 = () => {
    if (!几项) return 关();
    void 问后果({ 题: "放弃没保存的改动", 后果: [{ 标: "未保存", 级: "警", 话: `「${称}」有 ${几项} 项改动还没保存` }], 是: "放弃改动", 危: true, 做: async () => { 关(); return { ok: true }; } });
  };

  useEffect(() => { 登记放弃(放弃); return () => 登记放弃(null); });

  const 项目数 = 行?.项目阶段 ? 三阶段.reduce((和, p) => 和 + (行.项目阶段?.[p] ?? 0), 0) : null;
  const 人参 = 行 ? `ownerId=${encodeURIComponent(行.id)}` : "";

  return (
    <div className="member-drawer-body" data-testid="member-drawer">
      <div className="member-drawer-scroll">
      {行 && (
        <div className="member-drawer-head wmod kit-mod">
          <UserCell name={行.name} size={44} />
          <span className="member-drawer-login">登录名 {行.email}</span>
          <nav className="member-drawer-stats" aria-label="名下">
            <Link href={`/customers?${人参}`}>{b.customer} {行.customerCount}</Link>
            {项目数 !== null && <Link href={`/projects?${人参}`}>项目 {项目数}</Link>}
            {行.待认领 !== undefined && <Link href={`/projects?pc=1&${人参}`}>待认领 {行.待认领}</Link>}
            <span>跟进 {行.followCount}</span>
          </nav>
        </div>
      )}
      {行 && !能动 && <p className="muted">{组织人 ? "你不能改他的部门、角色和上级（总管理、管理员只有账号管理员能动）。" : 只能取消只看 ? "已停用的成员不在组织架构里，先恢复再改；「只看某人」可以直接取消。" : "已停用的成员不在组织架构里，先恢复再改。"}</p>}
      {错 && <SchemeBar kind="err" label="没存上" role="alert" testid="member-drawer-err">{错}</SchemeBar>}
      {环境.isAdmin && (
        <section className="member-drawer-sec wmod kit-mod" aria-label="账号">
          <h4>账号</h4>
          <Form form={账号.form} layout={手机 ? "vertical" : "horizontal"} labelCol={手机 ? undefined : { flex: "96px" }} wrapperCol={手机 ? undefined : { flex: "1 1 0" }} labelAlign="left" labelWrap colon={false} component="div">
            <栅><MemberFields editing={行} 账号={账号} 按业务角色={环境.按业务角色} span={24} /></栅>
          </Form>
          <MemberFeishu editing={行} 就地={就地} />
          <MemberTenure editing={行} isAdmin 就地={就地} />
        </section>
      )}
      {!环境.isAdmin && <MemberTenure editing={行} isAdmin={false} 就地={就地} />}
      {(组织人 || (新 && 能动)) && (
        <div className="member-drawer-form wmod kit-mod">
          <h4>归属</h4>
          <label><span>部门</span>
            <Select data-set-id="org.member.dept" aria-label={`${称} 的部门`} disabled={禁} value={草.deptId ?? "__无"} onChange={(v) => set草({ ...草, deptId: v === "__无" ? null : v })}
              labelRender={({ value: v }) => 名.get(String(v)) ?? "未分部门"} options={[{ value: "__无", label: "未分部门" }, ...部门选项]} />
          </label>
          {!新 && <label><span>业务角色</span>
            <BizRoleSelect data-set-id="org.member.role" aria-label={`${称} 的角色`} disabled={禁} value={草.roles} 能给总管级={是老板}
              onChange={(v: string[]) => { if (v.length && !角色组合问题(v as typeof 草.roles)) { set角色动过(true); set草({ ...草, roles: v as typeof 草.roles }); } }} />
          </label>}
          <label><span>业务线</span>
            <Select data-set-id="org.member.line" aria-label={`${称} 的业务线`} disabled={禁} value={草.bothLines ? "__都" : 草.line ?? "__无"} onChange={(v) => set草({ ...草, line: v === "内贸" || v === "外贸" ? v : null, bothLines: v === "__都" })}
              options={[{ value: "__都", label: "两边都做" }, { value: "内贸", label: "内贸" }, { value: "外贸", label: "外贸" }, { value: "__无", label: "没设" }]} />
          </label>
          {!包没装("教练") && <label><span>能用教练</span>
            <Switch data-set-id="org.member.coach" aria-label={`${称} 能用教练`} disabled={禁} checked={草.canCoach} onChange={(v) => set草({ ...草, canCoach: v })} />
            <small>关了以后，TA 的录音不点评，麦麦也不给 TA 用教练打法</small>
          </label>}
          <label><span>直属上级</span>
            <Select data-set-id="org.member.boss" aria-label={`${称} 的直属上级`} disabled={禁} allowClear showSearch optionFilterProp="label" placeholder="没有" value={草.managerId} onChange={(v) => set草({ ...草, managerId: v ?? null })} options={别人} />
          </label>
          <label><span>虚线上级</span>
            <Select data-set-id="org.member.dotted" aria-label={`${称} 的虚线上级`} disabled={禁} allowClear showSearch optionFilterProp="label" placeholder="没有" value={草.dottedManagerId} onChange={(v) => set草({ ...草, dottedManagerId: v ?? null })} options={别人} />
            <small>只能看他的客户</small>
          </label>
          {只看格}
        </div>
      )}
      {只能取消只看 && <div className="member-drawer-form wmod kit-mod">{只看格}</div>}
      {行 && <ViewOnlyArea><div className="member-drawer-flags wmod kit-mod">{旗们(行, true)}</div></ViewOnlyArea>}
      </div>
      <div className="member-drawer-foot kit-foot">
        {行 && 能停 && 行.active && <Button data-set-id="members.act.memberstab3" danger loading={清点中 === 行.id} onClick={() => 停用(行)}>{环境.isAdmin ? "停用" : "办离职"}</Button>}
        {行 && !行.active && 环境.isAdmin && <Button data-set-id="members.act.memberstab4" loading={恢复中 === 行.id} disabled={恢复中 !== null} onClick={() => 恢复(行)}>恢复</Button>}
        <span className="member-drawer-gap" />
        <Button data-set-id="member.drawer.cancel" onClick={放弃}>关闭</Button>
        <WhyOff why={能存 && !几项 && 没改话}><Button data-set-id="member.drawer.save" type="primary" disabled={!能存 || !几项} loading={存着 || 账号.存着} onClick={() => void 存()}>保存{几项 ? `（${几项} 项）` : ""}</Button></WhyOff>
      </div>
    </div>
  );
}
