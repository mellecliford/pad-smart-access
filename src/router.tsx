import { createRouter } from "@tanstack/react-router";
import { AppErrorComponent } from "@/lib/error-component";
import { previewPathRewrite } from "@/lib/preview-path-prefix";
import { composeRewrite, staffDeskRewrite } from "@/lib/pad/staff-desk";
import { routeTree } from "./routeTree.gen";

export function getRouter() {
  return createRouter({
    routeTree,
    rewrite: composeRewrite(previewPathRewrite(), staffDeskRewrite()),
    defaultErrorComponent: AppErrorComponent,
    defaultPendingMs: 0,
    defaultPendingMinMs: 0,
    defaultPreload: false,
    defaultPreloadDelay: 0,
  });
}
