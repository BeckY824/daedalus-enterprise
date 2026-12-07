"use client";

import { Card, Select } from "antd";
import { 角色组合问题 } from "@/lib/sync/dept-policy";
import BizRoleSelect, { 总管级 } from "../BizRoleSelect";
import { 按部门分组 } from "@/lib/enterprise/settings-page";
import { 拆角色, 合角色 } from "@/lib/enterprise/org-core";
import { 设成员, 设只看某人, type 成员改动 } from "../org-actions";
import type { OrgCtx } from "./org-shared";

export default function MemberOrgCard({ ctx }: { ctx: OrgCtx }) {
  const { value, 能改, 是老板, 忙, 跑, 名, 部门选项, 只看 } = ctx;
  const 只看表 = value.只看某人 ?? {};
  // 上级下拉的空值传 null 不传 undefined：undefined 会让 antd 当不受控，保存失败时框里还留着刚选的人
  const 设 = (id: string, 改: 成员改动) => void 跑(`成员-${id}`, () => 设成员(id, 改), undefined, () => 设成员(id, 改, true));
  return (
      <Card title="每个人的部门、角色和上级" extra={只看} data-set-find="直属上级 虚线上级 业务角色 只看某人 销售教练">
        <p className="muted">业务线用来分线索：内贸线索只分给内贸的人，外贸同理，「两边都做」两种都能分到。虚线上级只能看他的客户，不能改、不能转。
          「只看某人」：这个人只看选中的人建的、负责的数据（公海照常），不当负责人、不能改；设了的人不能当别人的直属上级。</p>
        <div data-testid="org-members">
          {按部门分组(value.成员.map((m) => ({ ...m, deptId: m.deptId ?? null })), value.部门).map((组) => (
            <section key={组.键} className="org-dept-group" data-testid={`org-dept-group-${组.键}`}>
              <h4 className="org-dept-h">{组.标题}<span>{组.成员.length} 人</span></h4>
              <ul className="team-dept-members">
          {组.成员.map((m) => {
            const 他的角色 = 拆角色(m.bizRole);
            const 改他 = 能改 && (是老板 || !他的角色.some(总管级));
            const 别人 = value.成员.filter((x) => x.id !== m.id).map((x) => ({ value: x.id, label: x.name }));
            return (
              <li key={m.id} data-testid={`org-member-${m.id}`}>
                <b>{m.name}</b>
                <Select data-set-id="org.member.dept" size="small" style={{ minWidth: 120 }} aria-label={`${m.name} 的部门`} disabled={!改他 || 忙(`成员-${m.id}`)}
                  value={m.deptId ?? "__无"} onChange={(v) => 设(m.id, { deptId: v === "__无" ? null : v })}
                  labelRender={({ value: v }) => 名.get(String(v)) ?? "未分部门"}
                  options={[{ value: "__无", label: "未分部门" }, ...部门选项]} />
                {/* 业务角色可多选（10-27）：一个人兼销售管理和市场管理之类；至少留一个，清空不交 */}
                <BizRoleSelect data-set-id="org.member.role" size="small" style={{ minWidth: 150, maxWidth: 320 }} aria-label={`${m.name} 的角色`} disabled={!改他 || 忙(`成员-${m.id}`)}
                  // 撞了管理员一票否决的那几项灰掉（BizRoleSelect 按 角色组合问题；服务端 设成员 同样挡；E-821 起教练不再互斥）
                  value={他的角色} onChange={(v) => { if (v.length && !角色组合问题(v)) 设(m.id, { bizRole: 合角色(v) }); }}
                  能给总管级={是老板} />
                <Select data-set-id="org.member.line" size="small" style={{ minWidth: 110 }} aria-label={`${m.name} 的业务线`} disabled={!改他 || 忙(`成员-${m.id}`)}
                  value={m.line ?? "__都"} onChange={(v) => 设(m.id, { line: v === "__都" ? null : v })}
                  options={[{ value: "__都", label: "两边都做" }, { value: "内贸", label: "内贸" }, { value: "外贸", label: "外贸" }]} />
                <Select data-set-id="org.member.boss" size="small" style={{ minWidth: 140 }} allowClear showSearch optionFilterProp="label" aria-label={`${m.name} 的直属上级`} disabled={!改他 || 忙(`成员-${m.id}`)}
                  placeholder="直属：没有"
                  value={m.managerId ?? null} onChange={(v) => 设(m.id, { managerId: v ?? null })}
                  options={别人.map((x) => ({ ...x, label: `直属：${x.label}` }))} />
                <Select data-set-id="org.member.dotted" size="small" style={{ minWidth: 140 }} allowClear showSearch optionFilterProp="label" aria-label={`${m.name} 的虚线上级`} disabled={!改他 || 忙(`成员-${m.id}`)}
                  placeholder="虚线上级（只能看）"
                  value={m.dottedManagerId ?? null} onChange={(v) => 设(m.id, { dottedManagerId: v ?? null })}
                  options={别人.map((x) => ({ ...x, label: `虚线：${x.label}` }))} />
                <Select data-set-id="org.member.only_see" size="small" style={{ minWidth: 140 }} allowClear showSearch optionFilterProp="label" aria-label={`${m.name} 只看某人`} disabled={!改他 || 忙(`成员-${m.id}`)}
                  placeholder="只看某人：没设"
                  value={只看表[m.id] ?? null} onChange={(v) => void 跑(`成员-${m.id}`, () => 设只看某人(m.id, v ?? null), v ? "已设「只看某人」" : "已取消「只看某人」")}
                  options={别人.map((x) => ({ ...x, label: `只看：${x.label}` }))} />
              </li>
            );
          })}
              </ul>
            </section>
          ))}
        </div>
      </Card>
  );
}
