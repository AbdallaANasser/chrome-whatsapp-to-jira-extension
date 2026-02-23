/**
 * WhatsApp → Jira Bridge — Options Page Script
 */

document.addEventListener('DOMContentLoaded', () => {
  const fields = {
    domain: document.getElementById('jira-domain'),
    email: document.getElementById('jira-email'),
    token: document.getElementById('jira-token'),
    project: document.getElementById('default-project'),
    issueType: document.getElementById('default-issue-type'),
    labels: document.getElementById('default-labels'),
    autoReply: document.getElementById('auto-reply'),
    autoAttach: document.getElementById('auto-attach'),
  };

  const alert = document.getElementById('alert');
  const alertIcon = document.getElementById('alert-icon');
  const alertText = document.getElementById('alert-text');
  const saveStatus = document.getElementById('save-status');

  // ─── Load Saved Settings ─────────────────────────────────────────────

  chrome.storage.sync.get(
    [
      'jiraDomain', 'jiraEmail', 'jiraApiToken',
      'jiraDefaultProject', 'jiraDefaultIssueType', 'jiraDefaultLabels',
      'autoReply', 'autoAttach',
    ],
    (data) => {
      if (data.jiraDomain) fields.domain.value = data.jiraDomain;
      if (data.jiraEmail) fields.email.value = data.jiraEmail;
      if (data.jiraApiToken) fields.token.value = data.jiraApiToken;
      if (data.jiraDefaultProject) fields.project.value = data.jiraDefaultProject;
      if (data.jiraDefaultIssueType) fields.issueType.value = data.jiraDefaultIssueType;
      if (data.jiraDefaultLabels) fields.labels.value = data.jiraDefaultLabels;
      if (data.autoReply !== undefined) fields.autoReply.checked = data.autoReply;
      if (data.autoAttach !== undefined) fields.autoAttach.checked = data.autoAttach;
    }
  );

  // ─── Save Settings ───────────────────────────────────────────────────

  document.getElementById('btn-save').addEventListener('click', () => {
    const settings = {
      jiraDomain: fields.domain.value.trim(),
      jiraEmail: fields.email.value.trim(),
      jiraApiToken: fields.token.value.trim(),
      jiraDefaultProject: fields.project.value.trim().toUpperCase(),
      jiraDefaultIssueType: fields.issueType.value,
      jiraDefaultLabels: fields.labels.value.trim(),
      autoReply: fields.autoReply.checked,
      autoAttach: fields.autoAttach.checked,
    };

    chrome.storage.sync.set(settings, () => {
      saveStatus.textContent = '✓ Saved';
      saveStatus.classList.add('visible');
      setTimeout(() => saveStatus.classList.remove('visible'), 2000);
    });
  });

  // ─── Test Connection ─────────────────────────────────────────────────

  document.getElementById('btn-test').addEventListener('click', async () => {
    // Temporarily save credentials for the test
    const tempCreds = {
      jiraDomain: fields.domain.value.trim(),
      jiraEmail: fields.email.value.trim(),
      jiraApiToken: fields.token.value.trim(),
    };

    if (!tempCreds.jiraDomain || !tempCreds.jiraEmail || !tempCreds.jiraApiToken) {
      showAlert('error', 'Please fill in all Jira credentials first');
      return;
    }

    // Save temporarily for the background script to use
    chrome.storage.sync.set(tempCreds, async () => {
      showAlert('loading', 'Testing connection...');

      try {
        const response = await chrome.runtime.sendMessage({ action: 'TEST_CONNECTION' });

        if (response?.success) {
          showAlert('success', `Connected! Logged in as ${response.data.displayName} (${response.data.emailAddress})`);
        } else {
          showAlert('error', `Connection failed: ${response?.error || 'Unknown error'}`);
        }
      } catch (err) {
        showAlert('error', `Error: ${err.message}`);
      }
    });
  });

  // ─── Toggle Token Visibility ─────────────────────────────────────────

  document.getElementById('toggle-token').addEventListener('click', () => {
    const tokenInput = fields.token;
    tokenInput.type = tokenInput.type === 'password' ? 'text' : 'password';
  });

  // ─── Alert Helper ────────────────────────────────────────────────────

  function showAlert(type, message) {
    alert.style.display = 'flex';
    alert.className = 'alert ' + (type === 'loading' ? '' : type);
    alertText.textContent = message;

    if (type === 'success') {
      alertIcon.innerHTML = '✓';
    } else if (type === 'error') {
      alertIcon.innerHTML = '✕';
    } else {
      alertIcon.innerHTML = '⟳';
    }
  }
});
