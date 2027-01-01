/**
 * The whole address of a request, for a guard that runs inside a router of its own.
 *
 * `lazy` hands a request on with the mount cut off: `/make-server-91ed8379/tasks/all`
 * reaches the tasks router as `/all`. A guard that asks where the request was going needs
 * both parts. They are put together from what the router itself matches on, so the guard
 * and the router cannot read an address differently, and the mount is kept beside the
 * request, where no caller can write it.
 */
import type { Context } from 'npm:hono';

const mounts = new WeakMap<Request, string>();

export function noteMount(request: Request, mount: string): void {
  mounts.set(request, mount);
}

export function wholeAddress(c: Context): string {
  return (mounts.get(c.req.raw) ?? '') + c.req.path;
}
