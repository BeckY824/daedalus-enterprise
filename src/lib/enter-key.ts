/** 回车要写数据（保存 / 提交 / 发送）时认这个：输入法选字那下不算。Safari 选完字那下 isComposing 已是 false，只有 keyCode 229。 */
export function 真回车(e: { key: string; keyCode?: number; isComposing?: boolean; nativeEvent?: { isComposing?: boolean } }): boolean {
  return e.key === "Enter" && !e.isComposing && !e.nativeEvent?.isComposing && e.keyCode !== 229;
}
