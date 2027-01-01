"use client";

import FavoriteStar, { 星标话 } from "@/components/FavoriteStar";
import { 切换收藏 } from "@/actions/favorite-actions";

/** 客户记录页名字旁边的星标 */
export default function StarButton({ customerId, 初值 }: { customerId: string; 初值: boolean }) {
  return <FavoriteStar 初值={初值} 话={星标话} 切换={(想要) => 切换收藏(customerId, 想要)} />;
}
