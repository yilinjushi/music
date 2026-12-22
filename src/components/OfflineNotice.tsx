import { WifiOff } from "lucide-react";
import { Button } from "./ui/button";
import { setManualLocalOnly } from "@/lib/network-policy";

/** Shown instead of pages that need the network while in offline mode. */
export function OfflineNotice() {
  return (
    <div className="flex h-full min-h-60 flex-col items-center justify-center gap-4 text-muted-foreground">
      <WifiOff className="h-8 w-8 opacity-40" aria-hidden="true" />
      <p className="text-sm">现在是离线模式</p>
      <Button
        variant="secondary"
        className="h-11 rounded-full px-6"
        onClick={() => setManualLocalOnly(false)}
      >
        切换到在线
      </Button>
    </div>
  );
}
