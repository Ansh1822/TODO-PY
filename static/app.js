const state = {
  todos: [],
  counts: { total: 0, active: 0, completed: 0 },
  filters: {
    status: 'all',
    category: 'all',
    priority: 'all',
    q: '',
  },
  editingId: null,
  apiLogs: [],
  selectedLogId: null,
  nextLogId: 1,
};

const els = {
  dayTitle: document.getElementById('dayTitle'),
  daySummary: document.getElementById('daySummary'),
  syncStatus: document.getElementById('syncStatus'),
  syncLabel: document.getElementById('syncLabel'),
  searchInput: document.getElementById('searchInput'),
  composerForm: document.getElementById('composerForm'),
  taskTitleInput: document.getElementById('taskTitleInput'),
  taskCategoryInput: document.getElementById('taskCategoryInput'),
  taskPriorityInput: document.getElementById('taskPriorityInput'),
  taskDueInput: document.getElementById('taskDueInput'),
  taskNotesInput: document.getElementById('taskNotesInput'),
  toggleDetailsBtn: document.getElementById('toggleDetailsBtn'),
  composerDetails: document.getElementById('composerDetails'),
  addTaskBtn: document.getElementById('addTaskBtn'),
  tabs: Array.from(document.querySelectorAll('.tab')),
  countAll: document.getElementById('countAll'),
  countActive: document.getElementById('countActive'),
  countCompleted: document.getElementById('countCompleted'),
  filterCategory: document.getElementById('filterCategory'),
  filterPriority: document.getElementById('filterPriority'),
  taskList: document.getElementById('taskList'),
  emptyState: document.getElementById('emptyState'),
  emptyTitle: document.getElementById('emptyTitle'),
  emptyCopy: document.getElementById('emptyCopy'),
  clearCompletedBtn: document.getElementById('clearCompletedBtn'),
  toggleInspectorBtn: document.getElementById('toggleInspectorBtn'),
  inspectorCount: document.getElementById('inspectorCount'),
  apiInspector: document.getElementById('apiInspector'),
  apiLogList: document.getElementById('apiLogList'),
  apiLogDetail: document.getElementById('apiLogDetail'),
  pingHealthBtn: document.getElementById('pingHealthBtn'),
  clearLogBtn: document.getElementById('clearLogBtn'),
  toast: document.getElementById('toast'),
};

let toastTimer = null;
let searchTimer = null;

function showToast(message) {
  els.toast.textContent = message;
  els.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    els.toast.hidden = true;
  }, 2800);
}

function setSyncState(status, label) {
  els.syncStatus.classList.remove('is-online', 'is-error');
  if (status === 'online') {
    els.syncStatus.classList.add('is-online');
  } else if (status === 'error') {
    els.syncStatus.classList.add('is-error');
  }
  els.syncLabel.textContent = label;
}

/**
 * Centralized API client that logs every request and response
 * for the live REST API Inspector.
 */
async function apiRequest(method, path, payload = null) {
  const started = performance.now();
  const options = {
    method,
    headers: {},
  };

  if (payload !== null) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(payload);
  }

  let res;
  let data = null;

  try {
    res = await fetch(path, options);
    const text = await res.text();
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = { raw: text };
      }
    }

    const durationMs = (performance.now() - started).toFixed(1);
    const serverTime = res.headers.get('X-Response-Time');
    recordApiLog({
      method,
      path,
      status: res.status,
      ok: res.ok,
      durationMs: serverTime || `${durationMs}ms`,
      requestBody: payload,
      responseBody: data,
    });

    if (!res.ok) {
      const msg = data?.error || `Request failed (${res.status})`;
      throw new Error(msg);
    }

    setSyncState('online', 'FastAPI · synced');
    return data;
  } catch (err) {
    if (!res) {
      const durationMs = (performance.now() - started).toFixed(1);
      recordApiLog({
        method,
        path,
        status: 0,
        ok: false,
        durationMs: `${durationMs}ms`,
        requestBody: payload,
        responseBody: { error: err.message },
      });
      setSyncState('error', 'Disconnected');
    }
    throw err;
  }
}

