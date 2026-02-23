/**
 * WhatsApp → Jira Bridge — Content Script
 * Injected into WhatsApp Web to enable message selection and Jira ticket creation.
 */

(function () {
  'use strict';

  // ─── State ───────────────────────────────────────────────────────────────

  const state = {
    selectionMode: false,
    selectedMessages: [],
    panelVisible: false,
    panelView: 'form', // 'form' | 'loading' | 'success'
    createdTicket: null,
  };

  // ─── SVG Icons ───────────────────────────────────────────────────────────

  const ICONS = {
    jira: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2L2 12l10 10 10-10L12 2z"/><path d="M12 8v8"/><path d="M8 12h8"/></svg>`,
    close: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`,
    check: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`,
    send: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>`,
    copy: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/></svg>`,
    image: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>`,
    video: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2" ry="2"/></svg>`,
    trash: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>`,
    link: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 007.54.54l3-3a5 5 0 00-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 00-7.54-.54l-3 3a5 5 0 007.07 7.07l1.71-1.71"/></svg>`,
  };

  // ─── DOM Utilities ───────────────────────────────────────────────────────

  function el(tag, attrs = {}, children = []) {
    const elem = document.createElement(tag);
    for (const [key, val] of Object.entries(attrs)) {
      if (key === 'class') elem.className = val;
      else if (key === 'html') elem.innerHTML = val;
      else if (key === 'text') elem.textContent = val;
      else if (key.startsWith('on')) elem.addEventListener(key.slice(2).toLowerCase(), val);
      else elem.setAttribute(key, val);
    }
    for (const child of children) {
      if (typeof child === 'string') elem.appendChild(document.createTextNode(child));
      else if (child) elem.appendChild(child);
    }
    return elem;
  }

  // ─── WhatsApp DOM Helpers ────────────────────────────────────────────────

  /**
   * WhatsApp Web has TWO elements with id="main" — an SVG <mask> and the actual
   * chat DIV. We must select the DIV version specifically.
   */
  function getMainContainer() {
    const mains = document.querySelectorAll('div#main');
    // Return the largest one (the chat container)
    let best = null;
    for (const m of mains) {
      if (!best || m.innerHTML.length > best.innerHTML.length) best = m;
    }
    return best;
  }

  /**
   * Messages live inside role="row" elements within the chat container.
   * The data-id attribute is on a child element, not the row itself.
   */
  function getMessageRows() {
    const main = getMainContainer();
    if (!main) return [];
    return [...main.querySelectorAll('[role="row"]')];
  }

  const WA_SELECTORS = {
    messageText: '[data-testid="selectable-text"], .selectable-text, span[dir="auto"]',
    messageSender: 'span[data-testid="author"]',
    messageTime: 'span[data-testid="msg-time"]',
    messageImage: 'img[src*="blob:"], img[src*="media"]',
    messageVideo: 'video, [data-testid="media-url-provider"]',
    messageDataId: '[data-id]',
    chatInput: '[data-testid="conversation-compose-box-input"], div[contenteditable="true"][data-tab="10"]',
    sendButton: '[data-testid="send"], button[aria-label="Send"]',
  };

  // ─── Message Extraction ──────────────────────────────────────────────────

  function extractMessageData(msgElement) {
    // data-id is on a child element inside the role="row"
    const dataIdEl = msgElement.querySelector(WA_SELECTORS.messageDataId);
    const dataId = dataIdEl ? dataIdEl.getAttribute('data-id') : '';
    const isOutgoing = dataId.includes('true_');

    // Sender — try data-pre-plain-text first (has "[time] Sender: " format)
    let sender = '';
    const prePlain = msgElement.querySelector('[data-pre-plain-text]');
    if (prePlain) {
      const raw = prePlain.getAttribute('data-pre-plain-text') || '';
      // Format: "[2:17 pm, 23/02/2026] Sherif: "
      const match = raw.match(/\]\s*(.+?):\s*$/);
      if (match) sender = match[1].trim();
    }
    if (!sender) {
      const senderEl = msgElement.querySelector(WA_SELECTORS.messageSender);
      sender = senderEl ? senderEl.textContent.trim() : (isOutgoing ? 'You' : 'Contact');
    }

    // Timestamp
    const timeEl = msgElement.querySelector(WA_SELECTORS.messageTime);
    const timestamp = timeEl ? timeEl.textContent.trim() : new Date().toLocaleTimeString();

    // Text content — get the actual reply/message text, NOT the quoted original
    let text = '';
    let quotedText = '';
    const allSelectable = msgElement.querySelectorAll('[data-testid="selectable-text"]');
    if (allSelectable.length > 1) {
      // This is a reply message — the quoted text comes first (has class "quoted-mention"
      // or is inside a role="button" quote container), the actual reply is the last one
      for (const sel of allSelectable) {
        const content = sel.textContent.trim();
        if (!content) continue; // skip empty elements (e.g. standalone emoji wrappers)
        const isQuoted = sel.classList.contains('quoted-mention');
        if (isQuoted) {
          quotedText = content;
        } else {
          text = content;
        }
      }
      // If all were marked as quoted (edge case), use the last one as the reply
      if (!text && allSelectable.length > 0) {
        text = allSelectable[allSelectable.length - 1].textContent.trim();
      }
    } else if (allSelectable.length === 1) {
      text = allSelectable[0].textContent.trim();
    } else {
      // Fallback: find span[dir="auto"] that has actual message text (not timestamps, not sender names)
      const spans = msgElement.querySelectorAll('span[dir="auto"]');
      for (const span of spans) {
        const t = span.textContent.trim();
        if (t && t !== sender && t !== timestamp && t.length > 2) {
          text = t;
          break;
        }
      }
    }

    // Media detection
    const imageEl = msgElement.querySelector(WA_SELECTORS.messageImage);
    const videoEl = msgElement.querySelector(WA_SELECTORS.messageVideo);

    // Try to capture image data
    let imageData = null;
    if (imageEl && imageEl.src) {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = imageEl.naturalWidth || imageEl.width;
        canvas.height = imageEl.naturalHeight || imageEl.height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(imageEl, 0, 0);
        imageData = canvas.toDataURL('image/png');
      } catch (e) {
        console.log('[WJ Bridge] Could not capture image:', e.message);
      }
    }

    return {
      id: dataId || `wj-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      sender,
      timestamp,
      text,
      quotedText,
      hasImage: !!imageEl,
      hasVideo: !!videoEl,
      imageData,
      element: msgElement,
    };
  }

  // ─── Toast System ────────────────────────────────────────────────────────

  let toastContainer;

  function showToast(message, type = 'info') {
    if (!toastContainer) {
      toastContainer = el('div', { class: 'wj-toast-container' });
      document.body.appendChild(toastContainer);
    }

    const colors = {
      info: 'var(--wj-accent-blue)',
      success: 'var(--wj-accent-green)',
      error: 'var(--wj-accent-red)',
    };

    const toast = el('div', { class: 'wj-toast' }, [
      el('span', {
        class: 'wj-toast-icon',
        html: type === 'success' ? ICONS.check : type === 'error' ? ICONS.close : ICONS.jira,
        style: `color: ${colors[type]}`,
      }),
      el('span', { text: message }),
    ]);

    toastContainer.appendChild(toast);
    setTimeout(() => {
      toast.classList.add('wj-toast-out');
      setTimeout(() => toast.remove(), 200);
    }, 3000);
  }

  // ─── Selection Mode ──────────────────────────────────────────────────────

  function enableSelectionMode() {
    state.selectionMode = true;
    state.selectedMessages = [];
    updateFAB();
    addSelectionUI();
    showToast('Click messages to select them', 'info');
  }

  function disableSelectionMode() {
    state.selectionMode = false;
    state.selectedMessages = [];
    updateFAB();
    removeSelectionUI();
  }

  function addSelectionUI() {
    // Add selection banner
    const banner = el('div', { class: 'wj-selection-banner', id: 'wj-selection-banner' }, [
      el('span', { class: 'wj-pulse-dot' }),
      el('span', { text: 'Selection Mode — Click messages to select' }),
    ]);
    document.body.appendChild(banner);

    // Add scan line
    const bar = el('div', { class: 'wj-selection-bar', id: 'wj-selection-bar' });
    document.body.appendChild(bar);

    // Make messages selectable
    attachMessageListeners();
  }

  function removeSelectionUI() {
    document.getElementById('wj-selection-banner')?.remove();
    document.getElementById('wj-selection-bar')?.remove();

    // Remove all selection classes and checkboxes
    document.querySelectorAll('.wj-selectable-msg').forEach((el) => {
      el.classList.remove('wj-selectable-msg', 'wj-selected');
      el.querySelector('.wj-msg-checkbox')?.remove();
      el.querySelector('.wj-msg-order')?.remove();
    });
  }

  function attachMessageListeners() {
    const main = getMainContainer();
    if (!main) {
      showToast('Open a chat first', 'error');
      return;
    }

    const messages = main.querySelectorAll('[role="row"]');
    messages.forEach((msg) => {
      if (msg.classList.contains('wj-selectable-msg')) return;
      // Skip rows that don't look like actual messages (e.g. date separators)
      // Real messages contain either text content, images, or have a data-id child
      const hasContent = msg.querySelector('[data-id]') || msg.querySelector('img') || msg.querySelector('video');
      if (!hasContent) return;

      msg.classList.add('wj-selectable-msg');

      // Add checkbox overlay
      const checkbox = el('div', { class: 'wj-msg-checkbox', html: ICONS.check });
      msg.style.position = 'relative';
      msg.appendChild(checkbox);

      // Click handler — use a click listener that doesn't block WhatsApp's events completely
      msg.addEventListener('click', (e) => {
        if (!state.selectionMode) return;
        // Only intercept if we're in selection mode
        e.preventDefault();
        e.stopImmediatePropagation();
        toggleMessageSelection(msg);
      });
    });
  }

  function toggleMessageSelection(msgElement) {
    // data-id is on a child element, not the row itself
    const dataIdEl = msgElement.querySelector('[data-id]');
    const dataId = dataIdEl ? dataIdEl.getAttribute('data-id') : null;
    const idx = state.selectedMessages.findIndex((m) => m.id === dataId || m.element === msgElement);

    if (idx >= 0) {
      state.selectedMessages.splice(idx, 1);
      msgElement.classList.remove('wj-selected');
      msgElement.querySelector('.wj-msg-order')?.remove();
    } else {
      const data = extractMessageData(msgElement);
      state.selectedMessages.push(data);
      msgElement.classList.add('wj-selected');

      // Add order number
      const order = el('div', {
        class: 'wj-msg-order',
        text: String(state.selectedMessages.length),
      });
      msgElement.appendChild(order);
    }

    // Re-number all selected messages
    renumberSelectedMessages();
    updateFAB();
    updateBanner();
  }

  function renumberSelectedMessages() {
    state.selectedMessages.forEach((msg, i) => {
      const el = msg.element;
      if (el) {
        const orderEl = el.querySelector('.wj-msg-order');
        if (orderEl) orderEl.textContent = String(i + 1);
      }
    });
  }

  function updateBanner() {
    const banner = document.getElementById('wj-selection-banner');
    if (!banner) return;
    const count = state.selectedMessages.length;
    const textEl = banner.querySelector('span:last-child');
    if (textEl) {
      textEl.textContent = count > 0
        ? `${count} message${count > 1 ? 's' : ''} selected — Click FAB to create ticket`
        : 'Selection Mode — Click messages to select';
    }
  }

  // ─── FAB ─────────────────────────────────────────────────────────────────

  let fabElement;

  function createFAB() {
    fabElement = el('button', {
      class: 'wj-fab',
      html: ICONS.jira,
      title: 'WhatsApp → Jira Bridge',
      onClick: handleFABClick,
    });
    document.body.appendChild(fabElement);
  }

  function updateFAB() {
    if (!fabElement) return;

    // Toggle active state
    fabElement.classList.toggle('wj-active', state.selectionMode);

    // Update badge
    const existingBadge = fabElement.querySelector('.wj-fab-badge');
    if (existingBadge) existingBadge.remove();

    if (state.selectionMode && state.selectedMessages.length > 0) {
      const badge = el('span', {
        class: 'wj-fab-badge',
        text: String(state.selectedMessages.length),
      });
      fabElement.appendChild(badge);
    }
  }

  function handleFABClick() {
    if (!state.selectionMode) {
      // Enter selection mode
      enableSelectionMode();
    } else if (state.selectedMessages.length > 0) {
      // Open panel with selected messages
      openPanel();
    } else {
      // Exit selection mode
      disableSelectionMode();
    }
  }

  // ─── Panel ───────────────────────────────────────────────────────────────

  let panelOverlay, panelElement;

  function openPanel() {
    state.panelVisible = true;
    state.panelView = 'form';
    renderPanel();
  }

  function closePanel() {
    state.panelVisible = false;
    if (panelOverlay) panelOverlay.classList.remove('wj-visible');
    if (panelElement) panelElement.classList.remove('wj-visible');
    setTimeout(() => {
      panelOverlay?.remove();
      panelElement?.remove();
      panelOverlay = null;
      panelElement = null;
    }, 300);
  }

  function renderPanel() {
    // Remove existing
    panelOverlay?.remove();
    panelElement?.remove();

    // Overlay
    panelOverlay = el('div', {
      class: 'wj-panel-overlay',
      onClick: closePanel,
    });
    document.body.appendChild(panelOverlay);

    // Panel
    panelElement = el('div', { class: 'wj-panel' });
    document.body.appendChild(panelElement);

    if (state.panelView === 'form') renderFormView();
    else if (state.panelView === 'loading') renderLoadingView();
    else if (state.panelView === 'success') renderSuccessView();

    // Animate in
    requestAnimationFrame(() => {
      panelOverlay.classList.add('wj-visible');
      panelElement.classList.add('wj-visible');
    });
  }

  function renderFormView() {
    // Header
    const header = el('div', { class: 'wj-panel-header' }, [
      el('div', { class: 'wj-panel-header-icon', html: ICONS.jira }),
      el('div', {}, [
        el('div', { class: 'wj-panel-title', text: 'Create Jira Ticket' }),
        el('div', { class: 'wj-panel-subtitle', text: `${state.selectedMessages.length} messages selected` }),
      ]),
      el('button', { class: 'wj-panel-close', html: ICONS.close, onClick: closePanel }),
    ]);

    // Body
    const body = el('div', { class: 'wj-panel-body' });

    // Selected messages preview
    const dividerMsgs = createDivider('Selected Messages');
    body.appendChild(dividerMsgs);

    const msgList = el('div', { class: 'wj-msg-preview-list' });
    state.selectedMessages.forEach((msg, idx) => {
      const preview = createMessagePreview(msg, idx);
      msgList.appendChild(preview);
    });
    body.appendChild(msgList);

    // Ticket form
    const dividerTicket = createDivider('Ticket Details');
    body.appendChild(dividerTicket);

    // Auto-generate summary from first message
    const autoSummary = state.selectedMessages[0]?.text?.slice(0, 100) || 'WhatsApp conversation issue';

    // Summary
    const summaryGroup = createFormGroup('Summary', 'input', 'wj-summary', {
      value: autoSummary,
      placeholder: 'Brief description of the issue...',
    });
    body.appendChild(summaryGroup);

    // Project Key
    const projectGroup = createFormGroup('Project Key', 'input', 'wj-project', {
      placeholder: 'e.g. PROJ',
    });
    body.appendChild(projectGroup);

    // Load saved project key
    chrome.storage.sync.get(['jiraDefaultProject'], (data) => {
      const projInput = document.getElementById('wj-project');
      if (projInput && data.jiraDefaultProject) {
        projInput.value = data.jiraDefaultProject;
      }
    });

    // Issue Type
    const issueTypeGroup = createFormGroup('Issue Type', 'select', 'wj-issuetype', {}, [
      { value: 'Task', text: 'Task' },
      { value: 'Bug', text: 'Bug' },
      { value: 'Story', text: 'Story' },
      { value: 'Epic', text: 'Epic' },
    ]);
    body.appendChild(issueTypeGroup);

    // Priority
    const priorityGroup = createFormGroup('Priority', 'select', 'wj-priority', {}, [
      { value: 'Medium', text: 'Medium' },
      { value: 'High', text: 'High' },
      { value: 'Highest', text: 'Highest' },
      { value: 'Low', text: 'Low' },
      { value: 'Lowest', text: 'Lowest' },
    ]);
    body.appendChild(priorityGroup);

    // Assignee (searchable)
    const assigneeGroup = el('div', { class: 'wj-form-group' }, [
      el('label', { class: 'wj-form-label', for: 'wj-assignee', text: 'Assignee' }),
    ]);
    const assigneeWrapper = el('div', { style: 'position: relative;' });
    const assigneeInput = el('input', {
      class: 'wj-form-input',
      type: 'text',
      id: 'wj-assignee',
      placeholder: 'Search by name or email...',
      autocomplete: 'off',
    });
    const assigneeDropdown = el('div', {
      id: 'wj-assignee-dropdown',
      style: `
        position: absolute; top: 100%; left: 0; right: 0; z-index: 10;
        max-height: 180px; overflow-y: auto;
        background: var(--wj-bg-secondary); border: 1px solid var(--wj-border);
        border-radius: var(--wj-radius-sm); margin-top: 4px;
        box-shadow: var(--wj-shadow-md); display: none;
      `,
    });
    // Hidden field to store selected accountId
    const assigneeHidden = el('input', { type: 'hidden', id: 'wj-assignee-id' });

    let searchTimeout = null;
    assigneeInput.addEventListener('input', () => {
      clearTimeout(searchTimeout);
      const query = assigneeInput.value.trim();
      if (query.length < 2) {
        assigneeDropdown.style.display = 'none';
        assigneeHidden.value = '';
        return;
      }
      searchTimeout = setTimeout(async () => {
        const projectKey = document.getElementById('wj-project')?.value?.trim();
        try {
          const response = await chrome.runtime.sendMessage({
            action: projectKey ? 'GET_ASSIGNABLE_USERS' : 'SEARCH_USERS',
            projectKey: projectKey || undefined,
            query,
          });
          if (response?.success && response.data) {
            renderAssigneeDropdown(response.data, assigneeDropdown, assigneeInput, assigneeHidden);
          }
        } catch (e) {
          console.log('[WJ Bridge] User search failed:', e.message);
        }
      }, 300);
    });

    // Close dropdown on outside click
    assigneeInput.addEventListener('blur', () => {
      setTimeout(() => { assigneeDropdown.style.display = 'none'; }, 200);
    });

    assigneeWrapper.appendChild(assigneeInput);
    assigneeWrapper.appendChild(assigneeDropdown);
    assigneeWrapper.appendChild(assigneeHidden);
    assigneeGroup.appendChild(assigneeWrapper);
    body.appendChild(assigneeGroup);

    // Labels
    const labelsGroup = createFormGroup('Labels', 'input', 'wj-labels', {
      placeholder: 'whatsapp, support (comma-separated)',
      value: 'whatsapp',
    });
    body.appendChild(labelsGroup);

    // Additional notes
    const notesGroup = createFormGroup('Additional Notes', 'textarea', 'wj-notes', {
      placeholder: 'Any extra context...',
    });
    body.appendChild(notesGroup);

    // Reply checkbox
    const replyGroup = el('div', { class: 'wj-form-group' }, [
      el('label', {
        style: 'display: flex; align-items: center; gap: 8px; cursor: pointer;',
      }, [
        el('input', { type: 'checkbox', id: 'wj-reply', checked: 'true', style: 'accent-color: var(--wj-accent-green);' }),
        el('span', {
          class: 'wj-form-label',
          style: 'margin-bottom: 0; cursor: pointer;',
          text: 'Reply with Jira ticket ID in chat',
        }),
      ]),
    ]);
    body.appendChild(replyGroup);

    // Footer
    const footer = el('div', { class: 'wj-panel-footer' }, [
      el('button', {
        class: 'wj-btn wj-btn-secondary',
        text: 'Cancel',
        onClick: () => {
          closePanel();
          disableSelectionMode();
        },
      }),
      el('button', {
        class: 'wj-btn wj-btn-primary wj-btn-full',
        id: 'wj-create-btn',
        onClick: handleCreateTicket,
      }, [
        el('span', { html: ICONS.send }),
        el('span', { text: 'Create Ticket' }),
      ]),
    ]);

    panelElement.innerHTML = '';
    panelElement.appendChild(header);
    panelElement.appendChild(body);
    panelElement.appendChild(footer);
  }

  function renderLoadingView() {
    panelElement.innerHTML = '';

    const header = el('div', { class: 'wj-panel-header' }, [
      el('div', { class: 'wj-panel-header-icon', html: ICONS.jira }),
      el('div', {}, [
        el('div', { class: 'wj-panel-title', text: 'Creating Ticket...' }),
        el('div', { class: 'wj-panel-subtitle', text: 'Sending to Jira' }),
      ]),
    ]);

    const body = el('div', { class: 'wj-panel-body', style: 'display: flex; align-items: center; justify-content: center;' }, [
      el('div', { style: 'text-align: center;' }, [
        el('div', { class: 'wj-spinner', style: 'width: 48px; height: 48px; border-width: 3px; margin: 0 auto 16px;' }),
        el('div', {
          style: 'font-family: var(--wj-font-sans); font-size: 14px; color: var(--wj-text-secondary);',
          text: 'Creating your Jira ticket...',
        }),
        el('div', {
          style: 'font-family: var(--wj-font-mono); font-size: 11px; color: var(--wj-text-muted); margin-top: 4px;',
          text: `${state.selectedMessages.length} messages being processed`,
        }),
      ]),
    ]);

    panelElement.appendChild(header);
    panelElement.appendChild(body);
  }

  function renderSuccessView() {
    panelElement.innerHTML = '';
    const ticket = state.createdTicket;

    const header = el('div', { class: 'wj-panel-header' }, [
      el('div', { class: 'wj-panel-header-icon', html: ICONS.check }),
      el('div', {}, [
        el('div', { class: 'wj-panel-title', text: 'Ticket Created!' }),
        el('div', { class: 'wj-panel-subtitle', text: 'Successfully synced to Jira' }),
      ]),
      el('button', { class: 'wj-panel-close', html: ICONS.close, onClick: () => { closePanel(); disableSelectionMode(); } }),
    ]);

    const body = el('div', { class: 'wj-panel-body' }, [
      el('div', { class: 'wj-success-card' }, [
        el('div', { class: 'wj-success-icon', html: ICONS.check }),
        el('div', { class: 'wj-success-ticket', text: ticket.key }),
        el('div', { class: 'wj-success-link' }, [
          el('a', { href: ticket.url, target: '_blank', text: ticket.url }),
        ]),
        el('div', { class: 'wj-success-actions' }, [
          el('button', {
            class: 'wj-btn wj-btn-secondary',
            onClick: () => {
              navigator.clipboard.writeText(ticket.key);
              showToast('Copied to clipboard!', 'success');
            },
          }, [
            el('span', { html: ICONS.copy }),
            el('span', { text: 'Copy ID' }),
          ]),
          el('button', {
            class: 'wj-btn wj-btn-primary',
            onClick: () => window.open(ticket.url, '_blank'),
          }, [
            el('span', { html: ICONS.link }),
            el('span', { text: 'Open in Jira' }),
          ]),
        ]),
      ]),
    ]);

    const footer = el('div', { class: 'wj-panel-footer' }, [
      el('button', {
        class: 'wj-btn wj-btn-secondary wj-btn-full',
        text: 'Done',
        onClick: () => {
          closePanel();
          disableSelectionMode();
        },
      }),
    ]);

    panelElement.appendChild(header);
    panelElement.appendChild(body);
    panelElement.appendChild(footer);
  }

  // ─── Form Helpers ────────────────────────────────────────────────────────

  function createDivider(text) {
    return el('div', { class: 'wj-divider' }, [
      el('div', { class: 'wj-divider-line' }),
      el('span', { class: 'wj-divider-text', text }),
      el('div', { class: 'wj-divider-line' }),
    ]);
  }

  function createFormGroup(label, type, id, attrs = {}, options = []) {
    const group = el('div', { class: 'wj-form-group' }, [
      el('label', { class: 'wj-form-label', for: id, text: label }),
    ]);

    if (type === 'select') {
      const select = el('select', { class: 'wj-form-select', id, ...attrs });
      options.forEach((opt) => {
        const option = el('option', { value: opt.value, text: opt.text });
        select.appendChild(option);
      });
      group.appendChild(select);
    } else if (type === 'textarea') {
      group.appendChild(el('textarea', { class: 'wj-form-textarea', id, ...attrs }));
    } else {
      group.appendChild(el('input', { class: 'wj-form-input', type: 'text', id, ...attrs }));
    }

    return group;
  }

  function renderAssigneeDropdown(users, dropdown, input, hiddenInput) {
    dropdown.innerHTML = '';
    if (!users || users.length === 0) {
      dropdown.style.display = 'none';
      return;
    }
    users.forEach((user) => {
      const item = el('div', {
        style: `
          padding: 8px 12px; cursor: pointer; display: flex; align-items: center; gap: 10px;
          transition: background 150ms ease; font-family: var(--wj-font-sans); font-size: 13px;
          color: var(--wj-text-primary);
        `,
      }, [
        el('div', {
          style: `
            width: 28px; height: 28px; border-radius: 50%; flex-shrink: 0;
            background: var(--wj-accent-blue-dim); color: var(--wj-accent-blue);
            display: flex; align-items: center; justify-content: center;
            font-family: var(--wj-font-mono); font-size: 11px; font-weight: 700;
          `,
          text: (user.displayName || '?').slice(0, 2).toUpperCase(),
        }),
        el('div', {}, [
          el('div', {
            style: 'font-weight: 600; font-size: 13px;',
            text: user.displayName || 'Unknown',
          }),
          el('div', {
            style: 'font-size: 11px; color: var(--wj-text-muted); font-family: var(--wj-font-mono);',
            text: user.emailAddress || user.accountId || '',
          }),
        ]),
      ]);
      item.addEventListener('mouseenter', () => { item.style.background = 'var(--wj-bg-hover)'; });
      item.addEventListener('mouseleave', () => { item.style.background = 'transparent'; });
      item.addEventListener('mousedown', (e) => {
        e.preventDefault();
        input.value = user.displayName || user.emailAddress;
        hiddenInput.value = user.accountId;
        dropdown.style.display = 'none';
      });
      dropdown.appendChild(item);
    });
    dropdown.style.display = 'block';
  }

  function createMessagePreview(msg, idx) {
    const mediaTags = [];
    if (msg.hasImage) {
      mediaTags.push(el('span', { class: 'wj-msg-preview-media-tag wj-image', text: 'Image' }));
    }
    if (msg.hasVideo) {
      mediaTags.push(el('span', { class: 'wj-msg-preview-media-tag wj-video', text: 'Video' }));
    }

    const preview = el('div', { class: 'wj-msg-preview' }, [
      el('div', { class: 'wj-msg-preview-header' }, [
        el('span', { class: 'wj-msg-preview-sender', text: `#${idx + 1} ${msg.sender}` }),
        el('span', { class: 'wj-msg-preview-time', text: msg.timestamp }),
      ]),
      msg.quotedText ? el('div', {
        class: 'wj-msg-preview-text',
        style: 'opacity: 0.5; font-style: italic; border-left: 2px solid var(--wj-accent-green); padding-left: 8px; margin-bottom: 4px;',
        text: '↩ ' + msg.quotedText,
      }) : null,
      msg.text ? el('div', { class: 'wj-msg-preview-text', text: msg.text }) : null,
      mediaTags.length > 0 ? el('div', { class: 'wj-msg-preview-media' }, mediaTags) : null,
      el('button', {
        class: 'wj-msg-preview-remove',
        html: ICONS.close,
        onClick: (e) => {
          e.stopPropagation();
          removeSelectedMessage(idx);
        },
      }),
    ].filter(Boolean));

    return preview;
  }

  function removeSelectedMessage(idx) {
    const msg = state.selectedMessages[idx];
    if (msg?.element) {
      msg.element.classList.remove('wj-selected');
      msg.element.querySelector('.wj-msg-order')?.remove();
    }
    state.selectedMessages.splice(idx, 1);
    renumberSelectedMessages();
    updateFAB();
    updateBanner();

    if (state.selectedMessages.length === 0) {
      closePanel();
    } else {
      renderPanel();
    }
  }

  // ─── Ticket Creation ─────────────────────────────────────────────────────

  async function handleCreateTicket() {
    const summary = document.getElementById('wj-summary')?.value?.trim();
    const projectKey = document.getElementById('wj-project')?.value?.trim();
    const issueType = document.getElementById('wj-issuetype')?.value;
    const priority = document.getElementById('wj-priority')?.value;
    const assigneeAccountId = document.getElementById('wj-assignee-id')?.value?.trim();
    const labelsRaw = document.getElementById('wj-labels')?.value?.trim();
    const notes = document.getElementById('wj-notes')?.value?.trim();
    const shouldReply = document.getElementById('wj-reply')?.checked;

    // Validation
    if (!summary) {
      showToast('Summary is required', 'error');
      return;
    }
    if (!projectKey) {
      showToast('Project key is required', 'error');
      return;
    }

    const labels = labelsRaw ? labelsRaw.split(',').map((l) => l.trim()).filter(Boolean) : [];

    // Build messages payload (strip DOM elements)
    const messages = state.selectedMessages.map((m) => ({
      sender: m.sender,
      timestamp: m.timestamp,
      text: (m.quotedText ? `[Replying to: ${m.quotedText}]\n` : '') + m.text + (notes ? `\n\n[Note]: ${notes}` : ''),
      hasImage: m.hasImage,
      hasVideo: m.hasVideo,
    }));

    // Switch to loading view
    state.panelView = 'loading';
    renderPanel();

    try {
      const response = await chrome.runtime.sendMessage({
        action: 'CREATE_JIRA_ISSUE',
        payload: { summary, projectKey, issueType, priority, assigneeAccountId, labels, messages },
      });

      if (!response?.success) {
        throw new Error(response?.error || 'Failed to create ticket');
      }

      state.createdTicket = response.data;

      // Upload image attachments
      for (let i = 0; i < state.selectedMessages.length; i++) {
        const msg = state.selectedMessages[i];
        if (msg.imageData) {
          try {
            await chrome.runtime.sendMessage({
              action: 'UPLOAD_ATTACHMENT',
              issueKey: state.createdTicket.key,
              fileData: msg.imageData,
              filename: `whatsapp-image-${i + 1}.png`,
            });
          } catch (e) {
            console.log('[WJ Bridge] Attachment upload failed:', e.message);
          }
        }
      }

      // Reply in WhatsApp with ticket ID
      if (shouldReply) {
        await replyWithTicketId(state.createdTicket);
      }

      // Show success
      state.panelView = 'success';
      renderPanel();
      showToast(`Ticket ${state.createdTicket.key} created!`, 'success');

    } catch (error) {
      console.error('[WJ Bridge] Error creating ticket:', error);
      showToast(error.message, 'error');
      state.panelView = 'form';
      renderPanel();
    }
  }

  // ─── WhatsApp Reply ──────────────────────────────────────────────────────

  async function replyWithTicketId(ticket) {
    try {
      const chatInput = document.querySelector(WA_SELECTORS.chatInput);
      if (!chatInput) {
        console.log('[WJ Bridge] Chat input not found');
        return;
      }

      // Focus the input
      chatInput.focus();

      // Set the message text using execCommand for contenteditable compatibility
      const replyText = `🎫 Jira Ticket Created: ${ticket.key}\n🔗 ${ticket.url}`;

      // Use the InputEvent approach for WhatsApp's React-based input
      document.execCommand('insertText', false, replyText);

      // Small delay then click send
      await new Promise((r) => setTimeout(r, 500));

      const sendBtn = document.querySelector(WA_SELECTORS.sendButton);
      if (sendBtn) {
        sendBtn.click();
        showToast('Reply sent in chat!', 'success');
      } else {
        showToast('Could not find send button. Message typed but not sent.', 'info');
      }
    } catch (e) {
      console.log('[WJ Bridge] Reply failed:', e.message);
      showToast('Could not auto-reply. Copy the ticket ID manually.', 'error');
    }
  }

  // ─── Initialize ──────────────────────────────────────────────────────────

  function init() {
    // Wait for WhatsApp to fully load
    const observer = new MutationObserver((mutations, obs) => {
      if (document.querySelector('#app')) {
        obs.disconnect();
        setTimeout(() => {
          createFAB();
          console.log('[WJ Bridge] WhatsApp → Jira Bridge initialized');
        }, 2000);
      }
    });

    observer.observe(document.body, { childList: true, subtree: true });

    // Also try immediately if already loaded
    if (document.querySelector('#app')) {
      setTimeout(() => {
        createFAB();
        console.log('[WJ Bridge] WhatsApp → Jira Bridge initialized');
      }, 2000);
    }

    // Listen for re-observation when chat changes
    const chatObserver = new MutationObserver(() => {
      if (state.selectionMode) {
        attachMessageListeners();
      }
    });

    // Observe the main chat area for new messages
    const startChatObserver = () => {
      const main = getMainContainer();
      if (main) {
        chatObserver.observe(main, { childList: true, subtree: true });
      }
    };

    // Re-check periodically for chat switches
    setInterval(startChatObserver, 3000);
  }

  // ─── Boot ────────────────────────────────────────────────────────────────

  init();
})();
