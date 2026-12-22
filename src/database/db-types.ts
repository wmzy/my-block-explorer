import { toIsoTimestamp } from '../util/dbTime';
import { customType } from 'drizzle-orm/pg-core';

export { integer, varchar, text, boolean } from 'drizzle-orm/pg-core';

export const bignum = customType<{
  data: bigint;
  driverData: string;
}>({
  dataType: () => 'BIGNUM',
  toDriver: (value: bigint) => value.toString(),
  fromDriver: (value: string) => BigInt(value),
});

export const uint256 = bignum;

export const timestamp = customType<{
  data: number;
  driverData: string | Date;
}>({
  dataType: () => 'TIMESTAMP_S',
  toDriver: (value: number) => new Date(value * 1000).toISOString(),
  fromDriver: (value: string | Date) =>
    value instanceof Date
      ? Math.floor(value.getTime() / 1000)
      : Math.floor(Date.parse(toIsoTimestamp(value) ?? '') / 1000),
});

export const address = customType<{
  data: `0x${string}`;
  driverData: string;
}>({
  dataType: () => `char(42)`,
});

export const txHash = customType<{
  data: `0x${string}`;
  driverData: string;
}>({
  dataType: () => `char(66)`,
});

export const blockHash = customType<{
  data: `0x${string}`;
  driverData: string;
}>({
  dataType: () => `char(66)`,
});

export const hash32 = customType<{
  data: `0x${string}`;
  driverData: string;
}>({
  dataType: () => 'char(66)',
});

export const hexData = customType<{
  data: `0x${string}`;
  driverData: string;
}>({
  dataType: () => 'text',
});

export const txType = customType<{
  data: number;
  driverData: number;
}>({
  dataType: () => 'integer',
});

export const txStatus = customType<{
  data: 0 | 1;
  driverData: number;
}>({
  dataType: () => 'integer',
});

export const datetime = customType<{
  data: Date;
  driverData: string | Date;
}>({
  dataType: () => 'TIMESTAMP_MS',
  toDriver: (value: Date) => value.toISOString(),
  fromDriver: (value: string | Date) =>
    value instanceof Date ? value : new Date(toIsoTimestamp(value) ?? Number.NaN),
});

export { pgTable as duckdbTable } from 'drizzle-orm/pg-core';

export { primaryKey, unique } from 'drizzle-orm/pg-core';
