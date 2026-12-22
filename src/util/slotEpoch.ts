type SlotEpochSchedule = {
  genesisTimestamp: number;
  secondsPerSlot: number;
  slotsPerEpoch: number;
};

type SlotEpoch = {
  slot: number;
  epoch: number;
};

const CHAIN_SLOT_EPOCH_SCHEDULES: Readonly<Record<number, SlotEpochSchedule>> = {
  1: { genesisTimestamp: 1_606_824_023, secondsPerSlot: 12, slotsPerEpoch: 32 },
};

export function deriveSlotEpoch(chainId: number, timestampSeconds: number): SlotEpoch | undefined {
  const schedule = CHAIN_SLOT_EPOCH_SCHEDULES[chainId];
  if (schedule === undefined) return undefined;
  if (!Number.isFinite(timestampSeconds)) return undefined;
  if (timestampSeconds < schedule.genesisTimestamp) return undefined;
  const slot = Math.floor((timestampSeconds - schedule.genesisTimestamp) / schedule.secondsPerSlot);
  const epoch = Math.floor(slot / schedule.slotsPerEpoch);
  return { slot, epoch };
}

export function deriveSlotEpochFromIso(
  chainId: number,
  isoTimestamp: string,
): SlotEpoch | undefined {
  const milliseconds = Date.parse(isoTimestamp);
  if (Number.isNaN(milliseconds)) return undefined;
  return deriveSlotEpoch(chainId, Math.floor(milliseconds / 1000));
}
