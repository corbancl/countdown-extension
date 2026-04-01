// ============================================================
// popup.js — 倒数日扩展主逻辑 v2.0
// 新增：时间选择、通知开关、重复周期（日/周/月/年）
// ============================================================

const STORAGE_KEY        = 'countdown_events';
const GLOBAL_NOTIFY_KEY  = 'global_notify_enabled'; // 全局通知总开关

// ── 状态 ─────────────────────────────────────────────────────
let events = [];
let editingId = null;
let deleteTargetId = null;
let selectedColor = '#FF6B6B';
let selectedEmoji = '🎯';
let selectedRepeat = 'none';
let globalNotifyEnabled = true; // 默认开启

// ── DOM 引用 ──────────────────────────────────────────────────
const eventList          = document.getElementById('eventList');
const emptyState         = document.getElementById('emptyState');
const btnNotifyGlobal    = document.getElementById('btnNotifyGlobal');
const btnAdd             = document.getElementById('btnAdd');
const modalOverlay   = document.getElementById('modalOverlay');
const deleteOverlay  = document.getElementById('deleteOverlay');
const modalTitle     = document.getElementById('modalTitle');
const eventNameInput = document.getElementById('eventName');
const eventDateInput = document.getElementById('eventDate');
const eventTimeInput = document.getElementById('eventTime');
const notifyEnabled  = document.getElementById('notifyEnabled');
const repeatGroup    = document.getElementById('repeatGroup');
const colorPicker    = document.getElementById('colorPicker');
const emojiPicker    = document.getElementById('emojiPicker');
const btnClose       = document.getElementById('btnClose');
const btnCancel      = document.getElementById('btnCancel');
const btnSave        = document.getElementById('btnSave');
const btnDeleteCancel  = document.getElementById('btnDeleteCancel');
const btnDeleteConfirm = document.getElementById('btnDeleteConfirm');
const deleteEventName  = document.getElementById('deleteEventName');
const todayDate        = document.getElementById('todayDate');

// ── 初始化 ────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', async () => {
  updateTodayDate();
  await loadGlobalNotify();
  await loadEvents();
  renderEvents();
  bindEvents();
});

// ── 今日日期显示 ──────────────────────────────────────────────
function updateTodayDate() {
  const now = new Date();
  const options = { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' };
  todayDate.textContent = `今天  ${now.toLocaleDateString('zh-CN', options)}`;
}

// ── 全局通知开关：读写 ────────────────────────────────────────
async function loadGlobalNotify() {
  return new Promise(resolve => {
    chrome.storage.local.get(GLOBAL_NOTIFY_KEY, result => {
      // 键不存在时默认为 true（开启）
      globalNotifyEnabled = result[GLOBAL_NOTIFY_KEY] !== false;
      updateGlobalNotifyUI();
      resolve();
    });
  });
}

async function saveGlobalNotify(enabled) {
  globalNotifyEnabled = enabled;
  updateGlobalNotifyUI();
  return new Promise(resolve => {
    chrome.storage.local.set({ [GLOBAL_NOTIFY_KEY]: enabled }, resolve);
  });
}

function updateGlobalNotifyUI() {
  if (globalNotifyEnabled) {
    btnNotifyGlobal.classList.add('notify-on');
    btnNotifyGlobal.classList.remove('notify-off');
    btnNotifyGlobal.title = '通知已开启，点击关闭全局提醒';
    eventList.classList.remove('notify-muted');
  } else {
    btnNotifyGlobal.classList.add('notify-off');
    btnNotifyGlobal.classList.remove('notify-on');
    btnNotifyGlobal.title = '通知已关闭，点击开启全局提醒';
    eventList.classList.add('notify-muted');
  }
}

// ── 加载 / 保存 ───────────────────────────────────────────────
async function loadEvents() {
  return new Promise(resolve => {
    chrome.storage.local.get(STORAGE_KEY, result => {
      events = result[STORAGE_KEY] || [];
      resolve();
    });
  });
}

async function saveEvents() {
  return new Promise(resolve => {
    chrome.storage.local.set({ [STORAGE_KEY]: events }, resolve);
  });
}

// ── 通知后台重新注册所有 alarms ───────────────────────────────
function notifyBackground() {
  if (chrome.runtime && chrome.runtime.sendMessage) {
    chrome.runtime.sendMessage({ type: 'RESCHEDULE_ALL' }, () => {
      // 忽略 lastError（预览环境无 background）
      const _ = chrome.runtime.lastError;
    });
  }
}

// ── 计算倒数天数 ──────────────────────────────────────────────
function getDaysLeft(dateStr) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(dateStr);
  target.setHours(0, 0, 0, 0);
  return Math.round((target - today) / (1000 * 60 * 60 * 24));
}

