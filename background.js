/**
 * WhatsApp → Jira Bridge — Background Service Worker
 * Handles Jira API communication and message passing between content/popup scripts.
 */

// ─── Jira API Layer ──────────────────────────────────────────────────────────

async function getJiraCredentials() {
  return new Promise((resolve) => {
    chrome.storage.sync.get(
      ['jiraDomain', 'jiraEmail', 'jiraApiToken', 'jiraDefaultProject', 'jiraDefaultIssueType'],
      (data) => resolve(data)
    );
  });
}

function buildJiraAuth(email, apiToken) {
  return 'Basic ' + btoa(`${email}:${apiToken}`);
}

async function jiraRequest(method, path, body = null) {
  const creds = await getJiraCredentials();
  if (!creds.jiraDomain || !creds.jiraEmail || !creds.jiraApiToken) {
    throw new Error('Jira credentials not configured. Open extension settings.');
  }

  const url = `https://${creds.jiraDomain}/rest/api/3${path}`;
  const headers = {
    'Authorization': buildJiraAuth(creds.jiraEmail, creds.jiraApiToken),
    'Content-Type': 'application/json',
    'Accept': 'application/json',
  };

  const options = { method, headers };
  if (body) options.body = JSON.stringify(body);

  const response = await fetch(url, options);
  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Jira API ${response.status}: ${errorText}`);
  }
  return response.json();
}

// ─── Create Issue ────────────────────────────────────────────────────────────

async function createJiraIssue(payload) {
  const creds = await getJiraCredentials();
  const projectKey = payload.projectKey || creds.jiraDefaultProject;
  const issueType = payload.issueType || creds.jiraDefaultIssueType || 'Task';

  // Build description from WhatsApp messages using ADF (Atlassian Document Format)
  const descriptionContent = [];

  // Header
  descriptionContent.push({
    type: 'heading',
    attrs: { level: 3 },
    content: [{ type: 'text', text: 'WhatsApp Conversation Extract' }]
  });

  // Messages
  for (const msg of payload.messages) {
    const msgContent = [];

    // Sender and timestamp
    msgContent.push({
      type: 'text',
      text: `${msg.sender}`,
      marks: [{ type: 'strong' }]
    });
    msgContent.push({
      type: 'text',
      text: ` — ${msg.timestamp}`
    });

    descriptionContent.push({
      type: 'paragraph',
      content: msgContent
    });

    // Message text
    if (msg.text) {
      descriptionContent.push({
        type: 'blockquote',
        content: [{
          type: 'paragraph',
          content: [{ type: 'text', text: msg.text }]
        }]
      });
    }

    // Media indicator
    if (msg.hasImage) {
      descriptionContent.push({
        type: 'paragraph',
        content: [{
          type: 'text',
          text: '📷 [Image attached]',
          marks: [{ type: 'em' }]
        }]
      });
    }
    if (msg.hasVideo) {
      descriptionContent.push({
        type: 'paragraph',
        content: [{
          type: 'text',
          text: '🎬 [Video attached]',
          marks: [{ type: 'em' }]
        }]
      });
    }

    // Divider between messages
    descriptionContent.push({ type: 'rule' });
  }

  const issueBody = {
    fields: {
      project: { key: projectKey },
      summary: payload.summary,
      issuetype: { name: issueType },
      description: {
        version: 1,
        type: 'doc',
        content: descriptionContent
      }
    }
  };

  // Add priority if specified
  if (payload.priority) {
    issueBody.fields.priority = { name: payload.priority };
  }

  // Add assignee if specified
  if (payload.assigneeAccountId) {
    issueBody.fields.assignee = { accountId: payload.assigneeAccountId };
  }

  // Add labels if specified
  if (payload.labels && payload.labels.length > 0) {
    issueBody.fields.labels = payload.labels;
  }

  const result = await jiraRequest('POST', '/issue', issueBody);
  return {
    key: result.key,
    id: result.id,
    self: result.self,
    url: `https://${creds.jiraDomain}/browse/${result.key}`
  };
}

// ─── Upload Attachments ─────────────────────────────────────────────────────

async function uploadAttachment(issueKey, fileData, filename) {
  const creds = await getJiraCredentials();
  const url = `https://${creds.jiraDomain}/rest/api/3/issue/${issueKey}/attachments`;

  // Convert base64 to blob
  const byteChars = atob(fileData.split(',')[1] || fileData);
  const byteArrays = [];
  for (let i = 0; i < byteChars.length; i += 512) {
    const slice = byteChars.slice(i, i + 512);
    const byteNumbers = new Array(slice.length);
    for (let j = 0; j < slice.length; j++) {
      byteNumbers[j] = slice.charCodeAt(j);
    }
    byteArrays.push(new Uint8Array(byteNumbers));
  }
  const blob = new Blob(byteArrays);

  const formData = new FormData();
  formData.append('file', blob, filename);

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Authorization': buildJiraAuth(creds.jiraEmail, creds.jiraApiToken),
      'X-Atlassian-Token': 'no-check',
    },
    body: formData,
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Attachment upload failed ${response.status}: ${errorText}`);
  }
  return response.json();
}

// ─── Fetch Projects ─────────────────────────────────────────────────────────

async function fetchProjects() {
  return jiraRequest('GET', '/project/search?maxResults=50&orderBy=name');
}

// ─── Fetch Issue Types ──────────────────────────────────────────────────────

async function fetchIssueTypes(projectKey) {
  const data = await jiraRequest('GET', `/project/${projectKey}`);
  return data.issueTypes || [];
}

// ─── Fetch Priorities ───────────────────────────────────────────────────────

async function fetchPriorities() {
  return jiraRequest('GET', '/priority');
}

// ─── Search Users ────────────────────────────────────────────────────────────

async function searchUsers(query) {
  return jiraRequest('GET', `/user/search?query=${encodeURIComponent(query)}&maxResults=10`);
}

// ─── Get Assignable Users ────────────────────────────────────────────────────

async function getAssignableUsers(projectKey, query) {
  const params = new URLSearchParams({ project: projectKey, maxResults: '10' });
  if (query) params.set('query', query);
  return jiraRequest('GET', `/user/assignable/search?${params}`);
}

// ─── Test Connection ─────────────────────────────────────────────────────────

async function testConnection() {
  return jiraRequest('GET', '/myself');
}

// ─── Message Router ──────────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  const handlers = {
    'CREATE_JIRA_ISSUE': () => createJiraIssue(request.payload),
    'UPLOAD_ATTACHMENT': () => uploadAttachment(request.issueKey, request.fileData, request.filename),
    'FETCH_PROJECTS': () => fetchProjects(),
    'FETCH_ISSUE_TYPES': () => fetchIssueTypes(request.projectKey),
    'FETCH_PRIORITIES': () => fetchPriorities(),
    'SEARCH_USERS': () => searchUsers(request.query),
    'GET_ASSIGNABLE_USERS': () => getAssignableUsers(request.projectKey, request.query),
    'TEST_CONNECTION': () => testConnection(),
  };

  const handler = handlers[request.action];
  if (handler) {
    handler()
      .then((data) => sendResponse({ success: true, data }))
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true; // Keep channel open for async response
  }
});
