/** 断着网不刷新整页（T-1412）：连着 Wi-Fi 但没外网时 navigator.onLine 仍是真，只能靠抛出来的 TypeError 认 */
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { 连着才刷新 } from "@/lib/refresh-online";

afterEach(() => vi.unstubAllGlobals());

describe("连着才刷新", () => {
  it.each([
    ["连着、没出错", true, undefined, 1],
    ["连着、服务端出错", true, new Error("x"), 1],
    ["有 Wi-Fi 没外网", true, new TypeError("Failed to fetch"), 0],
    ["浏览器知道断网", false, undefined, 0],
  ] as const)("%s", (_名, 在线, 错, 次) => {
    vi.stubGlobal("navigator", { onLine: 在线 });
    const refresh = vi.fn();
    连着才刷新({ refresh }, 错);
    expect(refresh).toHaveBeenCalledTimes(次);
  });

  it("用它的地方都把抛出来的错带上（分配设置、底价卡只在成了才刷，不用带）", () => {
    const 漏: string[] = [];
    for (const f of fs.readdirSync("src", { recursive: true, encoding: "utf8" }).filter((x) => x.endsWith(".tsx"))) {
      if (f.endsWith("LeadAssignCard.tsx") || f.endsWith("PriceCard.tsx")) continue;
      if (fs.readFileSync(path.join("src", f), "utf8").includes("连着才刷新(router)")) 漏.push(f);
    }
    expect(漏).toEqual([]);
  });
});
