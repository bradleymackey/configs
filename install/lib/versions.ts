/** Summary details shared by the steps that `--upgrade` can update. */

import type { SummaryItem } from "../types.ts";

export const PLANNED_UPGRADE = { status: "planned", detail: "would update if outdated" } as const;

/** What an upgrade did, judged by the version before and after it ran */
export function versionChange(before: string | undefined, after: string | undefined): Pick<SummaryItem, "status" | "detail"> {
  return before === after ? { status: "unchanged" } : { status: "replaced", detail: `${before ?? "?"} → ${after ?? "?"}` };
}
