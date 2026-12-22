"use client";

import { Settings } from "lucide-react";
import { Link } from "react-router-dom";
import { MineSection } from "./PlaylistMarket/MineSection";

export function MinePage() {
  return (
    <section
      aria-labelledby="netease-mine-title"
      className="px-5 pb-bottom-stack"
    >
      <div className="flex h-16 items-center justify-between">
        <h2 id="netease-mine-title" className="text-xl text-foreground">
          网易云
        </h2>
        <Link
          to="/settings"
          className="-mr-3 flex h-11 w-11 items-center justify-center rounded-full text-foreground active:bg-muted"
          aria-label="设置"
        >
          <Settings className="size-5" />
        </Link>
      </div>
      <MineSection embedded />
    </section>
  );
}
