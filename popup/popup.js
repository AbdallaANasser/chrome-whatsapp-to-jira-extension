/**
 * WhatsApp → Jira Bridge — Popup Script
 */

document.addEventListener('DOMContentLoaded', () => {
  const statusDot = document.getElementById('status-dot');
  const connectionCard = document.getElementById('connection-status');
  const connectionDetail = document.getElementById('connection-detail');
  const statsRow = document.getElementById('stats-row');
  const statCreated = document.getElementById('stat-created');
  const statProject = document.getElementById('stat-project');

  // ─── Check Jira Connection ───────────────────────────────────────────

  async function checkConnection() {
    try {
      const creds = await new Promise((resolve) => {
        chrome.storage.sync.get(
          ['jiraDomain', 'jiraEmail', 'jiraApiToken', 'jiraDefaultProject'],
          resolve
        );
      });

      if (!creds.jiraDomain || !creds.jiraEmail || !creds.jiraApiToken) {
        setConnectionState('error', 'Not configured', 'Open Settings to add Jira credentials');
        return;
      }

      setConnectionState('loading', 'Checking connection...', creds.jiraDomain);

      const response = await chrome.runtime.sendMessage({ action: 'TEST_CONNECTION' });

      if (response?.success) {
        const user = response.data;
        setConnectionState(
          'success',
          `Connected as ${user.displayName}`,
          creds.jiraDomain
        );

        // Show stats
        statsRow.style.display = 'grid';
        statProject.textContent = creds.jiraDefaultProject || '—';

        // Load ticket count
        chrome.storage.local.get(['ticketsCreated'], (data) => {
          statCreated.textContent = data.ticketsCreated || 0;
        });
      } else {
        setConnectionState('error', 'Connection failed', response?.error || 'Check credentials');
      }
    } catch (err) {
      setConnectionState('error', 'Connection error', err.message);
    }
  }

  function setConnectionState(state, label, detail) {
    const iconEl = connectionCard.querySelector('.connection-icon');
    const labelEl = connectionCard.querySelector('.connection-label');

    connectionCard.className = 'connection-card ' + (state === 'loading' ? '' : state);
    statusDot.className = 'status-dot ' + (state === 'success' ? 'connected' : state === 'error' ? 'error' : '');
    labelEl.textContent = label;
    connectionDetail.textContent = detail || '';

    if (state === 'success') {
      iconEl.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="#00d26a" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`;
    } else if (state === 'error') {
      iconEl.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="#f85149" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>`;
    } else {
      iconEl.innerHTML = `<div class="spinner"></div>`;
    }
  }

  // ─── Button Handlers ─────────────────────────────────────────────────

  document.getElementById('btn-settings').addEventListener('click', () => {
    chrome.runtime.openOptionsPage();
  });

  document.getElementById('btn-whatsapp').addEventListener('click', () => {
    chrome.tabs.create({ url: 'https://web.whatsapp.com' });
  });

  // ─── Init ────────────────────────────────────────────────────────────

  checkConnection();
});