// ── 格式化日期 ────────────────────────────────────────────────
function formatDate(dateStr) {
  const d = new Date(dateStr);
  return d.toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' });
}

// ── 重复标签文字 ──────────────────────────────────────────────
const REPEAT_LABEL = {
  none:    '',
  daily:   '每天',
  weekly:  '每周',
  monthly: '每月',
  yearly:  '每年'
};

// ── 渲染事件列表 ──────────────────────────────────────────────
function renderEvents() {
  eventList.querySelectorAll('.event-card').forEach(c => c.remove());

  if (events.length === 0) {
    emptyState.style.display = 'flex';
    return;
  }
  emptyState.style.display = 'none';

  // 排序：今天 → 未来由近到远 → 已过由近到远
  const sorted = [...events].sort((a, b) => {
    const da = getDaysLeft(a.date), db = getDaysLeft(b.date);
    if (da === 0) return -1;
    if (db === 0) return 1;
    if (da > 0 && db > 0) return da - db;
    if (da < 0 && db < 0) return db - da;
    return da > 0 ? -1 : 1;
  });

  sorted.forEach(ev => eventList.appendChild(createEventCard(ev)));
}

// ── 创建单张卡片 ──────────────────────────────────────────────
function createEventCard(ev) {
  const days = getDaysLeft(ev.date);
  const card = document.createElement('div');
  card.className = 'event-card';
  card.dataset.id = ev.id;

  if (days === 0)       card.classList.add('today');
  else if (days < 0)    card.classList.add('past');
  else if (days <= 7)   card.classList.add('soon');
  else                  card.classList.add('upcoming');

  card.style.background  = hexToRgba(ev.color, 0.11);
  card.style.borderColor = hexToRgba(ev.color, 0.24);

  // 倒数文字
  let countdownNum, countdownLabel;
  if (days === 0) {
    countdownNum = '今天'; countdownLabel = '🎉 就是今天！';
  } else if (days > 0) {
    countdownNum = days; countdownLabel = '天后';
  } else {
    countdownNum = Math.abs(days); countdownLabel = '天前';
  }

  // 元数据标签
  const metaTags = [];
  if (ev.notifyEnabled && ev.notifyTime) {
    metaTags.push(`<span class="event-meta-tag notify-on">🔔 ${ev.notifyTime}</span>`);
  }
  if (ev.repeat && ev.repeat !== 'none' && REPEAT_LABEL[ev.repeat]) {
    metaTags.push(`<span class="event-meta-tag repeat-tag">🔁 ${REPEAT_LABEL[ev.repeat]}</span>`);
  }

  card.innerHTML = `
    <div class="color-bar"></div>
    <div class="event-card-inner">
      <div class="event-emoji">${ev.emoji}</div>
      <div class="event-info">
        <div class="event-name">${escapeHtml(ev.name)}</div>
        <div class="event-meta">
          <span>${formatDate(ev.date)}</span>
          ${metaTags.join('')}
        </div>
      </div>
      <div class="event-countdown">
        <div class="countdown-number">${countdownNum}</div>
        <div class="countdown-label">${countdownLabel}</div>
      </div>
    </div>
    <div class="event-actions">
      <button class="btn-action btn-edit" data-id="${ev.id}" title="编辑">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
          <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
          <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
        </svg>
      </button>
      <button class="btn-action btn-trash" data-id="${ev.id}" title="删除">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
          <polyline points="3 6 5 6 21 6"/>
          <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
          <path d="M10 11v6M14 11v6"/>
          <path d="M9 6V4h6v2"/>
        </svg>
      </button>
    </div>
  `;

  // 用 JS 直接设置样式（CSP 合规：JS 操作 element.style 不受限制）
  card.querySelector('.color-bar').style.background = ev.color;

  const numEl = card.querySelector('.countdown-number');
  if (days === 0) {
    numEl.style.color = ev.color;
    numEl.style.fontSize = '17px';
  } else if (days > 7 || days < 0) {
    numEl.style.color = ev.color;
  }

  return card;
}

