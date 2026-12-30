"use client";

import { type ReactNode, useState } from "react";
import { Button, Tooltip, Typography } from "antd";
import FilterSelect from "@/components/FilterSelect";
import { WhyOff } from "@/components/SchemeC";
import type { useConsequence } from "@/components/ConsequenceDialog";
import { useBusiness } from "@/lib/business-client";
import { 没同线可选话, type 线名 } from "@/lib/enterprise/owner-same-line-core";
import type { 离职待交接, 等确认 } from "@/lib/enterprise/offboard-handover";
import type { 同线料 } from "./HandoverView";
import { 交接分线 } from "./actions";

const 两线 = ["内贸", "外贸"] as const;

export const 分线在等话 = (们: 等确认[]) => `还有${们.map((w) => `${w.线}这一笔在等 ${w.接手人 ?? "接手人"} 确认`).join("、")}`;

type 结果 = { ok: boolean; error?: string };

/** T-1734：离职成员名下两条线都有时，内贸、外贸各选一位接手人，一次交完（服务端记两笔待确认）。children = 同排的「平均移交」 */
export function HandoverSplit({ p, 同线, 候选, 忙, 做, 问后果, children }: {
  p: 离职待交接; 同线: 同线料; 候选: { id: string; name: string; 暂停话?: string }[]; 忙: boolean;
  做: (key: string, f: () => Promise<{ ok: true; message?: string; 跳过?: number } | { ok: false; error: string }>) => Promise<结果>;
  问后果: ReturnType<typeof useConsequence>[0];
  children?: ReactNode;
}) {
  const b = useBusiness();
  const [给, set给] = useState<Partial<Record<线名, string>>>({});
  const [其余给, set其余给] = useState<线名>("外贸");
  const 可交 = p.客户.filter((c) => !c.交接中);
  const 跳过 = p.客户.length - 可交.length;
  const 能接 = (l: 线名) => 候选.filter((u) => u.id !== p.id && 同线.线成员[l].includes(u.id));
  const 堵 = (l: 线名): string | undefined => {
    const 们 = 能接(l);
    if (!们.length) return 没同线可选话(l);
    return 们.every((u) => u.暂停话) ? `${l}能接的人现在都接不了：${们.map((u) => `${u.name}（${u.暂停话}）`).join("、")}` : undefined;
  };
  const 堵线 = 两线.filter((l) => 堵(l));
  const 差 = 两线.filter((l) => !给[l]);
  const 有其余 = p.其余.线索 + p.其余.渠道 + p.其余.主渠道 > 0;
  const 可交项目 = p.项目.filter((x) => !x.交接中);
  const 没得交 = !可交.length && !可交项目.length && !有其余 && !p.其余.待办;
  const 没得交话 = 跳过 ? `没有可交的${b.customer}：都已单独在等确认` : "项目都已单独在等确认";
  const 名 = (l: 线名) => 候选.find((u) => u.id === 给[l])?.name ?? "";
  // 没标线的客户跟「其余」那一笔走（同服务端）
  const 数 = (l: 线名) => 可交.filter((c) => (同线.行线[`c:${c.id}`] ?? 其余给) === l).length;
  const 无标 = 可交.filter((c) => !同线.行线[`c:${c.id}`]).length;
  const 项目数 = (l: 线名) => 可交项目.filter((x) => (同线.行线[`p:${x.id}`] ?? 其余给) === l).length;
  const 其余段 = [p.其余.线索 && `${p.其余.线索} 条线索`, p.其余.渠道 && `${p.其余.渠道} 个渠道`, p.其余.主渠道 && `${p.其余.主渠道} 个主渠道`, !可交项目.length && p.其余.待办 && `${p.其余.待办} 条挂在别人${b.customer}上的待办`].filter(Boolean).join("、");

  const 交 = () => void 问后果({
    题: `把「${p.name}」名下的分两条线交出`,
    后果: [
      // 按线判：这条线没有可交客户、也没有项目，就不写它
      ...两线.filter((l) => 数(l) || 项目数(l)).map((l) => ({ 标: l, 级: "警" as const, 话: 数(l) ? `${数(l)} 位${b.customer}交给「${名(l)}」，连同进行中的商机、没做完的计划和待办` : `${l} ${项目数(l)} 个项目交给「${名(l)}」，连同没做完的计划和待办` })),
      ...(无标 ? [{ 标: "没标线", 话: `其中 ${无标} 位没标业务线，跟着给「${名(其余给)}」` }] : []),
      ...(其余段 ? [{ 标: "其余", 话: `${其余段}交给「${名(其余给)}」` }] : []),
      ...(可交项目.length && p.其余.待办 ? [{ 标: "待办", 话: `${p.其余.待办} 条挂在别人${b.customer}上的待办跟着那位${b.customer}上的项目交，分不出的交给「${名(其余给)}」` }] : []),
      ...(可交项目.length ? [{ 标: "项目", 话: `${可交项目.length} 个项目按业务线跟着交` }] : []),
      ...(跳过 ? [{ 标: "跳过", 话: `${跳过} 位${b.customer}已单独在等确认，这次不算` }] : []),
      { 标: "之后", 话: `接手人确认后才转过去，确认前还在「${p.name}」名下` },
    ],
    是: "全部交出",
    危: false,
    做: () => 做("split", async () => { const r = await 交接分线(p.id, { 内贸: 给.内贸!, 外贸: 给.外贸!, 其余给 }); return r.ok ? r : { ok: false as const, error: r.error }; }),
  });

  return (
    <div className="ho-split" data-testid="ho-split">
      <div className="ho-split-row">
        {两线.map((l) => (
          <div key={l} className="ho-split-f" data-testid={`ho-split-${l}`}>
            <Typography.Text className="ho-split-l">{l}交给</Typography.Text>
            <FilterSelect<string>
              aria-label={`${l}交给`}
              className="ho-split-s"
              placeholder={堵(l) ?? "选接手人"}
              title={堵(l)}
              disabled={!!堵(l)}
              value={给[l]}
              onChange={(v) => set给((m) => ({ ...m, [l]: v }))}
              popupMatchSelectWidth={false}
              options={能接(l).map((u) => (u.暂停话 ? { value: u.id, label: `${u.name}（${u.暂停话}）`, disabled: true } : { value: u.id, label: u.name }))}
            />
          </div>
        ))}
        {children}
        <WhyOff why={没得交 ? 没得交话 : 堵线.length ? `${堵线.join("、")}没有能接的人：可按业务线筛另一条单独交` : 差.length > 0 && `还差${差.join("、")}接手人`}>
          <Button type="primary" className="ho-split-go" disabled={忙 || 没得交 || 差.length > 0 || 堵线.length > 0} onClick={交}>{可交.length ? `全部交出（${可交.length} 位）` : "全部交出"}</Button>
        </WhyOff>
      </div>
      {堵线.map((l) => <Typography.Text key={l} type="secondary" className="ls-ho-avg-p">{堵(l)}</Typography.Text>)}
      {(有其余 || p.其余.待办 > 0 || 无标 > 0) && (
        <Typography.Text type="secondary" className="ls-ho-avg-p" data-testid="ho-split-rest">
          {有其余 ? "线索、渠道等交给：" : p.其余.待办 ? (可交项目.length ? "分不出的待办交给：" : "待办交给：") : `没标业务线的${b.customer}交给：`}
          <Tooltip title="点一下换另一位">
            <Button type="link" size="small" className="ofb-wait-btn" onClick={() => set其余给((l) => (l === "内贸" ? "外贸" : "内贸"))}>{其余给}接手人</Button>
          </Tooltip>
        </Typography.Text>
      )}
    </div>
  );
}
