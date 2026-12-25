/** What the first screen says about each camera. */
import type { Billing } from '../billing/ring.js';
import type { RingClient } from '../ring/client.js';
import type { RingConnections } from '../ring/connections.js';

export interface Camera {
  id: string;
  name: string;
  inPlan: boolean;
  /** Undefined when Ring did not tell us. */
  encrypted?: boolean;
}

export interface CameraDeps {
  client: RingClient;
  connections: RingConnections;
  billing: Billing;
}

export async function listCameras(
  { client, connections, billing }: CameraDeps,
  accountId: string,
): Promise<Camera[]> {
  // The customer has often just paid: do not rely on the webhook having arrived.
  await billing.reconcile(accountId);
  const devices = await connections.withAuth(accountId, (auth) => client.listDevices(auth));
  return Promise.all(
    devices.map(async ({ id, name, locationId }) => ({
      id,
      name,
      inPlan: await billing.isEntitled(accountId, { deviceId: id, locationId }),
      encrypted: await connections
        .withAuth(accountId, (auth) => client.isVideoEncrypted(auth, id))
        .catch(() => undefined),
    })),
  );
}