function recordApiLog(entry) {
  const item = {
    id: state.nextLogId++,
    timestamp: new Date().toLocaleTimeString([], { hour12: false }),
    ...entry,
  };
  state.apiLogs.unshift(item);
  if (state.apiLogs.length > 40) {
    state.apiLogs.pop();
  }
  if (state.selectedLogId === null) {
    state.selectedLogId = item.id;
  }
  renderInspector();
}

function renderDateHeader() {
  const now = new Date();
  const formatted = now.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  });
  els.dayTitle.textContent = formatted;
}

function toLocalDateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatDueLabel(dueDate, completed) {
  if (!dueDate) return null;
  const now = new Date();
  const todayStr = toLocalDateKey(now);
  const tomorrowDate = new Date(now);
  tomorrowDate.setDate(tomorrowDate.getDate() + 1);
  const tomorrowStr = toLocalDateKey(tomorrowDate);

  if (dueDate === todayStr) {
    return { text: 'Today', className: completed ? '' : 'is-today' };
  }
  if (dueDate === tomorrowStr) {
    return { text: 'Tomorrow', className: '' };
  }
  const dateObj = new Date(`${dueDate}T00:00:00`);
  const label = dateObj.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const isOverdue = !completed && dueDate < todayStr;
  return {
    text: isOverdue ? `Overdue · ${label}` : label,
    className: isOverdue ? 'is-overdue' : '',
  };
}

function buildTodosQuery() {
  const params = new URLSearchParams();
  if (state.filters.status !== 'all') params.set('status', state.filters.status);
  if (state.filters.category !== 'all') params.set('category', state.filters.category);
  if (state.filters.priority !== 'all') params.set('priority', state.filters.priority);
  if (state.filters.q.trim()) params.set('q', state.filters.q.trim());
  const qs = params.toString();
  return qs ? `/api/todos?${qs}` : '/api/todos';
}

async function loadTodos() {
  try {
    const data = await apiRequest('GET', buildTodosQuery());
    state.todos = data.todos;
    state.counts = data.counts;
    renderAll();
  } catch (err) {
    showToast(err.message);
  }
}

function renderSummaryAndCounts() {
  const { total, active, completed } = state.counts;
  els.countAll.textContent = total;
  els.countActive.textContent = active;
  els.countCompleted.textContent = completed;

  if (total === 0) {
    els.daySummary.textContent = 'Clear slate for today.';
  } else if (active === 0) {
    els.daySummary.textContent = `All ${completed} ${completed === 1 ? 'task' : 'tasks'} wrapped up.`;
  } else {
    els.daySummary.textContent = `${active} open · ${completed} done`;
  }

  els.clearCompletedBtn.disabled = completed === 0;
}

