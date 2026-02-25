# CLAUDE.md — WhatsApp → Jira Bridge

## Project Overview
Chrome Extension (Manifest V3) that injects into WhatsApp Web, lets users select messages (text/images/videos), and creates Jira tickets from them via the Jira Cloud REST API v3.

## Architecture
- **content/content.js** — Content script injected into WhatsApp Web. Handles message selection UI, FAB button, side panel, and ticket creation form. All UI is built with vanilla JS DOM manipulation (no framework).
- **content/content.css** — Styles for the injected UI. All classes prefixed with `wj-` to avoid conflicts with WhatsApp's DOM.
- **background.js** — Service worker handling all Jira API communication (create issue, upload attachments, search users, test connection). Uses Basic Auth (email + API token).
- **popup/** — Extension popup showing connection status and quick actions.
- **options/** — Settings page for Jira credentials and defaults.
- **api/openapi.yaml** — OpenAPI 3.1 spec documenting all Jira endpoints used.

## Key Technical Details

### WhatsApp Web DOM (as of Feb 2026)
- There are TWO elements with `id="main"` — an SVG `<mask>` and the chat DIV. Use `document.querySelectorAll('div#main')` and pick the largest.
- Messages are `[role="row"]` elements inside the chat container. NOT `[data-id]` directly.
- `data-id` attribute is on a **child** element inside each row, not the row itself.
- Reply messages have multiple `[data-testid="selectable-text"]` elements: the first with class `quoted-mention` is the quoted original, subsequent ones are the actual reply. Empty elements (emoji wrappers) must be skipped.
- `data-pre-plain-text` attribute contains sender and timestamp in format: `[2:17 pm, 23/02/2026] Sherif: `
- Simulated DOM events (mouseenter, contextmenu) do NOT trigger WhatsApp's React-based UI. Real browser automation is needed for hover-dependent features.

### CSS Naming
All injected CSS classes use `wj-` prefix (e.g., `wj-fab`, `wj-panel`, `wj-selectable-msg`).

### Jira Integration
- Uses Atlassian Document Format (ADF) for issue descriptions.
- Assignee field uses `accountId` (not email) — searched via `/user/assignable/search`.
- Attachments uploaded as multipart/form-data with `X-Atlassian-Token: no-check` header.

## Development
No build step required. Load as unpacked extension in Chrome:
1. `chrome://extensions` → Developer mode → Load unpacked → select this folder
2. Reload extension after code changes, then refresh WhatsApp Web tab

## Testing
Manual testing only. Open WhatsApp Web, enter selection mode via FAB, select messages, create ticket.
