// The pure parts of the Bandeja and of a thread's line in a room: the keys, moving through the
// list, what the line says (and when it is honey), and when a busy room suggests threads.
import test from "node:test";
import assert from "node:assert/strict";
import { inboxKey, moveIn, SOURCE, FILTERS } from "../src/lib/inbox.js";
import { threadInfo, threadLabel } from "../src/lib/threadDigest.js";
import { suggestThreads, threadsMenuItem } from "../src/lib/botThreads.js";

const inList = { tagName: "DIV", closest: (sel) => (sel === ".bj-list" ? {} : null) };
const key = (k, extra = {}) => ({ key: k, target: inList, ...extra });

test("j/k move, Enter opens, e is «Hecho»; never while typing, with a modifier or in a menu", () => {
  assert.deepEqual(["j", "ArrowDown", "k", "ArrowUp", "Enter", "e"].map((k) => inboxKey(key(k))), ["next", "next", "prev", "prev", "open", "done"]);
  assert.equal(inboxKey(key("j", { target: { tagName: "TEXTAREA" } })), null);
  assert.equal(inboxKey(key("e", { target: { tagName: "INPUT" } })), null);
  assert.equal(inboxKey(key("e", { target: { isContentEditable: true } })), null);
  assert.equal(inboxKey(key("e", { ctrlKey: true })), null);
  assert.equal(inboxKey(key("E", { shiftKey: true })), null);
  assert.equal(inboxKey(key("x")), null);
  assert.equal(inboxKey(key("ArrowDown", { target: { tagName: "BUTTON", closest: () => null } })), null, "outside the list the arrows scroll");
  assert.equal(inboxKey(key("j", { target: { tagName: "BUTTON", closest: () => null } })), "next");
  const items = [{ key: "a" }, { key: "b" }, { key: "c" }];
  assert.deepEqual([moveIn(items, "a", 1), moveIn(items, "c", 1), moveIn(items, "a", -1), moveIn(items, "zz", 1), moveIn([], "a", 1)], ["b", "c", "a", "a", null]);
  assert.deepEqual(FILTERS.map((f) => f.label), ["Todo", "Te necesita", "Menciones", "Hilos"]);
  assert.equal(SOURCE.redline, "Línea roja");
});

test("a thread's line: who answered, how many, the final answer, what it delivered; honey only when it needs you", () => {
  const replies = [
    { id: "p", role: "assistant", botId: "atlas", kind: "plan", text: "Reparto" },
    { id: "a1", role: "assistant", botId: "vera", kind: "message", text: "Guion **listo**: tres partes." },
    { id: "d1", role: "assistant", botId: "vera", kind: "deliverable", artifactId: "art-1", text: "Guion" },
    { id: "x", role: "assistant", botId: "vera", kind: "progress", text: "Trabajando" },
    { id: "a2", role: "assistant", botId: "tomas", kind: "message", text: "Cifras de la beta: 1.240 usuarios.", peerId: "pp", at: "2026-12-01T10:00:00Z" },
  ];
  const info = threadInfo({ replies, steps: [], approvals: [], artifacts: [{ id: "art-1", title: "Guion del lanzamiento" }], peerCount: 2 });
  assert.equal(info.count, 5, "four sala rows plus one reply of a person (the other travelled copy is the same answer)");
  assert.deepEqual(info.botIds, ["atlas", "vera", "tomas"]);
  assert.deepEqual([info.preview, info.previewBot], ["Cifras de la beta: 1.240 usuarios.", "tomas"]);
  assert.deepEqual(info.deliverables, [{ id: "art-1", title: "Guion del lanzamiento" }]);
  assert.equal(info.needs, false);
  // A question waiting in the thread, and a bot still at work.
  const asking = threadInfo({ replies: [{ id: "q", role: "assistant", botId: "vera", kind: "question", approvalId: "ap-1" }], steps: [{ id: "s1", botId: "vera", status: "running" }], approvals: [{ id: "ap-1", status: "pending" }] });
  assert.deepEqual([asking.needs, asking.working], [true, ["vera"]]);
  const byStep = threadInfo({ steps: [{ id: "s2", botId: "nora", status: "waiting" }], approvals: [{ id: "ap-2", status: "pending", stepId: "s2" }] });
  assert.equal(byStep.needs, true, "an approval of a turn in the thread");
  assert.match(threadLabel(asking, (id) => ({ vera: "Vera" })[id]), /^Abrir el hilo: 1 respuesta\. te necesita$/);
  assert.match(threadLabel(info, (id) => id), /la última de tomas: Cifras[^.]*\.[^.]*\. entregó Guion del lanzamiento$/);
});

test("a busy room suggests threads once, only to whoever may turn them on", () => {
  const rows = [];
  for (let i = 0; i < 4; i++) {
    rows.push({ id: "u" + i, role: "user", kind: "message" });
    rows.push({ id: "a" + i, role: "assistant", botId: "vera", kind: "message" }, { id: "b" + i, role: "assistant", botId: "tomas", kind: "message" });
  }
  assert.equal(suggestThreads(rows, { mine: true }), true);
  assert.equal(suggestThreads(rows, { mine: true, on: true }), false);
  assert.equal(suggestThreads(rows, { mine: true, hint: "dismissed" }), false);
  assert.equal(suggestThreads(rows, { mine: false }), false, "with people, only the owner decides");
  assert.equal(suggestThreads(rows.filter((m) => m.botId !== "tomas"), { mine: true }), false, "one bot is not busy");
  const mine = threadsMenuItem({ on: false, mine: true, onToggle: () => {} });
  assert.deepEqual([mine.checked, typeof mine.onSelect, mine.disabled], [false, "function", undefined]);
  assert.equal(threadsMenuItem({ on: true, mine: false, owner: "Sergio" }).disabled, "Lo decide Sergio");
});
