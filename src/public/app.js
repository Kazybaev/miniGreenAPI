const state = {
  status: 'disconnected',
  phone: null,
  lastConnection: null,
  lastError: null
};

const elements = {
  statusBadge: document.getElementById('statusBadge'),
  statusText: document.getElementById('statusText'),
  phoneText: document.getElementById('phoneText'),
  lastConnectionText: document.getElementById('lastConnectionText'),
  connectionNote: document.getElementById('connectionNote'),
  qrPanel: document.getElementById('qrPanel'),
  qrImage: document.getElementById('qrImage'),
  qrHint: document.getElementById('qrHint'),
  sendMessageForm: document.getElementById('sendMessageForm'),
  phoneInput: document.getElementById('phoneInput'),
  messageInput: document.getElementById('messageInput'),
  sendButton: document.getElementById('sendButton'),
  sendResult: document.getElementById('sendResult'),
  restartButton: document.getElementById('restartButton'),
  logoutButton: document.getElementById('logoutButton'),
  refreshMessagesButton: document.getElementById('refreshMessagesButton'),
  messagesList: document.getElementById('messagesList')
};

const socket = io();

function getConnectionNote(update) {
  const errorCode = update?.lastError?.statusCode;
  const errorMessage = update?.lastError?.message;

  if (update.status === 'qr') {
    return 'QR received from WhatsApp. Scan it in Linked Devices on your phone.';
  }

  if (update.status === 'connected') {
    return 'WhatsApp account is connected and ready to send or receive messages.';
  }

  if (update.status === 'connecting') {
    return 'Connecting to WhatsApp and waiting for the next auth step. If QR does not appear soon, check the server logs.';
  }

  if (errorCode || errorMessage) {
    return `Last WhatsApp error${errorCode ? ` (${errorCode})` : ''}: ${errorMessage}`;
  }

  return 'WhatsApp client is disconnected. Use Restart or Logout to request a new session flow.';
}

function formatTimestamp(value) {
  if (!value) {
    return '-';
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return date.toLocaleString();
}

function setStatus(update) {
  state.status = update.status || 'disconnected';
  state.phone = update.phone || null;
  state.lastConnection = update.lastConnection || null;
  state.lastError = update.lastError || null;

  elements.statusBadge.textContent = state.status;
  elements.statusBadge.dataset.state = state.status;
  elements.statusText.textContent = state.status;
  elements.phoneText.textContent = state.phone || '-';
  elements.lastConnectionText.textContent = formatTimestamp(state.lastConnection);
  elements.connectionNote.textContent = getConnectionNote(update);
}

function setQr(qr) {
  if (qr) {
    elements.qrImage.src = qr;
    elements.qrImage.hidden = false;
    elements.qrHint.textContent = 'Open WhatsApp on your phone and scan this QR code.';
    elements.qrPanel.dataset.visible = 'true';
    return;
  }

  elements.qrImage.hidden = true;
  elements.qrImage.removeAttribute('src');
  elements.qrHint.textContent =
    state.status === 'connecting'
      ? 'Waiting for WhatsApp to provide a QR code.'
      : state.status === 'connected'
        ? 'This account is already connected, so a QR code is not needed.'
        : 'QR code is not available right now.';
  elements.qrPanel.dataset.visible = 'false';
}

function createMessageElement(message) {
  const item = document.createElement('li');
  item.className = 'message-item';
  item.dataset.messageId = message.id;

  const header = document.createElement('div');
  header.className = 'message-header';
  const title = document.createElement('strong');
  title.textContent = message.chatId || '-';

  const timestamp = document.createElement('span');
  timestamp.textContent = formatTimestamp(message.timestamp);

  header.append(title, timestamp);

  const meta = document.createElement('div');
  meta.className = 'message-meta';
  meta.textContent = `from: ${message.from || '-'} | id: ${message.id || '-'}`;

  const text = document.createElement('p');
  text.className = 'message-text';
  text.textContent = message.text || '[empty message]';

  item.append(header, meta, text);
  return item;
}

function renderMessages(messages) {
  elements.messagesList.innerHTML = '';

  if (!Array.isArray(messages) || messages.length === 0) {
    const emptyItem = document.createElement('li');
    emptyItem.className = 'message-item empty';
    emptyItem.textContent = 'No incoming messages yet.';
    elements.messagesList.appendChild(emptyItem);
    return;
  }

  messages.forEach((message) => {
    elements.messagesList.appendChild(createMessageElement(message));
  });
}

function prependMessage(message) {
  const existing = elements.messagesList.querySelector(`[data-message-id="${message.id}"]`);
  if (existing) {
    existing.replaceWith(createMessageElement(message));
    return;
  }

  const emptyState = elements.messagesList.querySelector('.empty');
  if (emptyState) {
    emptyState.remove();
  }

  elements.messagesList.prepend(createMessageElement(message));

  while (elements.messagesList.children.length > 50) {
    elements.messagesList.removeChild(elements.messagesList.lastElementChild);
  }
}

function setResult(message, type = 'neutral') {
  elements.sendResult.textContent = message || '';
  elements.sendResult.dataset.type = type;
}

async function requestJson(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {})
    }
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || 'Request failed');
  }

  return data;
}

async function refreshStatus() {
  const data = await requestJson('/api/status');
  setStatus(data);
  return data;
}

async function refreshQr() {
  try {
    const data = await requestJson('/api/qr');
    setQr(data.qr);
  } catch (_error) {
    setQr(null);
  }
}

async function refreshMessages() {
  const data = await requestJson('/api/messages');
  renderMessages(data);
}

socket.on('status:update', (update) => {
  setStatus(update);
});

socket.on('qr:update', (payload) => {
  setQr(payload?.qr || null);
});

socket.on('message:new', (message) => {
  prependMessage(message);
});

socket.on('messages:history', (messages) => {
  renderMessages(messages);
});

elements.sendMessageForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  setResult('');
  elements.sendButton.disabled = true;

  try {
    const payload = {
      phone: elements.phoneInput.value.trim(),
      message: elements.messageInput.value.trim()
    };

    const result = await requestJson('/api/send-message', {
      method: 'POST',
      body: JSON.stringify(payload)
    });

    setResult(`Sent to ${result.chatId}. Message ID: ${result.messageId || 'n/a'}`, 'success');
    elements.messageInput.value = '';
  } catch (error) {
    setResult(error.message, 'error');
  } finally {
    elements.sendButton.disabled = false;
  }
});

elements.restartButton.addEventListener('click', async () => {
  elements.restartButton.disabled = true;
  setResult('');

  try {
    await requestJson('/api/restart', { method: 'POST' });
    setResult('WhatsApp client restart requested.', 'success');
    await refreshStatus();
    await refreshQr();
  } catch (error) {
    setResult(error.message, 'error');
  } finally {
    elements.restartButton.disabled = false;
  }
});

elements.logoutButton.addEventListener('click', async () => {
  elements.logoutButton.disabled = true;
  setResult('');

  try {
    await requestJson('/api/logout', { method: 'POST' });
    setResult('WhatsApp session removed. Waiting for a new QR code.', 'success');
    await refreshStatus();
    await refreshQr();
  } catch (error) {
    setResult(error.message, 'error');
  } finally {
    elements.logoutButton.disabled = false;
  }
});

elements.refreshMessagesButton.addEventListener('click', () => {
  refreshMessages().catch((error) => {
    setResult(error.message, 'error');
  });
});

Promise.all([refreshStatus(), refreshQr(), refreshMessages()]).catch((error) => {
  setResult(error.message, 'error');
});