// ── 事件绑定 ──────────────────────────────────────────────────
function bindEvents() {
  // 全局通知总开关
  btnNotifyGlobal.addEventListener('click', async () => {
    const newState = !globalNotifyEnabled;
    await saveGlobalNotify(newState);
    // 通知后台同步状态
    if (chrome.runtime && chrome.runtime.sendMessage) {
      chrome.runtime.sendMessage({ type: 'GLOBAL_NOTIFY_CHANGED', enabled: newState }, () => {
        const _ = chrome.runtime.lastError;
      });
    }
    showToast(newState ? '🔔 全局通知已开启' : '🔕 全局通知已关闭');
  });

  btnAdd.addEventListener('click', () => openModal());
  btnClose.addEventListener('click', closeModal);
  btnCancel.addEventListener('click', closeModal);
  modalOverlay.addEventListener('click', e => { if (e.target === modalOverlay) closeModal(); });
  btnSave.addEventListener('click', saveEvent);

  // 颜色
  colorPicker.addEventListener('click', e => {
    const opt = e.target.closest('.color-option');
    if (!opt) return;
    colorPicker.querySelectorAll('.color-option').forEach(o => o.classList.remove('selected'));
    opt.classList.add('selected');
    selectedColor = opt.dataset.color;
  });

  // Emoji
  emojiPicker.addEventListener('click', e => {
    const opt = e.target.closest('.emoji-option');
    if (!opt) return;
    emojiPicker.querySelectorAll('.emoji-option').forEach(o => o.classList.remove('selected'));
    opt.classList.add('selected');
    selectedEmoji = opt.dataset.emoji;
  });

  // 重复选项
  document.getElementById('repeatOptions').addEventListener('click', e => {
    const btn = e.target.closest('.repeat-btn');
    if (!btn) return;
    document.querySelectorAll('.repeat-btn').forEach(b => b.classList.remove('selected'));
    btn.classList.add('selected');
    selectedRepeat = btn.dataset.repeat;
  });

  // 通知开关 → 折叠/展开重复选项
  notifyEnabled.addEventListener('change', () => {
    updateRepeatGroupVisibility();
  });

  // 列表操作
  eventList.addEventListener('click', e => {
    const editBtn  = e.target.closest('.btn-edit');
    const trashBtn = e.target.closest('.btn-trash');
    if (editBtn)  { e.stopPropagation(); openModal(editBtn.dataset.id); }
    else if (trashBtn) { e.stopPropagation(); openDeleteConfirm(trashBtn.dataset.id); }
  });

  // 删除确认
  btnDeleteCancel.addEventListener('click', closeDeleteConfirm);
  deleteOverlay.addEventListener('click', e => { if (e.target === deleteOverlay) closeDeleteConfirm(); });
  btnDeleteConfirm.addEventListener('click', confirmDelete);

  // Enter 快捷键
  eventNameInput.addEventListener('keydown', e => { if (e.key === 'Enter') saveEvent(); });
}

// ── 通知开关联动重复组显示 ────────────────────────────────────
function updateRepeatGroupVisibility() {
  const enabled = notifyEnabled.checked;
  if (enabled) {
    repeatGroup.classList.remove('collapsed');
    repeatGroup.style.maxHeight = '';
    repeatGroup.style.opacity = '';
  } else {
    repeatGroup.style.maxHeight = '0';
    repeatGroup.style.opacity = '0';
    repeatGroup.style.overflow = 'hidden';
    repeatGroup.style.transition = 'max-height .3s ease, opacity .3s ease';
  }
}