function renderTasks() {
  els.taskList.innerHTML = '';

  if (state.todos.length === 0) {
    const hasFilter =
      state.filters.status !== 'all' ||
      state.filters.category !== 'all' ||
      state.filters.priority !== 'all' ||
      state.filters.q.trim() !== '';

    els.emptyTitle.textContent = hasFilter ? 'No matching tasks.' : 'Nothing on the list.';
    els.emptyCopy.innerHTML = hasFilter
      ? 'Try clearing a filter or search term.'
      : 'Press <kbd>N</kbd> to jot down your next task.';
    els.emptyState.hidden = false;
    return;
  }

  els.emptyState.hidden = true;

  for (const todo of state.todos) {
    const li = document.createElement('li');
    li.className = `task-row${todo.completed ? ' is-completed' : ''}`;
    li.dataset.id = todo.id;

    if (state.editingId === todo.id) {
      li.appendChild(renderEditRow(todo));
      els.taskList.appendChild(li);
      continue;
    }

    const checkBtn = document.createElement('button');
    checkBtn.type = 'button';
    checkBtn.className = 'check-btn';
    checkBtn.setAttribute(
      'aria-label',
      todo.completed ? `Mark "${todo.title}" as open` : `Mark "${todo.title}" as done`
    );
    checkBtn.innerHTML = `
      <svg class="check-icon" viewBox="0 0 14 14" aria-hidden="true">
        <polyline points="2.5 7.5 5.5 10.5 11.5 3.5"></polyline>
      </svg>
    `;
    checkBtn.addEventListener('click', () => toggleTodo(todo));

    const body = document.createElement('div');
    body.className = 'task-body';

    const title = document.createElement('p');
    title.className = 'task-title';
    title.textContent = todo.title;
    title.title = 'Double-click to edit';
    title.addEventListener('dblclick', () => {
      state.editingId = todo.id;
      renderTasks();
    });
    body.appendChild(title);

    if (todo.notes) {
      const notes = document.createElement('p');
      notes.className = 'task-notes';
      notes.textContent = todo.notes;
      body.appendChild(notes);
    }

    const metaParts = [];
    if (todo.category && todo.category !== 'general') {
      const cat = document.createElement('span');
      cat.className = 'meta-tag meta-category';
      cat.textContent = todo.category;
      metaParts.push(cat);
    }

    if (todo.priority && todo.priority !== 'normal') {
      const pri = document.createElement('span');
      pri.className = `meta-tag priority-${todo.priority}`;
      pri.innerHTML = `<span class="priority-dot" aria-hidden="true"></span>${
        todo.priority === 'high' ? 'High priority' : 'Low'
      }`;
      metaParts.push(pri);
    }

    const due = formatDueLabel(todo.dueDate, todo.completed);
    if (due) {
      const dueEl = document.createElement('span');
      dueEl.className = `meta-tag meta-due ${due.className}`.trim();
      dueEl.textContent = due.text;
      metaParts.push(dueEl);
    }

    if (metaParts.length > 0) {
      const meta = document.createElement('div');
      meta.className = 'task-meta';
      for (const part of metaParts) meta.appendChild(part);
      body.appendChild(meta);
    }

    const actions = document.createElement('div');
    actions.className = 'row-actions';

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'icon-btn';
    editBtn.textContent = 'Edit';
    editBtn.addEventListener('click', () => {
      state.editingId = todo.id;
      renderTasks();
    });

    const deleteBtn = document.createElement('button');
    deleteBtn.type = 'button';
    deleteBtn.className = 'icon-btn is-danger';
    deleteBtn.textContent = 'Delete';
    deleteBtn.addEventListener('click', () => deleteTodo(todo));

    actions.append(editBtn, deleteBtn);
    li.append(checkBtn, body, actions);
    els.taskList.appendChild(li);
  }
}

