# themissingpieces

todo feature list:
- chat
- voice chat
- sounds for everything
- animations

## Source layout

- `src/index.ts` wires page events and coordinates lobby state.
- `src/firebase.ts` initializes Firebase services.
- `src/room-types.ts` defines room models and validates database records.
- `src/room-host-manager.ts` manages hosted rooms and PeerJS host connections.
- `src/room-cards.ts` renders the lobby room cards.
- `src/peer-room-utils.ts` contains shared PeerJS connection helpers.
- `src/notifications.ts` and `src/room-name-preferences.ts` handle status messages and saved room names.

Run `npm run build` to bundle the entry point to `dist/index.js`.
