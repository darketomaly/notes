# Goal

When collaborators are logged in at the same time, they can see who's online and who's not, are able to collaborate on the same note document at the same time, and are able to see each other's mouses.

The implementation will be split into multiple phases. Each phase having multiple prompts.

On each prompt done, please briefly write the progress on # Progress output, so AI agents can continue previous work without problems.

Edit this document's plan during the phase 1. And on phase 2 and 3 just write on the output.

# Phase 1/3: Plan

We need to define what we want to be live synced. This way the optimization phase and the live sync phase don't do things that are going to have to be rewritten.

We also need to define what the user will see, UX wise, like each other's cursors, a green circle around their profile pictures, etc.

| Data | Intended behavior |
| --- | --- |
| Note text and formatting | Durable, live updates; simultaneous typing must merge without replacing the whole note |
| Item creation/deletion, position and size | Durable, shared changes; define conflicts such as moving an item while another user deletes it |
| Groups and organizers | Shared titles, backgrounds, membership, ordering and hierarchy |
| Connections | Shared creation/deletion; removing an item must handle dependent connections consistently |
| Images | Shared asset references and dimensions—not repeatedly transmitted image bytes |
| Sharing permissions | Server-authoritative; changes update collaborator lists and enforce revocation |
| Online status, cursors, carets and drag previews | Ephemeral presence; expires after disconnect |
| Camera, open board, local selection and open menus | Independent per user/tab; navigation must not move another person’s view |
| Undo/redo | Normally reverses the current user’s changes without undoing other collaborators’ work |

The document must also define **cross-board moves, reconnect behavior, unsaved edits, concurrent conflicts, and what “saved” means**. Listing fields alone isn’t enough.

**One important caveat:** evaluate the rich-text collaboration engine during this design stage, before committing to storage/API changes.

# Phase 2/3: Optimization

- You can hit a rate limit sometimes on the tab syncing. It's s only a symptom, and not the root of the problem. The problem is that syncing/auto-save is too expensive, and it's going to worsen the more notes there are on a document.
- Separate view/navigation state from shared content.
- Cache collaborator lists with explicit invalidation.
- Remove full-document parsing from collaborator queries.
- Avoid rebuilding the board index for unrelated edits.
- Move uploaded images into asset storage.
- Establish an update path that can change individual items without rebuilding the board.

# Phase 3/3 : Live sync implementation

Given our requirements, need to plan how we will do this. Use libraries, plugins or frameworks that actually make sense, if needed.

# Progress output