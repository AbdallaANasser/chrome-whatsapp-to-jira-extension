# WhatsApp → Jira Bridge

A Chrome extension that lets you select messages in WhatsApp Web and instantly create Jira tickets from them — with text, images, and video support. The created ticket ID is optionally sent back as a reply in the chat for easy tracking.

![Chrome Extension](https://img.shields.io/badge/Chrome-Extension-green?logo=googlechrome&logoColor=white)
![Manifest V3](https://img.shields.io/badge/Manifest-V3-blue)
![Jira Cloud](https://img.shields.io/badge/Jira-Cloud-blue?logo=jira&logoColor=white)

## Features

- **Message Selection** — Enter selection mode and click WhatsApp messages to select them (text, images, videos)
- **Smart Text Extraction** — Correctly extracts reply text vs. quoted text in reply messages
- **Jira Ticket Creation** — Creates tickets with ADF-formatted descriptions containing sender, timestamp, and message content
- **Assignee Search** — Search and assign Jira users directly from the ticket creation panel
- **Image Attachments** — Automatically uploads images from selected messages as Jira attachments
- **Auto-Reply** — Optionally sends the Jira ticket ID back into the WhatsApp chat
- **Configurable Defaults** — Set default project, issue type, labels, and more

## Installation

1. Clone this repository:
   ```bash
   git clone https://github.com/YOUR_USERNAME/chrome-whatsapp-to-jira-extension.git
   ```

2. Open Chrome and navigate to `chrome://extensions`

3. Enable **Developer mode** (top-right toggle)

4. Click **Load unpacked** and select the cloned folder

5. The extension icon appears in the toolbar — click it to see the status popup

## Setup

1. Click the extension icon → **Settings** (or right-click → Options)

2. Enter your Jira credentials:
   | Field | Description |
   |-------|-------------|
   | **Jira Domain** | `your-company.atlassian.net` |
   | **Email** | Your Atlassian account email |
   | **API Token** | [Generate one here](https://id.atlassian.com/manage-profile/security/api-tokens) |

3. Set your **default project key** (e.g. `PROJ`) and preferred issue type

4. Click **Save Settings** and use **Test Connection** to verify

## Usage

1. Open [WhatsApp Web](https://web.whatsapp.com) and go into a chat

2. Click the green **◆ FAB button** (bottom-right) to enter Selection Mode
   - A green banner appears: *"Selection Mode — Click messages to select"*

3. **Click messages** to select them — each gets a green highlight and numbered badge

4. Click the **◆ FAB** again to open the ticket creation panel

5. Fill in the ticket details:
   - **Summary** — auto-populated from the first selected message
   - **Project Key** — pre-filled from your default settings
   - **Issue Type** — Task, Bug, Story, or Epic
   - **Priority** — Highest to Lowest
   - **Assignee** — search by name or email
   - **Labels** — comma-separated, defaults to `whatsapp`

6. Click **Create Ticket** — the ticket is created and the ID is sent back to the chat

## Project Structure

```
├── manifest.json              # Chrome Extension Manifest V3
├── background.js              # Service worker — Jira API communication
├── content/
│   ├── content.js             # WhatsApp Web content script
│   └── content.css            # UI styles (dark theme)
├── popup/
│   ├── popup.html             # Extension popup
│   ├── popup.js               # Connection check
│   └── popup.css              # Popup styles
├── options/
│   ├── options.html           # Settings page
│   ├── options.js             # Save/load settings
│   └── options.css            # Settings styles
├── icons/                     # Extension icons (16/48/128px)
└── api/
    └── openapi.yaml           # OpenAPI 3.1 spec for Jira endpoints
```

## API Reference

The extension uses these Jira Cloud REST API v3 endpoints:

| Method | Endpoint | Purpose |
|--------|----------|---------|
| `GET` | `/rest/api/3/myself` | Test connection |
| `POST` | `/rest/api/3/issue` | Create issue |
| `POST` | `/rest/api/3/issue/{key}/attachments` | Upload attachments |
| `GET` | `/rest/api/3/project/search` | List projects |
| `GET` | `/rest/api/3/project/{key}` | Get project + issue types |
| `GET` | `/rest/api/3/priority` | List priorities |
| `GET` | `/rest/api/3/user/assignable/search` | Search assignable users |

Full OpenAPI spec: [`api/openapi.yaml`](api/openapi.yaml)

## Permissions

| Permission | Reason |
|------------|--------|
| `storage` | Save Jira credentials and settings |
| `activeTab` | Interact with the current WhatsApp Web tab |
| `scripting` | Inject content script into WhatsApp Web |
| `host_permissions: web.whatsapp.com` | Content script runs on WhatsApp Web |
| `host_permissions: *.atlassian.net` | API calls to your Jira instance |

## Security

- Jira credentials are stored locally via Chrome's `storage.sync` API
- API token is never sent to any server other than your own Jira instance
- All communication uses HTTPS
- No data leaves your browser except to your configured Jira domain

## Troubleshooting

**FAB button doesn't appear**
- Make sure you're on `web.whatsapp.com` with a chat open
- Try refreshing the page (the extension loads after WhatsApp initializes)

**Messages won't select**
- Reload the extension at `chrome://extensions` and refresh WhatsApp Web
- WhatsApp occasionally updates their DOM structure which may require selector updates

**Jira ticket creation fails**
- Verify credentials in Settings → Test Connection
- Ensure the project key exists and you have create permission
- Check the browser console for detailed error messages

## License

MIT
