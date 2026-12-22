type BlockNav = {
  prev: number | null;
  next: number | null;
  nextUnknown: boolean;
};

export function computeBlockNav(blockNumber: number, head: number | null): BlockNav {
  const prev = blockNumber > 0 ? blockNumber - 1 : null;

  if (head === null) {
    return { prev, next: blockNumber + 1, nextUnknown: true };
  }
  return {
    prev,
    next: blockNumber < head ? blockNumber + 1 : null,
    nextUnknown: false,
  };
}
