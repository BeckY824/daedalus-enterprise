/** 看别人视角时，30 分钟内项目进程行上的「修改」不摆（T-1059）；本人视角照摆 */
import { expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {} }) }));
vi.mock("@/app/(app)/projects/actions", () => ({ 改项目下一步时间: vi.fn() }));
vi.mock("@/app/(app)/projects/process-actions", () => ({ 改项目进程Action: vi.fn(), 记项目进程Action: vi.fn() }));

import TimelineList from "@/app/(app)/projects/[id]/Timeline";
import { 切换视图Provider } from "@/components/ViewAsContext";

const 时 = new Date(0).toISOString();
const 画 = (看别人: boolean) => renderToStaticMarkup(createElement(切换视图Provider, { value: 看别人 },
  createElement(TimelineList, { 沟通: [], 系统: [], 进程: [{ id: "p1", kind: "OTHER" as never, node: "线索" as never, who: "甲", content: "进程正文", occurredAt: 时, 接手前: false, 可改到: 时 }] })));

it("本人视角摆「修改」，看别人时不摆；正文两边都在", () => {
  expect(画(false)).toMatch(/修\s*改<\/span>/);
  expect(画(true)).not.toMatch(/修\s*改<\/span>/);
  expect(画(true)).toContain("进程正文");
});
