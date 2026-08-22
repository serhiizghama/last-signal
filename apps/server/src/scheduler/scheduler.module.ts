import type { OnModuleInit } from '@nestjs/common';
import { Inject, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';

import { DatabaseModule } from '../database/database.module';
import type { GameEventDocument } from '../schemas/event.schema';
import { GameEvent } from '../schemas/event.schema';
import { EventHandlerRegistry } from './event-handler.registry';
import { EventSchedulerService } from './event-scheduler.service';
import { EventPruneHandler } from './handlers/event-prune.handler';
import { EVENT_PRUNE_EVENT_TYPE } from './scheduler.constants';
import { SchedulerService } from './scheduler.service';

@Module({
  // DatabaseModule for `@InjectModel(GameEvent.name)` / `@InjectConnection()`
  // (Nest DI is per-module, so this needs its own import even though
  // AppModule already imports DatabaseModule too — see the comment in
  // database.module.ts). ConfigModule is global already, imported here only
  // for clarity at the call site.
  imports: [ConfigModule, DatabaseModule],
  providers: [EventHandlerRegistry, EventSchedulerService, SchedulerService, EventPruneHandler],
  // `EventHandlerRegistry` so feature modules can register handlers, and
  // `EventSchedulerService` so they can enqueue events — both are the
  // surface later steps (buildComplete, ...) plug into.
  exports: [EventHandlerRegistry, EventSchedulerService],
})
export class SchedulerModule implements OnModuleInit {
  constructor(
    @Inject(EventHandlerRegistry) private readonly registry: EventHandlerRegistry,
    @Inject(EventPruneHandler) private readonly pruneHandler: EventPruneHandler,
    @Inject(EventSchedulerService) private readonly eventScheduler: EventSchedulerService,
    @InjectModel(GameEvent.name) private readonly eventModel: Model<GameEventDocument>,
  ) {}

  // Registers `EventPruneHandler` and seeds its very first tick on a cold boot — this module
  // owns that handler outright (it prunes `events` itself, not any one feature's data), so
  // unlike every feature module's own `onModuleInit` (which registers a handler someone else
  // owns), this is the one place a housekeeping handler with no natural feature owner can
  // self-register. `eventPrune` is a genuine always-on heartbeat by design (see that class's
  // own comment for why it doesn't get the lazy-scheduling treatment
  // `NotificationDispatchHandler` does), so — unlike that handler's own bootstrap, which this
  // milestone deliberately removed — seeding one unconditionally here for the whole lifetime
  // of the process is correct, not the bug being fixed elsewhere in this same milestone.
  // "Does one already exist" is still checked first (mirrors `WorldService.bootstrap`'s own
  // idempotent-seed shape) so restarting the process never piles up a second heartbeat
  // alongside the one still ticking.
  async onModuleInit(): Promise<void> {
    this.registry.register(this.pruneHandler);

    const existing = await this.eventModel.findOne({
      type: EVENT_PRUNE_EVENT_TYPE,
      status: { $in: ['due', 'processing'] },
    });
    if (!existing) {
      await this.eventScheduler.scheduleEvent({
        type: EVENT_PRUNE_EVENT_TYPE,
        dueAt: Date.now(),
        payload: {},
      });
    }
  }
}
