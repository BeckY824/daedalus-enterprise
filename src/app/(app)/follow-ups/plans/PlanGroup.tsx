"use client";

import { Button, Dropdown, Tooltip } from "antd";
import { ClockCircleOutlined, MoreOutlined } from "@/components/icons";
import { Section, TaskList, TaskRow } from "@/components/kit";
import { InfoTip } from "@/components/SchemeC";
import { 是同事名下的 } from "@/lib/enterprise/colleague-item";
import { 每批 } from "@/lib/plans-groups";
import { 截止说法 } from "@/lib/deadline";
import { fmtDateTime } from "@/lib/utils";
import type { 存下一步时间 } from "@/components/NextStepTimeButton";
import PlansProjectGroup from "./PlansProjectGroup";
import { 方式话, type 事项, type 项目下一步 } from "./PlansView";

/** 分批时要摆、详情还在路上的那一行 */
export type 待取 = { key: string; 待取: true };

/** 一个时间段：小标题 + 计划和待办 + 项目下一步 + 再看 */
export default function PlanGroup({
  名, 说明, 空话, 带标题, 行, 项目, 共, 更多, meId, 管理员, 公海事项锁, 进不了, 改不了, 我的项目客户, 客户地址, 存下一步, 补详情, 翻着, 没取到, 完成, 刚完成, 刚建, scope, 只有我, 只能看, 改, 删, 收起, 行错,
}: {
  名: string;
  说明: string;
  /** 这一段空着时说的那句话。每段都不一样 */
  空话: string;
  /** 抽屉的「逾期」「今天」页签上已经写了名字，不再摆小标题 */
  带标题: boolean;
  /** 摆出来的那些（不分批时就是这一段全部） */
  行: (事项 | 待取)[];
  /** 企业版：项目上填的下一步时间落在这一段的，摆在计划后面 */
  项目: 项目下一步[];
  /** 这一段一共多少条计划和待办（不含项目下一步） */
  共: number;
  更多: { key: string; 还有: number; 做: () => void }[];
  meId: string;
  管理员: boolean;
  公海事项锁: boolean;
  /** 客户详情开不了的客户：客户名不给链接 */
  进不了: ReadonlySet<string>;
  /** 不让改删的客户：不给改、删；完成只留给本人名下的事项 */
  改不了: ReadonlySet<string>;
  我的项目客户: ReadonlySet<string>;
  客户地址: (id: string, 事项键: string) => string;
  存下一步?: 存下一步时间;
  补详情?: Parameters<typeof PlansProjectGroup>[0]["补详情"];
  翻着: boolean;
  /** 待取的详情没取到时给的重试；不传就是还在取 */
  没取到?: () => void;
  完成: (x: 事项) => void;
  刚完成: string[];
  刚建: string | null;
  scope: string | number;
  只有我: boolean;
  /** 只读角色：行上完成 / 改 / 删不摆 */
  只能看: boolean;
  改: (x: 事项) => void;
  删: (x: 事项) => void;
  /** 完成了、正在收起的那几条 */
  收起: string[];
  /** 行内提示：没删掉 / 没完成成的原因 */
  行错: Record<string, string>;
}) {
  const 件 = 共 + 项目.length;
  const 逾期 = 名 === "逾期";
  const 清单 = 件 === 0 && 行.length === 0 ? null : (
    <div className="plans-list">
      {行.length > 0 && (
        <TaskList label={名}>
          {行.map((x) => {
            if ("待取" in x) {
              return (
                <TaskRow
                  key={x.key} testid={x.key} state="wait" 图标={<ClockCircleOutlined />} 标题={<span aria-busy={!没取到}>{没取到 ? "没取到" : "正在取…"}</span>}
                  方式={没取到 ? <Button type="link" size="small" onClick={没取到}>重试</Button> : undefined}
                />
              );
            }
            const 完了 = 刚完成.includes(x.key);
            /* E-1005：客户负责人看到同事名下的行只能看，勾、改、删都不给（服务端也拒，两边同一句 colleague-item.ts） */
            const 公海行 = 公海事项锁 && !!x.客户在公海; // 公海客户上的事项，不管谁名下、什么角色，服务端一律「先领取再改」
            const 同事的 = 只能看 || 公海行 || 是同事名下的({ 我id: meId, 事项负责人id: x.ownerId, 客户负责人id: x.客户负责人id, 客户在公海: !!x.客户在公海, 我是系统管理员: 管理员, 我是项目负责人: 我的项目客户.has(x.customerId) });
            // 改不了的客户上，本人名下的事项还能勾（服务端 本人勾完成挡，P-转-10）；别人的点了只报错，不摆圆圈
            const 能完成 = !((改不了.has(x.customerId) && x.ownerId !== meId) || 同事的);
            const 能改 = !完了 && !改不了.has(x.customerId) && !同事的;
            // 回访计划（E-283）：去它的交付结清项目；进不了详情的只写名字
            const 去 = x.回访去 ?? (进不了.has(x.customerId) ? null : 客户地址(x.customerId, x.key));
            const 方式 = [
              ...(去 ? [] : [x.customerName]),
              x.方式 ? 方式话(x.方式) : "待办",
              ...(!只有我 && scope === "全部成员" ? [x.ownerName] : []),
            ].join(" · ");
            const 接手 = x.接手自 ? <Tooltip title={`从 ${x.接手自} 接手带来`}><span className="plan-row-carry">从 {x.接手自} 接手带来</span></Tooltip> : null;
            return (
              <TaskRow
                key={x.key}
                testid={x.key}
                state={收起.includes(x.key) ? "gone" : 完了 ? "done" : x.key === 刚建 ? "fresh" : undefined}
                标题={x.标题}
                客户={去 ? { href: 去, 名: x.customerName } : undefined}
                /* 搬过来的（转让、分配、超时转、交接）：新负责人别当成自己答应的（E-597 四.3） */
                方式={<>{方式}{x.项目 && <> · <span className="kit-row-proj">{x.项目}</span></>}{接手 && <> · {接手}</>}</>}
                时间={{ 短: 截止说法(x.时间), 全: x.时间 ? fmtDateTime(x.时间) : undefined }}
                逾期={逾期}
                完成={能完成 ? () => 完成(x) : undefined}
                存着={完了}
                图标={能完成 ? undefined : <ClockCircleOutlined />}
                错={行错[x.key]}
                动作={能改 ? (
                  <Dropdown
                    trigger={["click"]}
                    placement="bottomRight"
                    menu={{ items: [{ key: "改", label: "改期" }, { key: "删", label: "删除", danger: true }], onClick: ({ key }) => (key === "改" ? 改(x) : 删(x)) }}
                  >
                    <button type="button" className="kit-row-more" aria-label={`更多操作：${x.标题}`}><MoreOutlined /></button>
                  </Dropdown>
                ) : undefined}
              />
            );
          })}
        </TaskList>
      )}
      {项目.length > 0 && <PlansProjectGroup key={scope} 名={`${scope}:${名}`} 项目={项目} 看全部={scope === "全部成员"} 只有我={只有我} 逾期={逾期} 存下一步={存下一步} 补详情={补详情} />}
    </div>
  );
  const 再看钮 = 更多.map((m) => m.还有 > 0 && (
    <Button key={m.key} block type="text" size="small" className="pipe-more" loading={翻着} onClick={m.做}>
      {m.还有 > 每批 ? `再看 ${每批} 条` : `再看剩下 ${m.还有} 条`}
      {m.还有 > 每批 && <span className="pipe-n">还有 {m.还有}</span>}
    </Button>
  ));
  if (!带标题) return <section data-testid={`plans-g-${名}`}>{清单}{再看钮}</section>;
  return (
    <div className="plans-sec" data-over={逾期 && 件 > 0 || undefined}>
      <Section
        testid={`plans-g-${名}`}
        标题={<>{名}<InfoTip text={说明} /></>}
        数={件 > 0 ? 共 : undefined}
        动作={件 === 0 ? <span className="plans-sec-t">{空话}</span> : 项目.length > 0 ? <span className="plans-sec-t">项目下一步 {项目.length}</span> : undefined}
      >
        {清单}
        {再看钮}
      </Section>
    </div>
  );
}
