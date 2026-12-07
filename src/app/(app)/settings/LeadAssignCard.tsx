"use client";

import { useSettingsNote } from "./InlineNote";
import { 空值符 } from "@/lib/empty-value";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, InputNumber, Segmented, Tag } from "antd";
import { 设配额, 设自动分配参与, type 分配情况 } from "../leads/assign-actions";
// lead-assign 那边连着库，这里只拿类型
import type { 参与状态 } from "@/lib/enterprise/lead-assign";
import { 动作出错话 } from "@/lib/stale-deploy";

const 参与选项: 参与状态[] = ["允许", "暂停", "禁止"];
/** 和 assign-eta.ts 估算说明 同一句（那边连着库，这里不 import 值） */
const 估算说明 = "这是估算：指定分配、有人暂停或新同事加入都会让它变";
/** 「前面约几条」那一格 */
const 轮到格 = (x: 分配情况[number]["轮到"]) => (!x ? 空值符 : x === "暂无法估算" ? "暂无法估算" : x.数 === 0 ? "下一条就轮到" : `约 ${x.数} 条`);

/**
 * 设置 → 组织架构 →「线索分配」（企业版 D-38，规则「线索分配和配额」开着才出现）。
 * 一屏看每个能接线索的人：业务线、本月已分 / 配额、当前持有、参与没参与自动分配。
 * - 配额：默认他的直属上级、虚线上级和老板能改，「后台设置谁能改」里可以再勾总管理员等（B2 第 6 条）；空着 = 手动分不限，但不参与自动分配（10-25），0 也不分。
 * - 参与：允许 / 暂停 / 禁止三态（10-26），系统管理员能改（11-01 A9）；暂停 = 暂时不参与、可随时恢复（一键恢复为允许），禁止 = 不参与；
 *   两种都不进自动分配轮转，手动分配照常。市场管理（客户 11-21 选 A）单有一栏「线索分配」，只能在允许 / 暂停之间拨，
 *   已经禁止的人那一格灰着（禁止只有系统管理员能设、能改）；每行能选哪几态看服务端给的 参与可选。
 * - 不限额（10-30）：规则里选了「不设配额」，配额不起作用：配额框灰掉、不显示满额，设过的数留着，关掉照旧。
 * - 前面约几条（11-18 客户定第 2 题 A，assign-eta.ts）：按自动分配挑人规则估的「再分几条轮到他」；分配线索的人、总管理看全部，
 *   销售管理只看本组，别的行、不参加自动分配的人写「—」；系统里还没有分配记录写「暂无法估算」。
 */
