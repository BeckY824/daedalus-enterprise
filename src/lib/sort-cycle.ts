/**
 * 表头 / 手机排序菜单共用的三态循环（12-10，3703 实操：第 3 次点击不回默认）。
 *
 * 同一列：没排它（null）→ 先点的方向（默认列已亮着它的默认方向，等于从这一步起）→ 反方向 → 回默认（null，调用方把 sort 参数去掉）。
 * 先点的方向由列的 sortDirections[0] 定（转入时间、公海三列先降，其余先升）。
 * 不用 antd 自己的循环：第 3 次点击它给的 sorter 里没有列键（取消态被滤掉），onChange 里认不出是哪一列，参数就停在降序。
 */
export type 排序方向 = "ascend" | "descend";
export type 排序态 = 排序方向 | null;

export function 反向(d: 排序方向): 排序方向 {
  return d === "ascend" ? "descend" : "ascend";
}

export function 下一序(当前: 排序态 | undefined, 先: 排序方向 = "ascend"): 排序态 {
  if (!当前) return 先;
  if (当前 === 先) return 反向(先);
  return null;
}
