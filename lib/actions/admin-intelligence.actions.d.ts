import type { IntelligenceCell } from "./intelligence-aggregates.mjs";

export type AdminIntelligenceWidget = {
  id: string;
  title: string;
  description: string;
  available: boolean;
  cells: IntelligenceCell[];
  truncated: boolean;
  reason?: string;
};
export type AdminIntelligenceSnapshot = {
  enabled: boolean;
  minimumCellSize?: number;
  generatedAt?: string;
  widgets: AdminIntelligenceWidget[];
};
export function getAdminIntelligenceSnapshot(): Promise<AdminIntelligenceSnapshot>;
