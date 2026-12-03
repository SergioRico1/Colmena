// «Los bots contestan en un hilo»: in a busy room with several bots, their answers bury what the
// people wrote. With this setting on, a bot's answer to a message goes into that message's
// thread, and the room keeps one compact line under the message (src/components/room/ThreadDigest.jsx).
//
// Where it lives
//   - A private room: `rooms.botThreads` (and `missions.botThreads` on a sala made with it).
//   - A room with people: the owner's word, in the signed roster of its group (`botThreads`). An
//     extra field: an older Colmena verifies the roster with it and ignores it. A roster without
//     it (an owner whose Colmena does not know it) reads as off. Only the owner changes it, as
//     the room's name; it travels with the next roster version.
//   - New rooms start with it on (Rooms#create, Runtime#create through `newRoomThreads`,
//     Peers#createGroup, a team's «general»); rooms made before keep today's behaviour until
//     someone turns it on. Busy rooms suggest it once (src/lib/botThreads.js).
//
// The routing rules (Runtime#deliverTurn, decided once for every way a turn starts)
//   1. A person's message (yours, or another person's request to one of your bots) is the topic:
//      it stays in the room, and the turns that answer it write in its thread — the plan, the
//      progress, questions, deliverables, hand-offs between bots, the synthesis and your answers
//      to its cards (`inThread`: drawn there, never read by the bots as a thread reply).
//   2. A message already in a thread is answered in that thread, as before.
//   3. What nobody asked for starts its own topic in the room: a routine's or a trigger's
//      message, a bot's scheduled follow-up, a watch note, the weekly round. Replies to those
//      go into their thread like any other.
//   4. Several messages before the bot gets to them become one turn, answered in the thread of
//      the first one.
//   5. «Para» stops the work from the room; a plan's change request and a stalled turn resumed
//      from the room go on where they were.
//   6. A chat with one bot, an incognito chat and a routine's own room never use threads.
// What waits for you never hides in a thread: approvals stay pinned over the composer, a
// question in a thread is also in the band at the top of the room, the thread's line in the
// room turns honey, and all of it is in the Bandeja (server/inbox.mjs).
//
// Across the mailbox: your bot's final answer travels with `thread` = the asking message's id
// (and `replyTo`, as always). A Colmena that knows threads shows it in that thread; one from
// before threads shows it as a message that answers its parent. Plans, progress and questions
// never travel (docs/PEOPLE.md).

/**
 * The thread a turn writes in, or null: `thread`, where the message was written; `person`,
 * whether a person wrote it (not a routine); `on`, the room's setting; `messageId`, the message.
 */
export function threadFor({ thread = null, person = false, on = false, messageId = null } = {}) {
  if (thread) return { root: thread, opened: false };
  if (person && on && messageId) return { root: messageId, opened: true };
  return { root: null, opened: false };
}
