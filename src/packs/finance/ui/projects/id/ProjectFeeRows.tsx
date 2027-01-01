"use client";

/**
 * 项目金额总览卡里「居间费 / 其他费用」后面的自定义费用字段行（1217A-196）：按设置里的顺序摆；
 * 能填的人点开填金额和币种（服务端 存项目费用值 再判一遍），不能填的只读，看不到的字段服务端根本没给（整行没有）。
 * 停用的字段只有填过值才出，只读、标「已停用」。可开票金额那一行下面的「有 N 项币种不同，没有减」也在这里（币种不同话）
 */
import { useViewAs } from "@/components/ViewAsContext";
import { useRouter } from "next/navigation";
import { Select } from "antd";
import { 金额 } from "@/lib/currency";
import { 空值符 } from "@/lib/empty-value";
import { 币种不同话 } from "@/packs/finance/lib/fee-formula";
import type { 钱格值 } from "@/lib/project-core/inline-edit";
import type { 金额格上下文 } from "@/packs/finance/ui/projects/id/ProjectAmountCard";
import ProjectInlineField from "@/app/(app)/projects/[id]/ProjectInlineField";
import { 存费用值Action, 存承接联系人Action } from "@/packs/finance/ui/projects/id/fee-actions";
import { 钱编辑器, 钱字, 钱格挡话 } from "@/app/(app)/projects/[id]/money-cell";

export function FeeRows({ c }: { c: 金额格上下文 }) {
  const 视图中 = useViewAs();
  const router = useRouter();
  const { p, 资料行, 键 } = c;
  const 联 = p.结算?.费用卡?.承接联系人;
  return (
    <>
      {/* 居间费承接联系人（T-0499）：财务管理开着才有（服务端没给 = 整行不摆）；候选 = 项目主联系人、项目关联联系人、主客户的联系人 */}
      {联 && (
        <div {...资料行()} data-testid="proj-broker-contact">
          <span {...键}>居间费承接联系人</span>
          <ProjectInlineField<{ id: string | null }>
            名="居间费承接联系人"
            值={{ id: 联.当前?.id ?? null }}
            能改={!视图中 && 联.能填}
            回车存
            显示={(v) => (v.id ? <span className="proj-one">{联.候选.find((x) => x.id === v.id)?.name ?? 联.当前?.name ?? 空值符}</span> : 联.当前有 ? <span className="proj-one" data-testid="proj-broker-contact-set">已设置</span> : <span className="proj-one proj-fee-empty" data-empty="居间费承接联系人">{空值符}</span>)}
            存={async (v) => {
              const r = await 存承接联系人Action(p.id, v.id);
              if (!r.ok) return r.error ?? "没存上，请稍后再试";
              router.refresh();
              return null;
            }}
            编辑器={({ 草稿, set草稿, 忙 }) => (
              <Select aria-label="居间费承接联系人" allowClear showSearch optionFilterProp="label" disabled={忙} value={草稿.id ?? undefined} placeholder="选联系人" options={[...联.候选, ...(联.当前 && !联.候选.some((x) => x.id === 联.当前!.id) ? [联.当前] : [])].map((x) => ({ value: x.id, label: x.name }))} onChange={(v: string | undefined) => set草稿({ id: v ?? null })} />
            )}
          />
        </div>
      )}
      {(p.结算?.费用卡?.字段们 ?? []).map((f) => (
        <div key={f.字段Id} {...资料行()} data-testid={`proj-fee-${f.字段Id}`}>
          <span {...键}>{f.名称}{f.启用 ? "" : "（已停用）"}</span>
          <ProjectInlineField<钱格值>
            名={f.名称}
            值={{ 数: f.金额, 币: f.币种 }}
            能改={!视图中 && f.能填 && f.启用}
            回车存
            显示={(v) => (v.数 !== null ? 钱字(金额(v.数, v.币)) : <span className="proj-one proj-fee-empty" data-empty={f.名称}>{空值符}</span>)}
            存={async (v) => {
              const 挡 = 钱格挡话(f.名称, v);
              if (挡) return 挡;
              const r = await 存费用值Action(p.id, f.字段Id, v.数, v.币);
              if (!r.ok) return r.error ?? "没存上，请稍后再试";
              router.refresh();
              return null;
            }}
            编辑器={钱编辑器(f.名称)}
          />
        </div>
      ))}
    </>
  );
}

/** 可开票金额下面那句：有自定义费用币种和合同币种不同、没减时写，没有就没有（返回 null） */
export const 币种不同提示 = (n: number | undefined) => (n ? <span className="muted proj-fee-note" data-testid="proj-fee-fx-note">{币种不同话(n)}</span> : null);
