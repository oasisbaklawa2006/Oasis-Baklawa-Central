export const BIN_STORES = [
  { code: "FINISHED_GOODS", label: "Ready goods (RGS)" },
  { code: "3PGS", label: "Third party (3PGS)" },
  { code: "PACKING_ASSEMBLY", label: "Packing & Assembly" },
  { code: "B2B_RAW", label: "Raw material" },
] as const;

export const STORAGE_CLASSES = [
  { value: "ambient", label: "Normal" },
  { value: "chilled", label: "Chilled" },
  { value: "frozen", label: "Frozen" },
  { value: "quarantine", label: "Quarantine" },
  { value: "damaged", label: "Damaged" },
  { value: "rejected", label: "Rejected" },
  { value: "return_to_vendor", label: "Return to vendor" },
] as const;

export interface Bin {
  id: string;
  zone_code: string;
  rack_code: string;
  shelf_code: string;
  bin_code: string;
  storage_class: string;
  active: boolean;
}

export interface Rack {
  key: string;
  zone: string;
  rack: string;
  bins: Bin[];
}

/** Bins arrive sorted by code, so racks and the bins in them keep that order. */
export function groupRacks(bins: Bin[]): Rack[] {
  const racks = new Map<string, Rack>();
  for (const bin of bins) {
    const key = `${bin.zone_code}/${bin.rack_code}`;
    const rack = racks.get(key) ?? { key, zone: bin.zone_code, rack: bin.rack_code, bins: [] };
    rack.bins.push(bin);
    racks.set(key, rack);
  }
  return [...racks.values()];
}

export const storageLabel = (value: string) => STORAGE_CLASSES.find((c) => c.value === value)?.label ?? value;
