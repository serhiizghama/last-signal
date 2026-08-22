import type { OnModuleInit } from '@nestjs/common';
import { Inject, Module } from '@nestjs/common';

import { DatabaseModule } from '../database/database.module';
import { RealtimeModule } from '../realtime/realtime.module';
import { EventHandlerRegistry } from '../scheduler/event-handler.registry';
import { SchedulerModule } from '../scheduler/scheduler.module';
import { NotificationDispatchHandler } from './handlers/notification-dispatch.handler';
import { NotificationDispatchStateService } from './notification-dispatch-state.service';
import { NotificationsService } from './notifications.service';
import { InAppNotificationProvider } from './providers/in-app-notification.provider';
import { TelegramNotificationProvider } from './providers/telegram-notification.provider';

@Module({
  // DatabaseModule for `@InjectModel(Notification.name)`/`@InjectModel(Account.name)`/
  // `@InjectModel(NotificationDispatchState.name)`/`@InjectModel(GameEvent.name)` (Nest DI is
  // per-module — see `database.module.ts`'s own comment); RealtimeModule for
  // `RealtimeGateway`, `InAppNotificationProvider`'s one dependency; SchedulerModule for
  // `EventHandlerRegistry` + `EventSchedulerService`, the drain loop's own driving mechanism
  // (`NotificationDispatchHandler`'s class comment).
  imports: [DatabaseModule, RealtimeModule, SchedulerModule],
  providers: [
    NotificationsService,
    NotificationDispatchStateService,
    InAppNotificationProvider,
    TelegramNotificationProvider,
    NotificationDispatchHandler,
  ],
  // `MovementsModule` (the `incomingAttack` trigger) and `SettlementsModule`
  // (`buildComplete`/`trainingComplete`/`troopsStarving`) both import this module to inject
  // `NotificationsService` — a leaf feature module, like `GameConfigModule`/`AuthModule`,
  // with nothing of its own that could ever need to import either of them back.
  exports: [NotificationsService],
})
export class NotificationsModule implements OnModuleInit {
  constructor(
    @Inject(EventHandlerRegistry) private readonly registry: EventHandlerRegistry,
    @Inject(NotificationDispatchHandler)
    private readonly dispatchHandler: NotificationDispatchHandler,
  ) {}

  // Registers `notificationDispatch` with the shared scheduler registry (the pattern every
  // other feature module's `onModuleInit` already establishes — see `SettlementsModule`'s own
  // comment). Nothing is seeded here any more: the M3e.1 heartbeat-defect fix
  // (`NotificationDispatchStateService`) means a `notificationDispatch` event only ever needs
  // to exist once something is actually enqueued — a fresh/idle world correctly has none at
  // all, and seeding one unconditionally at every boot (this module's OWN former behaviour)
  // would be exactly the bug this fix closes, just triggered once per process start instead
  // of every 2 seconds forever. See `NotificationDispatchStateService.ensureScheduled` for how
  // the very first arming (including its own singleton document's first-ever write, with no
  // boot-time seed to rely on) is made race-safe instead.
  onModuleInit(): void {
    this.registry.register(this.dispatchHandler);
  }
}
