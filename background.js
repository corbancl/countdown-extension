// ============================================================
// background.js — Service Worker
// 负责：注册/更新 chrome.alarms，触发 chrome.notifications
// ============================================================

const STORAGE_KEY       = 'countdown_events';
const GLOBAL_NOTIFY_KEY = 'global_notify_enabled'; // 全局通知总开关

// ── 工具：计算某个事件的下次触发时间戳（毫秒） ──────────────
function getNextTriggerTime(event) {
  if (!event.notifyEnabled || !event.notifyTime) return null;

  const now = new Date();
  const [h, m] = event.notifyTime.split(':').map(Number);

  // 基准：事件目标日期 + 设定时间
  const base = new Date(event.date);
  base.setHours(h, m, 0, 0);

  if (!event.repeat || event.repeat === 'none') {
    // 不重复：只在目标日当天
    if (base.getTime() > now.getTime()) return base.getTime();
    return null; // 已过，不再触发
  }

  // 有重复：找下一个触发点（必须 > now）
  let candidate = new Date(base);

  for (let i = 0; i < 3660; i++) { // 最多搜索 3660 次
    if (candidate.getTime() > now.getTime()) return candidate.getTime();

    switch (event.repeat) {
      case 'daily':
        candidate.setDate(candidate.getDate() + 1);
        break;
      case 'weekly':
        candidate.setDate(candidate.getDate() + 7);
        break;
      case 'monthly':
        candidate.setMonth(candidate.getMonth() + 1);
        break;
      case 'yearly':
        candidate.setFullYear(candidate.getFullYear() + 1);
        break;
      default:
        return null;
    }
  }
  return null;
}

// ── 为单个事件注册/更新 alarm ────────────────────────────────
function scheduleAlarm(event) {
  const alarmName = `countdown_${event.id}`;
  // 先清除旧的
  chrome.alarms.clear(alarmName, () => {
    if (!event.notifyEnabled) return;
    const triggerTime = getNextTriggerTime(event);
    if (!triggerTime) return;

    chrome.alarms.create(alarmName, { when: triggerTime });
    console.log(`[Alarm] Scheduled "${event.name}" at ${new Date(triggerTime).toLocaleString()}`);
  });
}

// ── 为所有事件重新注册 alarms ────────────────────────────────
function rescheduleAll() {
  chrome.storage.local.get(STORAGE_KEY, (result) => {
    const events = result[STORAGE_KEY] || [];
    events.forEach(scheduleAlarm);
  });
}

// ── 计算倒数天数 ──────────────────────────────────────────────
function getDaysLeft(dateStr) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(dateStr);
  target.setHours(0, 0, 0, 0);
  return Math.round((target - today) / (1000 * 60 * 60 * 24));
}

// ── Alarm 触发 → 发送通知 ────────────────────────────────────
chrome.alarms.onAlarm.addListener((alarm) => {
  if (!alarm.name.startsWith('countdown_')) return;

  const eventId = alarm.name.replace('countdown_', '');

  // 先检查全局通知总开关
  chrome.storage.local.get([STORAGE_KEY, GLOBAL_NOTIFY_KEY], (result) => {
    const globalEnabled = result[GLOBAL_NOTIFY_KEY] !== false; // 默认开启
    if (!globalEnabled) {
      console.log('[Alarm] 全局通知已关闭，跳过通知');
      // 仍然需要处理重复事件的下次 alarm 注册
      const events = result[STORAGE_KEY] || [];
      const event = events.find(e => e.id === eventId);
      if (event && event.repeat && event.repeat !== 'none') {
        scheduleAlarm(event);
      }
      return;
    }

    const events = result[STORAGE_KEY] || [];
    const event = events.find(e => e.id === eventId);
    if (!event || !event.notifyEnabled) return;

    const days = getDaysLeft(event.date);
    let body = '';
    if (days === 0) {
      body = `🎉 就是今天！${event.name} 到了！`;
    } else if (days > 0) {
      body = `还有 ${days} 天，${event.name} 即将到来`;
    } else {
      body = `${event.name} 已经过去 ${Math.abs(days)} 天了`;
    }

    chrome.notifications.create(`notif_${event.id}_${Date.now()}`, {
      type: 'basic',
      iconUrl: 'icons/icon128.png',
      title: `📅 倒数日提醒 — ${event.emoji} ${event.name}`,
      message: body,
      priority: 2
    });

    // 如果有重复，注册下一次
    if (event.repeat && event.repeat !== 'none') {
      scheduleAlarm(event);
    }
  });
});

// ── 扩展安装/启动时重新注册所有 alarms ───────────────────────
chrome.runtime.onInstalled.addListener(rescheduleAll);
chrome.runtime.onStartup.addListener(rescheduleAll);

// ── 监听来自 popup 的消息 ─────────────────────────────────────
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'RESCHEDULE_ALL') {
    rescheduleAll();
    sendResponse({ ok: true });
  } else if (msg.type === 'SCHEDULE_ONE') {
    scheduleAlarm(msg.event);
    sendResponse({ ok: true });
  } else if (msg.type === 'CLEAR_ONE') {
    chrome.alarms.clear(`countdown_${msg.eventId}`, () => {
      sendResponse({ ok: true });
    });
    return true; // 异步响应
  } else if (msg.type === 'GLOBAL_NOTIFY_CHANGED') {
    // 全局通知开关变更，记录日志即可（alarm 不取消，仅在触发时检查开关状态）
    console.log(`[Global Notify] ${msg.enabled ? '已开启' : '已关闭'}`);
    sendResponse({ ok: true });
  }
});
