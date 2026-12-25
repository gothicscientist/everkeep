import type { Billing } from '../billing/ring.js';
import type { Logger } from '../log.js';
import type { RingConnections } from '../ring/connections.js';
import type { ConnectionStore } from '../store/types.js';
import type { RingEvent } from './ringEvent.js';

export type DeviceEventHandler = (event: RingEvent) => Promise<void>;

export interface ProcessorDeps {
  connections: RingConnections;
  connectionStore: ConnectionStore;
  billing: Billing;
  logger: Logger;
  /** Motion and doorbell presses of linked accounts. Backup plugs in here. */
  onDeviceEvent?: DeviceEventHandler;
}

export function createRingEventProcessor(deps: ProcessorDeps) {
  return async function process(event: RingEvent): Promise<void> {
    const { accountId, type, timestamp } = event;

    if (type === 'app_integration_removed') {
      // Ring retries for about an hour: the customer can have linked again since.
      if (timestamp !== undefined && (await deps.connections.linkedAfter(accountId, timestamp))) {
        deps.logger.info('removal of an earlier link ignored');
        return;
      }
      // Tokens are already revoked, so nothing here may call Ring.
      await deps.connections.remove(accountId);
      return;
    }

    if (!(await deps.connectionStore.get(accountId))) {
      deps.logger.info('event for an account that is not linked', { type });
      return;
    }

    switch (type) {
      case 'subscription_activated':
      case 'subscription_deactivated':
        await deps.billing.onSubscriptionEvent(accountId, type, event.deviceIds);
        return;
      case 'motion_detected':
      case 'button_press':
        await deps.onDeviceEvent?.(event);
        return;
      default:
        deps.logger.info('event ignored', { type });
    }
  };
}
