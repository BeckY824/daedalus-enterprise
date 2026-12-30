/** 「按负责人」三个率的算法说明要看得到（T-0865 实操：原来挂 data-tip，字没被截就从不浮出） */
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { 三率列们, 三率说明 } from "@/packs/board/ui/overview/OwnerRates";

it("说明里三个率各一行，名字和表头对得上；摆在「按负责人」标题旁", () => {
  const 行 = 三率说明.split("\n");
  expect(行.map((x) => x.split("：")[0])).toEqual(三率列们.map((c) => c.title));
  expect(行[0]).toContain("回复时限内记过沟通");
  const 页 = readFileSync("src/packs/board/ui/overview/ProjectStatsView.tsx", "utf8");
  expect(页).toMatch(/题="按负责人"[^\n]*三率说明/);
  expect(readFileSync("src/packs/board/ui/overview/OwnerRates.tsx", "utf8")).not.toMatch(/data-tip=/);
});
