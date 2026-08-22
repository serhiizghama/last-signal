import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';

export type NotificationDispatchStateDocument = HydratedDocument<NotificationDispatchState>;

// Singleton: exactly one document ever lives in this collection — modeled directly on
// `World`'s own singleton shape (`world.schema.ts`), right down to the "fixed `key` field
// carrying a unique index" convention, rather than inventing a second way to say "there is
// only ever one of these" in this codebase.
//
// What it's for: the global "is a `notificationDispatch` `GameEvent` currently pending"
// marker `NotificationDispatchStateService` uses to arm the dispatcher lazily instead of on
// an unconditional heartbeat — see that class's own comment for the full concurrency
// reasoning (why a singleton document rather than an indexed query, and what happens when
// two enqueues race for it).
@Schema({ collection: 'notification_dispatch_state' })
export class NotificationDispatchState {
  @Prop({ type: String, required: true, unique: true })
  key!: string;

  // The `_id` of the currently pending (`due` or `processing`) `notificationDispatch`
  // `GameEvent`, or `null` when none is pending (nothing enqueued since the last drain, or
  // the last drain emptied the outbox). `NotificationDispatchStateService` is the only
  // reader/writer.
  @Prop({ type: MongooseSchema.Types.ObjectId, default: null })
  pendingEventId!: Types.ObjectId | null;
}

export const NotificationDispatchStateSchema =
  SchemaFactory.createForClass(NotificationDispatchState);