export default function LeadAssignCard({ rows, 不限额 = false, 只拨暂停 = false }: {
  rows: 分配情况;
  不限额?: boolean;
  /** 市场管理那一栏「线索分配」（客户 11-21 选 A）：只能暂停 / 允许，右上角写明禁止只有系统管理员能改 */
  只拨暂停?: boolean;
}) {
  const router = useRouter();
  // 就地提示（PR9：不弹顶部 message）
  const [就地, 提示条] = useSettingsNote();
  const [忙, set忙] = useState<string | null>(null);
  // 正在改的配额：失焦或回车才存
  const [草稿, set草稿] = useState<Record<string, number | null>>({});
  // 刚选的参与状态：存成功后和新数据一起换掉，不先弹回旧值（10-25 质量：连着拨要刷新才对）
  const [拨了, set拨了] = useState<Record<string, 参与状态>>({});
  // 存好到新数据回来之前整张表都别动：这时候页面上还是旧数
  const [刷新中, 开始刷新] = useTransition();
  const 能改参与 = rows.some((r) => r.能改参与);

  const 清 = (id: string) => {
    set草稿(({ [id]: _, ...别的 }) => 别的);
    set拨了(({ [id]: _, ...别的 }) => 别的);
  };
  const 跑 = async (id: string, f: () => Promise<{ ok: boolean; error?: string }>, 成了: string) => {
    set忙(id);
    let ok = false;
    try {
      const r = await f();
      ok = r.ok;
      if (!r.ok) 就地.error(r.error ?? "没改成，请稍后再试");
      else 就地.success(成了);
    } catch (出错) {
      就地.error(动作出错话(出错, "没改成，请稍后再试"));
    } finally {
      set忙(null);
      // 成了：草稿和新数据同一个过渡里换，新数据到了才一起显示；没成：马上退回页面上的值
      if (ok) 开始刷新(() => { router.refresh(); 清(id); });
      else 清(id);
    }
  };

  const 存配额 = (r: 分配情况[number]) => {
    if (忙 || 刷新中 || !(r.userId in 草稿)) return;
    const v = 草稿[r.userId];
    if (v === r.设的配额) return set草稿(({ [r.userId]: _, ...别的 }) => 别的);
    void 跑(r.userId, () => 设配额(r.userId, v), v === null ? `${r.name} 的配额清空了，不再参与自动分配` : `${r.name} 的配额改成每月 ${v} 条`);
  };

  return (
    <Card id="lead-assign" title="线索分配" data-testid="org-lead-assign" data-set-find="配额">
      {/* 11-21 r30：这句原放在卡片头右侧 extra，390 宽把标题挤成「线.」→ 挪进正文第一行 */}
      {只拨暂停 ? <p className="muted" data-testid="org-lead-pause-only">你能暂停 / 恢复；「禁止」只有系统管理员能改</p>
        : !能改参与 && <p className="muted">参与状态只有系统管理员能改（市场管理能暂停 / 恢复）</p>}
      {提示条}
      {不限额 ? (
        <p className="muted" data-testid="org-lead-no-quota-note">
          现在是「不设配额」：自动分配在 线索 页点「自动分配」，挑参与的人里本月已分最少的，一样多先给最早进分配池的；配额不起作用，手动分也不查满额。
          「参与」选暂停或禁止的人照样不自动分给他。下面的配额先灰着、数留着，系统管理员在组织规则里关掉「不设配额」就照旧按配额分。分配数每月 1 日清零，持有数不清。
          分给他的线索最终判成无效的、他主动放弃（豁免）的，都记「待补 N」：下一条自动分配在合格的人里优先补发给他，多人待补按记上的先后，用掉为止；
          补发写在本月已分后面的「另补 M」里，不算本月已分、不影响轮转（本轮正常轮到他照常给），判无效那条照算、不退。
        </p>
      ) : (
      <p className="muted">
        自动分配在 线索 页点「自动分配」：挑参与的、填了配额、本月没分满的人里「本月已分 / 配额」比例最低的，比例一样先给最早进分配池的。
        没填配额（或填 0）的人不参与自动分配；「参与」选暂停（暂时不参与、可随时恢复）或禁止（不参与）也不再自动分给他。手动分配不受这几条影响。分配数每月 1 日清零，持有数不清。
        分给他的线索最终判成无效的、他主动放弃（豁免）的，都记「待补」：下一条自动分配在合格的人里优先补发给他（分满了也补），补发写在「另补」里、不算本月已分、不占配额；
        判无效那条照算、不退。配额后面的 +N 是 11-20 之前判无效加的配额。
      </p>
      )}
      <p className="muted org-lead-eta-note" data-testid="org-lead-eta-note">「前面约几条」= 按自动分配挑人的规则、按现在的数估的再分几条轮到他。{估算说明}。</p>
      <div style={{ overflowX: "auto" }}>
        <table className="org-field-perm org-lead-assign">
          <thead>
            <tr>
              <th>姓名</th>
              <th>业务线</th>
              <th>本月已分 / 配额</th>
              <th>当前持有</th>
              <th>参与自动分配</th>
              <th title={估算说明}>前面约几条</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const 满 = !不限额 && r.配额 !== null && r.已分 >= r.配额;
              return (
                <tr key={r.userId} data-testid={`org-lead-assign-${r.userId}`}>
                  <th scope="row"><span className="org-lead-assign-name" title={r.name}>{r.name}</span></th>
                  <td>{r.line ?? "两边都做"}</td>
                  <td>
                    <span className="org-lead-assign-quota">
                      <span>{r.已分}{r.另补 > 0 && <span className="muted" title="判无效补发的，不算进本月已分、不影响轮转" data-testid={`org-lead-extra-${r.userId}`}>（另补 {r.另补}）</span>} /</span>
                      {r.能设配额 ? (
                        <InputNumber data-set-id="quota.person" size="small" min={0} max={10000} precision={0} placeholder="没填" style={{ width: 84 }}
                          aria-label={`${r.name} 的每月配额`} disabled={不限额 || 忙 === r.userId || 刷新中}
                          title={不限额 ? "现在不设配额，配额不起作用" : undefined}
                          value={r.userId in 草稿 ? 草稿[r.userId] : r.设的配额}
                          onChange={(v) => set草稿((d) => ({ ...d, [r.userId]: typeof v === "number" ? v : null }))}
                          onBlur={() => 存配额(r)} onPressEnter={() => 存配额(r)} />
                      ) : (
                        <span className={不限额 ? "muted" : undefined}>{r.设的配额 ?? 空值符}</span>
                      )}
                      {!不限额 && r.加额 > 0 && (
                        <span className="muted" title={`本月有 ${r.加额} 条线索最终判成无效，配额多给 ${r.加额} 条，下月清零`} data-testid={`org-lead-bonus-${r.userId}`}>
                          +{r.加额}
                        </span>
                      )}
                      {满 && <Tag color="warning" style={{ marginInlineEnd: 0 }}>满额</Tag>}
                      {r.待补 > 0 && (
                        <span className="muted" title={`有 ${r.待补} 条待补（分给他的线索最终判了无效、或他主动放弃记的），下一条自动分配优先补发给他（补发不算本月已分），用掉为止`} data-testid={`org-lead-makeup-${r.userId}`}>
                          待补 {r.待补}
                        </span>
                      )}
                    </span>
                  </td>
                  <td>{r.持有}{(r.待认领 ?? 0) > 0 ? <sup className="muted" title={`另有 ${r.待认领} 个待认领，不算持有`} data-testid={`org-lead-pending-${r.userId}`}> 待认领 {r.待认领}</sup> : null}</td>
                  <td>
                    {(() => {
                      const 现在 = r.userId in 拨了 ? 拨了[r.userId] : r.参与状态;
                      const 不能动 = !r.能改参与 || 忙 !== null || 刷新中;
                      // 这一行能选的几态（市场管理只有允许 / 暂停）；一态都不能选的照三态摆出来、灰着，看得见现在是什么
                      const 可选 = r.参与可选.length && r.参与可选.includes(现在) ? r.参与可选 : 参与选项;
                      const 灰话 = !r.能改参与 && 只拨暂停 && 现在 === "禁止" ? "「禁止」只有系统管理员能改" : undefined;
                      const 改成 = (v: 参与状态) => {
                        if (v === 现在) return;
                        set拨了((x) => ({ ...x, [r.userId]: v }));
                        const 说 = v === "允许" ? `${r.name} 恢复参与自动分配` : v === "暂停" ? `${r.name} 暂停参与自动分配，可随时恢复` : `${r.name} 禁止参与自动分配`;
                        void 跑(r.userId, () => 设自动分配参与(r.userId, v), 说);
                      };
                      return (
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                          <Segmented data-set-id="assign.auto" size="small" options={可选} value={现在} disabled={不能动} title={灰话}
                            aria-label={`${r.name} 参与自动分配`} data-testid={`org-lead-auto-${r.userId}`}
                            onChange={(v) => 改成(v as 参与状态)} />
                          {现在 === "暂停" && (
                            <>
                              <Tag color="processing" style={{ marginInlineEnd: 0 }} data-testid={`org-lead-paused-${r.userId}`}>可随时恢复</Tag>
                              {r.能改参与 && (
                                <Button data-set-id="quota.act.leadassigncard1" size="small" type="link" disabled={不能动} data-testid={`org-lead-resume-${r.userId}`}
                                  onClick={() => 改成("允许")}>恢复</Button>
                              )}
                            </>
                          )}
                        </span>
                      );
                    })()}
                    {!不限额 && r.参与 && r.配额 === null && (
                      <span className="muted" style={{ marginInlineStart: 8 }} data-testid={`org-lead-noquota-${r.userId}`}>没填配额，不参与自动分配</span>
                    )}
                  </td>
                  <td className="org-lead-eta" data-testid={`org-lead-eta-${r.userId}`} title={r.轮到 ? 估算说明 : undefined}>{轮到格(r.轮到)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
