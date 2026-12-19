# Contributing

Issues and pull requests are welcome.

## Develop

```bash
git clone https://github.com/mumuo0x18/tabshelf.git
cd tabshelf
```

1. Open `chrome://extensions/`
2. Enable Developer mode
3. Load unpacked, select this folder

## Tests

Node.js 18+:

```bash
node --test tests/*.test.mjs
```

## Scope

Keep the extension single-purpose: stash, search, and restore tabs locally.

Please do not add accounts, cloud sync, content scripts, or extra permissions unless there is a strong reason and a design discussion first.
