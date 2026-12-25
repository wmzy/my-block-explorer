type OpcodeLookup = (op: string) => string | null;

let zhOpcodeLookup: OpcodeLookup | null = null;

export function setLoadedOpcodeLookup(lookup: OpcodeLookup): void {
  zhOpcodeLookup = lookup;
}

export function getLoadedOpcodeLookup(): OpcodeLookup | null {
  return zhOpcodeLookup;
}
