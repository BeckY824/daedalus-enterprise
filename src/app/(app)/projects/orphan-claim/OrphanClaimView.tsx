"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button, Card, Empty, Flex, Select, Tag, Typography } from "antd";
import { PageHead } from "@/components/ui";
import InlineConfirm from "@/components/InlineConfirm";
import type { 待认领行 } from "@/lib/enterprise/orphan-order-claim";
import { 认领老订单 } from "./actions";

type 人 = { id: string; name: string };

const 日 = (iso: string | null) => (iso ? iso.slice(0, 10) : "—");

/**
 * 待认领老订单：一行一个项目，右边挑新负责人（默认自己），点「认领」就地确认后项目和客户一起转过去。
 * 一次一个、不批量；认领后这一行消失，新负责人收到一条提醒。名字都可能很长：一行省略号、悬停看全
 */
export default function OrphanClaimView({ 行们, 候选, 我 }: { 行们: 待认领行[]; 候选: 人[]; 我: string }) {
  const router = useRouter();
  const [选了, set选了] = useState<Record<string, string>>({});
  const [错, set错] = useState<string | null>(null);
  const 默认 = 候选.some((u) => u.id === 我) ? 我 : 候选[0]?.id;
  const 名 = (id: string | undefined) => 候选.find((u) => u.id === id)?.name ?? "";

  async function 认(r: 待认领行, 新: string): Promise<{ ok: boolean; error?: string }> {
    set错(null);
    try {
      const x = await 认领老订单(r.id, 新);
      if (x.ok) { router.refresh(); return { ok: true }; }
      set错(x.error);
      return x;
    } catch {
      set错("没认领成，刷新再试");
      return { ok: false, error: "没认领成，刷新再试" };
    }
  }

  return (
    <div>
      <PageHead
        title="待认领老订单"
        subtitle="这些订单挂在已停用的「（无负责人）」账号名下，只列你业务线的：按业务归属挑一位自己团队里的销售（或自己）认领，项目和客户一起转过去，新负责人收到一条提醒；没人认的先挂着"
      />
      {错 && <Alert type="error" showIcon title={错} className="oc-err" />}
      {行们.length ? (
        <Flex vertical gap={8}>
          {行们.map((r) => {
            const 新 = 选了[r.id] ?? 默认;
            return (
              <Card key={r.id} size="small">
                <Flex gap={12} wrap align="center" justify="space-between">
                  <div className="oc-main">
                    <Typography.Text strong ellipsis={{ tooltip: r.项目名 }} className="oc-name">{r.项目名}</Typography.Text>
                    <Typography.Text type="secondary" ellipsis={{ tooltip: r.客户 }} className="oc-sub">{r.客户}</Typography.Text>
                    <Flex gap={4} wrap>
                      <Tag>{r.业务线}</Tag>
                      <Tag>进订单 {日(r.进订单时间)}</Tag>
                      <Tag>创建人 {r.创建人 ?? "—"}</Tag>
                    </Flex>
                  </div>
                  <Flex gap={8} align="center" className="oc-act">
                    <Select
                      showSearch
                      optionFilterProp="label"
                      placeholder="选新负责人"
                      className="oc-pick"
                      value={新}
                      onChange={(v) => set选了((s) => ({ ...s, [r.id]: v }))}
                      popupMatchSelectWidth={false}
                      options={候选.map((u) => ({ value: u.id, label: u.id === 我 ? `${u.name}（我）` : u.name }))}
                    />
                    <InlineConfirm 问={`认领给 ${名(新)}？项目和客户一起转过去`} 是="认领" 中性 做={() => (新 ? 认(r, 新) : Promise.resolve({ ok: false, error: "先选新负责人" }))}>
                      <Button disabled={!新}>认领</Button>
                    </InlineConfirm>
                  </Flex>
                </Flex>
              </Card>
            );
          })}
        </Flex>
      ) : (
        <Card><Empty description="没有待认领的老订单" /></Card>
      )}
    </div>
  );
}
