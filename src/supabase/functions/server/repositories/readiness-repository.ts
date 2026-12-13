import * as kv from '../kv_store.tsx';

// Probe the store without writing any state. A missing key is a successful
// round trip. Let transport errors reach the existing readiness handler.
export async function probeStorage(): Promise<void> {
  await kv.get('__readiness_probe__');
}
