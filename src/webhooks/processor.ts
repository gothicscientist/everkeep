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
  /** A camera went online or offline, or was added or removed. */
  onCameraChange: DeviceEventHandler;
}

export function createRingEventProcessor(deps: ProcessorDeps) {
  return async function process(event: RingEvent): Promise<void> {
    const { accountId, type, timestamp } = event;

    if (type === 'app_integration_removed') {
      // Tokens are already revoked, so nothing here may call Ring.
      await deps.connections.remove(accountId, timestamp);
      return;
    }

    const link = await deps.connectionStore.get(accountId);
    if (!link || (timestamp !== undefined && timestamp < link.confirmedAt)) {
      deps.logger.info('event for an account that is not linked', { type });
      if (type === 'subscription_activated' || type === 'subscription_deactivated') {
        await deps.billing.onEarlySubscriptionEvent(accountId, type, event.deviceIds, timestamp);
      }
      return;
    }

    switch (type) {
      case 'subscription_activated':
      case 'subscription_deactivated':
        await deps.billing.onSubscriptionEvent(
          accountId,
          type,
          event.deviceIds,
          timestamp,
          event.subscriptionId,
        );
        return;
      case 'motion_detected':
      case 'button_press':
        await deps.onDeviceEvent?.(event);
        return;
      case 'device_online':
      case 'device_offline':
      case 'device_added':
      case 'device_removed':
        await deps.onCameraChange(event);
        return;
      default:
        deps.logger.info('event ignored', { type });
    }
  };
}
