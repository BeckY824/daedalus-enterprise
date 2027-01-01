import type { 卡点视图, 认领行, 卡点流转 } from "@/lib/project-core/blocker";

/** 给界面（客户端组件）的样子：日子排成字符串，不带创建人 id */
export type 卡点卡 = Omit<卡点视图, "resolvedAt" | "createdAt" | "流转" | "creatorId" | "认领"> & {
  resolvedAt: string | null; createdAt: string;
  认领: (Omit<认领行, "doneAt" | "userId"> & { doneAt: string | null })[];
  流转: (Omit<卡点流转, "at"> & { at: string })[];
  /** 卡上项目名点了去哪：项目页会跳去的最终地址（复盘卡点看板给，lib/project/customer-detail-direct.ts）；没给 = /projects/<id> */
  项目去?: string;
};
export function 卡点给界面(v: 卡点视图): 卡点卡 {
  const { creatorId: _c, ...rest } = v;
  void _c;
  return {
    ...rest, resolvedAt: v.resolvedAt?.toISOString() ?? null, createdAt: v.createdAt.toISOString(),
    认领: v.认领.map(({ userId: _u, ...c }) => { void _u; return { ...c, doneAt: c.doneAt?.toISOString() ?? null }; }),
    流转: v.流转.map((l) => ({ ...l, at: l.at.toISOString() })),
  };
}
