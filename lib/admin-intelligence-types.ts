export type AdminIntelligenceCell = {
  key?: string;
  label: string;
  value: number | null;
  suppressed: boolean;
};
export type AdminIntelligenceWidget = {
  id: string;
  title: string;
  description: string;
  available: boolean;
  cells: AdminIntelligenceCell[];
  truncated: boolean;
  reason?: string;
};
export type AdminIntelligenceSnapshot = {
  enabled: boolean;
  minimumCellSize?: number;
  generatedAt?: string;
  widgets: AdminIntelligenceWidget[];
};