function renderEditRow(todo) {
  const form = document.createElement('form');
  form.className = 'edit-form';

  const titleInput = document.createElement('input');
  titleInput.type = 'text';
  titleInput.className = 'field-control';
  titleInput.value = todo.title;
  titleInput.maxLength = 160;
  titleInput.required = true;
  titleInput.setAttribute('aria-label', 'Edit task title');

  const notesInput = document.createElement('input');
  notesInput.type = 'text';
  notesInput.className = 'field-control';
  notesInput.value = todo.notes || '';
  notesInput.placeholder = 'Optional note…';
  notesInput.maxLength = 1000;
  notesInput.setAttribute('aria-label', 'Edit task note');

  const grid = document.createElement('div');
  grid.className = 'edit-row-grid';

  const categorySelect = document.createElement('select');
  categorySelect.className = 'field-control';
  categorySelect.setAttribute('aria-label', 'Edit list');
  for (const opt of ['general', 'work', 'personal', 'errands']) {
    const el = document.createElement('option');
    el.value = opt;
    el.textContent = opt[0].toUpperCase() + opt.slice(1);
    if (todo.category === opt) el.selected = true;
    categorySelect.appendChild(el);
  }

  const prioritySelect = document.createElement('select');
  prioritySelect.className = 'field-control';
  prioritySelect.setAttribute('aria-label', 'Edit priority');
  for (const opt of ['low', 'normal', 'high']) {
    const el = document.createElement('option');
    el.value = opt;
    el.textContent = opt[0].toUpperCase() + opt.slice(1);
    if (todo.priority === opt) el.selected = true;
    prioritySelect.appendChild(el);
  }

  const dueInput = document.createElement('input');
  dueInput.type = 'date';
  dueInput.className = 'field-control';
  dueInput.value = todo.dueDate || '';
  dueInput.setAttribute('aria-label', 'Edit due date');

  grid.append(categorySelect, prioritySelect, dueInput);

  const actions = document.createElement('div');
  actions.className = 'edit-actions';

  const deleteBtn = document.createElement('button');
  deleteBtn.type = 'button';
  deleteBtn.className = 'icon-btn is-danger';
  deleteBtn.style.marginRight = 'auto';
  deleteBtn.textContent = 'Delete';
  deleteBtn.addEventListener('click', async () => {
    state.editingId = null;
    await deleteTodo(todo);
  });

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'btn-ghost';
  cancelBtn.textContent = 'Cancel';
  cancelBtn.addEventListener('click', () => {
    state.editingId = null;
    renderTasks();
  });

  const saveBtn = document.createElement('button');
  saveBtn.type = 'submit';
  saveBtn.className = 'btn-primary';
  saveBtn.textContent = 'Save';

  actions.append(deleteBtn, cancelBtn, saveBtn);
  form.append(titleInput, notesInput, grid, actions);

  form.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      state.editingId = null;
      renderTasks();
    }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = titleInput.value.trim();
    if (!title) return;
    try {
      await apiRequest('PATCH', `/api/todos/${todo.id}`, {
        title,
        notes: notesInput.value.trim(),
        category: categorySelect.value,
        priority: prioritySelect.value,
        dueDate: dueInput.value || null,
      });
      state.editingId = null;
      await loadTodos();
    } catch (err) {
      showToast(err.message);
    }
  });

  queueMicrotask(() => {
    titleInput.focus();
    titleInput.setSelectionRange(titleInput.value.length, titleInput.value.length);
  });

  return form;
}

function renderInspector() {
  els.inspectorCount.textContent = state.apiLogs.length;
  els.apiLogList.innerHTML = '';

  if (state.apiLogs.length === 0) {
    els.apiLogDetail.innerHTML =
      '<p class="log-detail-placeholder">No API requests recorded yet.</p>';
    return;
  }

  for (const log of state.apiLogs) {
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `log-item${log.id === state.selectedLogId ? ' is-selected' : ''}`;
    btn.innerHTML = `
      <span class="log-item-left">
        <span class="method-tag method-${log.method}">${log.method}</span>
        <span class="log-path">${escapeHtml(log.path)}</span>
      </span>
      <span class="log-meta">
        <span class="${log.ok ? 'status-ok' : 'status-err'}">${log.status || 'ERR'}</span>
        <span>${escapeHtml(log.durationMs)}</span>
      </span>
    `;
    btn.addEventListener('click', () => {
      state.selectedLogId = log.id;
      renderInspector();
    });
    li.appendChild(btn);
    els.apiLogList.appendChild(li);
  }

  const selected =
    state.apiLogs.find((item) => item.id === state.selectedLogId) || state.apiLogs[0];

  if (selected) {
    const reqBlock = selected.requestBody
      ? `<div class="log-detail-label">Request JSON</div><pre>${escapeHtml(
          JSON.stringify(selected.requestBody, null, 2)
        )}</pre>`
      : '';
    const resBlock =
      selected.responseBody !== null
        ? `<div class="log-detail-label">Response JSON (${selected.status})</div><pre>${escapeHtml(
            JSON.stringify(selected.responseBody, null, 2)
          )}</pre>`
        : `<div class="log-detail-label">Response (${selected.status})</div><pre>204 No Content</pre>`;

    els.apiLogDetail.innerHTML = `
      <div class="log-detail-label">${selected.timestamp} · ${selected.method} ${escapeHtml(
      selected.path
    )}</div>
      ${reqBlock}
      ${resBlock}
    `;
  }
}