// ── 打开弹窗 ──────────────────────────────────────────────────
function openModal(editId = null) {
  editingId = editId;
  modalTitle.textContent = editId ? '编辑事件' : '添加事件';

  if (editId) {
    const ev = events.find(e => e.id === editId);
    if (!ev) return;
    eventNameInput.value     = ev.name;
    eventDateInput.value     = ev.date;
    eventTimeInput.value     = ev.notifyTime || '09:00';
    notifyEnabled.checked    = !!ev.notifyEnabled;
    selectedColor            = ev.color;
    selectedEmoji            = ev.emoji;
    selectedRepeat           = ev.repeat || 'none';
  } else {
    eventNameInput.value  = '';
    eventDateInput.value  = formatDateInput(new Date());
    eventTimeInput.value  = '09:00';
    notifyEnabled.checked = true;
    selectedColor         = '#FF6B6B';
    selectedEmoji         = '🎯';
    selectedRepeat        = 'none';
  }

  // 同步颜色
  colorPicker.querySelectorAll('.color-option').forEach(o => {
    o.classList.toggle('selected', o.dataset.color === selectedColor);
  });
  // 同步 emoji
  emojiPicker.querySelectorAll('.emoji-option').forEach(o => {
    o.classList.toggle('selected', o.dataset.emoji === selectedEmoji);
  });
  // 同步重复
  document.querySelectorAll('.repeat-btn').forEach(b => {
    b.classList.toggle('selected', b.dataset.repeat === selectedRepeat);
  });

  updateRepeatGroupVisibility();

  modalOverlay.classList.add('active');
  setTimeout(() => eventNameInput.focus(), 80);
}

// ── 关闭弹窗 ──────────────────────────────────────────────────
function closeModal() {
  modalOverlay.classList.remove('active');
  editingId = null;
}

// ── 保存事件 ──────────────────────────────────────────────────
async function saveEvent() {
  const name = eventNameInput.value.trim();
  const date = eventDateInput.value;
  const time = eventTimeInput.value || '09:00';
  const notify = notifyEnabled.checked;
  const repeat = selectedRepeat;

  if (!name) { showToast('请输入事件名称'); eventNameInput.focus(); return; }
  if (!date) { showToast('请选择目标日期'); eventDateInput.focus(); return; }

  if (editingId) {
    const idx = events.findIndex(e => e.id === editingId);
    if (idx !== -1) {
      events[idx] = {
        ...events[idx],
        name, date,
        notifyTime: time,
        notifyEnabled: notify,
        repeat,
        color: selectedColor,
        emoji: selectedEmoji
      };
    }
    showToast('✅ 已更新');
  } else {
    events.push({
      id: Date.now().toString(),
      name, date,
      notifyTime: time,
      notifyEnabled: notify,
      repeat,
      color: selectedColor,
      emoji: selectedEmoji,
      createdAt: new Date().toISOString()
    });
    showToast('✅ 已添加');
  }

  await saveEvents();
  notifyBackground();
  closeModal();
  renderEvents();
}

// ── 删除确认 ──────────────────────────────────────────────────
function openDeleteConfirm(id) {
  deleteTargetId = id;
  const ev = events.find(e => e.id === id);
  if (!ev) return;
  deleteEventName.textContent = ev.name;
  deleteOverlay.classList.add('active');
}

function closeDeleteConfirm() {
  deleteOverlay.classList.remove('active');
  deleteTargetId = null;
}

async function confirmDelete() {
  if (!deleteTargetId) return;
  // 通知后台清除 alarm
  if (chrome.runtime && chrome.runtime.sendMessage) {
    chrome.runtime.sendMessage({ type: 'CLEAR_ONE', eventId: deleteTargetId }, () => {
      const _ = chrome.runtime.lastError;
    });
  }
  events = events.filter(e => e.id !== deleteTargetId);
  await saveEvents();
  closeDeleteConfirm();
  renderEvents();
  showToast('🗑️ 已删除');
}

// ── 工具函数 ──────────────────────────────────────────────────
function formatDateInput(date) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0')
  ].join('-');
}

function hexToRgba(hex, alpha) {
  const r = parseInt(hex.slice(1,3), 16);
  const g = parseInt(hex.slice(3,5), 16);
  const b = parseInt(hex.slice(5,7), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

function escapeHtml(str) {
  const d = document.createElement('div');
  d.appendChild(document.createTextNode(str));
  return d.innerHTML;
}

let toastTimer = null;
function showToast(msg) {
  let toast = document.querySelector('.toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.className = 'toast';
    document.body.appendChild(toast);
  }
  toast.textContent = msg;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 2200);
}
