import { Editor } from "@tiptap/core";
import Document from "@tiptap/extension-document";
import Paragraph from "@tiptap/extension-paragraph";
import Text from "@tiptap/extension-text";
import Bold from "@tiptap/extension-bold";
import HardBreak from "@tiptap/extension-hard-break";
import Collaboration from "@tiptap/extension-collaboration";
import CollaborationCaret from "@tiptap/extension-collaboration-caret";
import { HocuspocusProvider } from "@hocuspocus/provider";
import * as Y from "yjs";

const params = new URLSearchParams(location.search);
const doc = new Y.Doc();
const pending = new Map();
const completed = new Map();
let generation = 0;
let acknowledged = 0;
let editor;
let provider;

const state = {
  ready: false,
  status: "connecting",
  errors: [],
  failures: [],
  acknowledgements: [],
};
doc.on("update", (_update, origin) => {
  if (origin !== provider) generation += 1;
});

function send(barrier) {
  provider.flushPendingUpdates();
  provider.sendStateless(JSON.stringify(barrier));
}

provider = new HocuspocusProvider({
  url: params.get("ws"),
  name: params.get("note"),
  document: doc,
  token: params.get("viewer") ? "fixture-viewer" : "fixture-editor",
  flushDelay: 25,
  onStatus: ({ status }) => { state.status = status; },
  onAuthenticationFailed: ({ reason }) => { state.errors.push(reason); },
  onStateless: ({ payload }) => {
    const ack = JSON.parse(payload);
    const barrier = pending.get(ack.id);
    if (ack.type === "save-failed" && barrier) {
      state.failures.push(ack);
      return;
    }
    const previous = completed.get(ack.id);
    if (
      ack.type === "durable" &&
      previous &&
      previous.generation === ack.generation &&
      previous.revision === ack.revision
    ) {
      return;
    }
    if (ack.type !== "durable" || !barrier || ack.generation !== barrier.generation) {
      state.errors.push("Unexpected durable acknowledgement");
      return;
    }
    acknowledged = Math.max(acknowledged, ack.generation);
    completed.set(ack.id, ack);
    pending.delete(ack.id);
    state.acknowledgements.push(ack);
  },
  onSynced: ({ state: synced }) => {
    if (!synced) return;
    if (!editor) {
      editor = new Editor({
        element: document.getElementById("editor"),
        editable: !params.get("viewer"),
        enableContentCheck: true,
        extensions: [
          Document, Paragraph, Text, Bold, HardBreak,
          Collaboration.configure({
            document: doc,
            yUndoOptions: { captureTimeout: 0 },
          }),
          CollaborationCaret.configure({
            provider,
            user: {
              name: params.get("user"),
              color: params.get("user") === "Alice" ? "#d03b55" : "#2965cb",
            },
          }),
        ],
        onContentError: ({ error }) => { state.errors.push(error.message); },
      });
      state.ready = true;
    }
    for (const barrier of pending.values()) send({ ...barrier, dropAck: false });
  },
});

window.spike = {
  state,
  get html() { return editor.getHTML(); },
  get text() { return editor.getText(); },
  get generation() { return generation; },
  get acknowledged() { return acknowledged; },
  get saved() { return generation === acknowledged; },
  get unsynced() { return provider.unsyncedChanges; },
  get vector() { return Array.from(Y.encodeStateVector(doc)); },
  get pending() { return pending.size; },
  importHTML: (html) => editor.commands.setContent(html),
  append: (text) => editor.commands.insertContentAt(editor.state.doc.content.size - 1, text),
  prepend: (text) => editor.commands.insertContentAt(1, text),
  removePrefix: (length) => editor.commands.deleteRange({ from: 1, to: length + 1 }),
  bold: (from, to) => editor.chain().setTextSelection({ from, to }).setBold().run(),
  removeFirstCharacter: () => editor.commands.deleteRange({ from: 1, to: 2 }),
  undo: () => editor.commands.undo(),
  select: (position) => editor.chain().focus().setTextSelection(position).run(),
  selectEnd: () => editor.commands.focus("end"),
  caretPrefix() {
    const range = document.createRange();
    range.setStart(editor.view.dom, 0);
    range.setEndBefore(document.querySelector(".collaboration-carets__caret"));
    return range.toString();
  },
  save(dropAck = false) {
    const barrier = {
      type: "save-barrier", id: crypto.randomUUID(), generation, dropAck,
    };
    pending.set(barrier.id, barrier);
    send(barrier);
    return barrier.id;
  },
  retry(id) { send({ ...pending.get(id), dropAck: false }); },
  disconnect: () => provider.disconnect(),
  connect: () => provider.connect(),
};
