/**
 * 团队同步的加密（lib/sync/crypto.ts）：批次带编号、钥匙环解老批次、封给 / 拆自、钥匙不对解不开。
 */
import { describe, it, expect } from "vitest";
import { 封, 拆, 包的编号, 设备钥匙对, 封给, 拆自, 新钥匙 } from "@/lib/sync/crypto";

describe("加密", () => {
  it("批次带钥匙编号；钥匙环按编号取钥匙；钥匙不对解不开", () => {
    const k0 = 新钥匙(), k1 = 新钥匙();
    const 包 = 封([{ t: "Customer" }], k1, 1);
    expect(包的编号(包)).toBe(1);
    expect(拆(包, { "0": k0, "1": k1 })).toEqual([{ t: "Customer" }]);
    expect(() => 拆(包, { "0": k0 })).toThrow(/没有 1 号钥匙/);
    expect(() => 拆(包, k0)).toThrow();
  });

  it("封给一台设备：只有它的私钥解得开", () => {
    const 乙 = 设备钥匙对(), 丙 = 设备钥匙对();
    const 信 = 封给(乙.公钥, "新钥匙");
    expect(拆自(乙.私钥, 信)).toBe("新钥匙");
    expect(() => 拆自(丙.私钥, 信)).toThrow();
  });
});
