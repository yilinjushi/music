import toast from "react-hot-toast";
import { useMusicStore } from "@/store/music-store";

/** Empty the play queue after asking. */
export function confirmClearQueue(): void {
  if (!confirm("确定要清空播放列表吗？")) return;
  useMusicStore.getState().clearQueue();
  toast.success("播放列表已清空");
}