function escapeHtml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function renderAll() {
  renderSummaryAndCounts();
  renderTasks();
}

async function toggleTodo(todo) {
  try {
    await apiRequest('PATCH', `/api/todos/${todo.id}`, {
      completed: !todo.completed,
    });
    await loadTodos();
  } catch (err) {
    showToast(err.message);
  }
}

async function deleteTodo(todo) {
  try {
    await apiRequest('DELETE', `/api/todos/${todo.id}`);
    await loadTodos();
    showToast(`Deleted "${todo.title}"`);
  } catch (err) {
    showToast(err.message);
  }
}

// Event listeners
els.composerForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const title = els.taskTitleInput.value.trim();
  if (!title) return;

  els.addTaskBtn.disabled = true;
  try {
    await apiRequest('POST', '/api/todos', {
      title,
      notes: els.taskNotesInput.value.trim(),
      category: els.taskCategoryInput.value,
      priority: els.taskPriorityInput.value,
      dueDate: els.taskDueInput.value || null,
    });
    els.taskTitleInput.value = '';
    els.taskNotesInput.value = '';
    els.taskDueInput.value = '';
    els.taskPriorityInput.value = 'normal';
    await loadTodos();
    els.taskTitleInput.focus();
  } catch (err) {
    showToast(err.message);
  } finally {
    els.addTaskBtn.disabled = false;
  }
});

els.toggleDetailsBtn.addEventListener('click', () => {
  const isOpen = !els.composerDetails.hidden;
  els.composerDetails.hidden = isOpen;
  els.toggleDetailsBtn.setAttribute('aria-expanded', String(!isOpen));
});

for (const tab of els.tabs) {
  tab.addEventListener('click', () => {
    for (const t of els.tabs) {
      t.classList.remove('is-active');
      t.setAttribute('aria-selected', 'false');
    }
    tab.classList.add('is-active');
    tab.setAttribute('aria-selected', 'true');
    state.filters.status = tab.dataset.status;
    loadTodos();
  });
}

els.filterCategory.addEventListener('change', (e) => {
  state.filters.category = e.target.value;
  loadTodos();
});

els.filterPriority.addEventListener('change', (e) => {
  state.filters.priority = e.target.value;
  loadTodos();
});

els.searchInput.addEventListener('input', (e) => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    state.filters.q = e.target.value;
    loadTodos();
  }, 160);
});

els.clearCompletedBtn.addEventListener('click', async () => {
  try {
    const res = await apiRequest('POST', '/api/todos/clear-completed');
    await loadTodos();
    if (res.deleted > 0) {
      showToast(`Cleared ${res.deleted} completed ${res.deleted === 1 ? 'task' : 'tasks'}`);
    }
  } catch (err) {
    showToast(err.message);
  }
});

els.toggleInspectorBtn.addEventListener('click', () => {
  const isOpen = !els.apiInspector.hidden;
  els.apiInspector.hidden = isOpen;
  els.toggleInspectorBtn.setAttribute('aria-expanded', String(!isOpen));
});

els.pingHealthBtn.addEventListener('click', async () => {
  try {
    await apiRequest('GET', '/api/health');
  } catch (err) {
    showToast(err.message);
  }
});

els.clearLogBtn.addEventListener('click', () => {
  state.apiLogs = [];
  state.selectedLogId = null;
  renderInspector();
});

document.addEventListener('keydown', (e) => {
  const tag = document.activeElement?.tagName;
  const inInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
  if (inInput) return;

  if (e.key === 'n' || e.key === 'N') {
    e.preventDefault();
    els.taskTitleInput.focus();
  } else if (e.key === '/') {
    e.preventDefault();
    els.searchInput.focus();
  }
});

renderDateHeader();
loadTodos();
