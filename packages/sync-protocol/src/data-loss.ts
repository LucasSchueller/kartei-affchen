import type { HelloRequest } from './messages.js';

/** Server-side facts needed to judge a `hello`. */
export interface DataLossServerView {
  instanceId: string;
  /** `sync_device.high_water` of this device, or null if no row exists. */
  deviceHighWater: number | null;
}

/**
 * Hello status per ADR 0017 section 9: `dataLoss` if the device knows another
 * instance or is ahead of the server's high-water mark; `newDevice` if the
 * device is unknown and has cursor 0.
 */
export function detectDataLoss(
  req: Pick<HelloRequest, 'cursor' | 'lastPushSeq' | 'instanceId'>,
  server: DataLossServerView,
): 'ok' | 'dataLoss' | 'newDevice' {
  if (req.instanceId !== null && req.instanceId.toLowerCase() !== server.instanceId.toLowerCase()) {
    return 'dataLoss';
  }
  if (Math.max(req.cursor, req.lastPushSeq) > (server.deviceHighWater ?? 0)) return 'dataLoss';
  if (server.deviceHighWater === null && req.cursor === 0) return 'newDevice';
  return 'ok';
}
