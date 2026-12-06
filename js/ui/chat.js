const PERSIAN_RE = /[\u0600-\u06FF]/;
const MAX_CLIENT_MESSAGES = 80;
const MAX_MESSAGE_LENGTH = 200;
const CLIENT_RATE_LIMIT_MS = 950;

const MAP_SHORT_BADGES = {
  map1: { short: 'M1', title: 'Outpost Alpha' },
  map2: { short: 'M2', title: 'Dark Zone' },
  map3: { short: 'M3', title: 'Industrial' },
};

function formatTimeHHMM(ts) {
  const d = new Date(Number(ts) || Date.now());
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

/**
 * Lightweight, XSS-safe, responsive Global Chat controller.
 * - Shares the existing NetworkClient WebSocket across all 3 maps.
 * - Zero DOM mutations while closed (queues messages + updates unread badge).
 * - Smart auto-scroll + "New messages" jump pill when reading history.
 * - Full Persian (RTL + Vazirmatn) & English/Unicode support.
 * - Mobile virtual keyboard aware via visualViewport.
 */
export class ChatManager {
  constructor(game) {
    this.game = game;
    this.isOpen = false;
    this.isExpanded = false;
    this.unreadCount = 0;
    this._lastSendAt = 0;
    this._feedbackTimer = null;

    this._seenIds = new Set();
    this._seenOrder = [];
    this._pendingQueue = [];

    // DOM references
    this.toggleBtn = document.getElementById('hud-chat-btn');
    this.unreadBadge = document.getElementById('chat-unread-badge');
    this.panelEl = document.getElementById('chat-panel');
    this.statusDotEl = document.getElementById('chat-status-dot');
    this.resizeBtn = document.getElementById('chat-resize-btn');
    this.closeBtn = document.getElementById('chat-close-btn');
    this.messagesEl = document.getElementById('chat-messages');
    this.emptyEl = document.getElementById('chat-empty-hint');
    this.jumpBtn = document.getElementById('chat-jump-btn');
    this.feedbackEl = document.getElementById('chat-feedback');
    this.formEl = document.getElementById('chat-form');
    this.inputEl = document.getElementById('chat-input');
    this.sendBtn = document.getElementById('chat-send-btn');

    this._boundListeners = [];
    this._bindEvents();
    this._updateUnreadBadge();
    this.setConnectionStatus(false);
  }

  _addListener(target, event, handler, options) {
    if (!target) return;
    target.addEventListener(event, handler, options);
    this._boundListeners.push({ target, event, handler, options });
  }

  _bindEvents() {
    // Top HUD chat button
    this._addListener(this.toggleBtn, 'click', (e) => {
      e.stopPropagation();
      this.toggle();
    });

    // Header buttons
    this._addListener(this.closeBtn, 'click', (e) => {
      e.stopPropagation();
      this.close();
    });

    this._addListener(this.resizeBtn, 'click', (e) => {
      e.stopPropagation();
      this.isExpanded = !this.isExpanded;
      if (this.panelEl) {
        this.panelEl.classList.toggle('expanded', this.isExpanded);
      }
      if (this.resizeBtn) {
        this.resizeBtn.textContent = this.isExpanded ? '▾' : '▴';
        this.resizeBtn.title = this.isExpanded ? 'Compact size' : 'Expand size';
      }
      this._syncViewportLayout();
    });

    // Jump to latest button
    this._addListener(this.jumpBtn, 'click', (e) => {
      e.stopPropagation();
      this._scrollToBottom();
      this._hideJumpBtn();
    });

    // Scroll tracking for smart auto-scroll
    this._addListener(
      this.messagesEl,
      'scroll',
      () => {
        if (this._isNearBottom()) {
          this._hideJumpBtn();
        }
      },
      { passive: true }
    );

    // Prevent clicks/touches/wheel inside chat panel from bleeding into game canvas
    const stopBubble = (e) => e.stopPropagation();
    ['pointerdown', 'mousedown', 'touchstart', 'wheel'].forEach((ev) => {
      this._addListener(this.panelEl, ev, stopBubble, { passive: true });
    });

    // Form submit (Enter key or Send button)
    this._addListener(this.formEl, 'submit', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this._trySendCurrentInput();
    });

    // Input key handling (ESC closes chat, Enter submits, block game hotkeys)
    this._addListener(this.inputEl, 'keydown', (e) => {
      if (e.key === 'Escape' || e.code === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this.close();
        return;
      }
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        this._trySendCurrentInput();
        return;
      }
      e.stopPropagation();
    });

    this._addListener(this.inputEl, 'keyup', (e) => {
      e.stopPropagation();
    });

    // Adjust layout on input focus/blur (mobile soft keyboard)
    this._addListener(this.inputEl, 'focus', () => {
      this._syncViewportLayout();
      setTimeout(() => this._syncViewportLayout(), 160);
      setTimeout(() => this._syncViewportLayout(), 350);
    });
    this._addListener(this.inputEl, 'blur', () => {
      setTimeout(() => this._syncViewportLayout(), 120);
    });

    // Global capture-phase shortcut handler for T and ESC while in-game
    this._addListener(
      window,
      'keydown',
      (e) => {
        if (!this.game || (this.game.menu && this.game.menu.active)) return;
        if (this.game.input && this.game.input.onKeyCapture) return;

        const activeEl = document.activeElement;
        const isTypingInOtherInput =
          activeEl &&
          activeEl !== this.inputEl &&
          (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA' || activeEl.isContentEditable);
        if (isTypingInOtherInput) return;

        // ESC always closes chat if open (without opening pause menu)
        if (this.isOpen && (e.code === 'Escape' || e.key === 'Escape')) {
          e.preventDefault();
          e.stopPropagation();
          this.close();
          return;
        }

        // T toggles chat (when closed, or when open & input is not focused)
        if (e.code === 'KeyT' && !e.ctrlKey && !e.altKey && !e.metaKey) {
          if (!this.isOpen) {
            // Do not open chat if pause/inventory/net modal is open
            if (this.game.pauseOpen || this.game.inventoryOpen) return;
            e.preventDefault();
            e.stopPropagation();
            this.open(true);
            return;
          }
          if (activeEl !== this.inputEl) {
            e.preventDefault();
            e.stopPropagation();
            this.close();
          }
        }
      },
      true
    );

    // VisualViewport listeners for mobile soft keyboard & orientation changes
    const onViewportChange = () => {
      if (this.isOpen) this._syncViewportLayout();
    };
    this._addListener(window, 'resize', onViewportChange);
    this._addListener(window, 'orientationchange', () => setTimeout(onViewportChange, 150));
    if (window.visualViewport) {
      this._addListener(window.visualViewport, 'resize', onViewportChange);
      this._addListener(window.visualViewport, 'scroll', onViewportChange);
    }
  }

  setConnectionStatus(connected, reconnecting = false) {
    if (this.statusDotEl) {
      this.statusDotEl.classList.toggle('online', Boolean(connected));
      this.statusDotEl.classList.toggle('reconnecting', Boolean(!connected && reconnecting));
    }
    if (this.inputEl) {
      this.inputEl.placeholder = connected
        ? 'Message... / پیام بنویسید...'
        : reconnecting
        ? 'Reconnecting... / در حال اتصال مجدد...'
        : 'Offline mode (connect to chat)';
    }
  }

  toggle() {
    if (this.isOpen) this.close();
    else this.open(true);
  }

  open(focusInput = true) {
    if (this.isOpen) {
      if (focusInput && this.inputEl) this.inputEl.focus({ preventScroll: true });
      return;
    }
    this.isOpen = true;

    // Immediately clear any held game movement/action keys and block game input
    if (this.game && this.game.input) {
      this.game.input.blocked = true;
      this.game.input.clearAll();
    }

    if (this.panelEl) {
      this.panelEl.classList.remove('hidden');
    }
    if (this.toggleBtn) {
      this.toggleBtn.classList.add('active');
      this.toggleBtn.setAttribute('aria-expanded', 'true');
    }

    this.unreadCount = 0;
    this._updateUnreadBadge();

    // Flush queued messages rendered lazily while panel was closed
    this._flushPendingQueue();
    this._scrollToBottom();
    this._hideJumpBtn();
    this._syncViewportLayout();

    if (focusInput && this.inputEl) {
      // Small rAF ensures element is visible before focusing
      requestAnimationFrame(() => {
        if (this.isOpen && this.inputEl) {
          this.inputEl.focus({ preventScroll: true });
        }
      });
    }
  }

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;

    if (this.inputEl && document.activeElement === this.inputEl) {
      this.inputEl.blur();
    }
    if (this.panelEl) {
      this.panelEl.classList.add('hidden');
      this.panelEl.classList.remove('keyboard-open');
      this.panelEl.style.top = '';
      this.panelEl.style.bottom = '';
      this.panelEl.style.height = '';
      this.panelEl.style.maxHeight = '';
    }
    if (this.toggleBtn) {
      this.toggleBtn.classList.remove('active');
      this.toggleBtn.setAttribute('aria-expanded', 'false');
    }
    if (this.game && this.game.input) {
      this.game.input.blocked = false;
      this.game.input.clearAll();
      this.game.input.focusCanvas();
    }
  }

  applyHistory(messages) {
    if (!Array.isArray(messages) || messages.length === 0) return;
    const fresh = [];
    for (const m of messages) {
      if (!m || !m.id || this._seenIds.has(m.id)) continue;
      this._recordSeenId(m.id);
      fresh.push(m);
    }
    if (fresh.length === 0) return;

    if (!this.isOpen) {
      for (const m of fresh) {
        this._pendingQueue.push(m);
        if (this._pendingQueue.length > MAX_CLIENT_MESSAGES) {
          this._pendingQueue.shift();
        }
      }
      return;
    }

    const wasNearBottom = this._isNearBottom();
    this._appendMessagesBatch(fresh);
    if (wasNearBottom) {
      this._scrollToBottom();
    }
  }

  receiveMessage(msg) {
    if (!msg || !msg.id) return;
    if (this._seenIds.has(msg.id)) return;
    this._recordSeenId(msg.id);

    const isSelf = msg.kind === 'player' && this.game?.net?.localId && msg.senderId === this.game.net.localId;

    if (!this.isOpen) {
      this._pendingQueue.push(msg);
      if (this._pendingQueue.length > MAX_CLIENT_MESSAGES) {
        this._pendingQueue.shift();
      }
      if (msg.kind === 'player' && !isSelf) {
        this.unreadCount += 1;
        this._updateUnreadBadge();
      }
      return;
    }

    const wasNearBottom = this._isNearBottom();
    this._appendMessagesBatch([msg]);

    if (wasNearBottom || isSelf) {
      this._scrollToBottom();
      this._hideJumpBtn();
    } else if (msg.kind === 'player') {
      this._showJumpBtn();
    }
  }

  handleServerError(err) {
    if (!err) return;
    this.showFeedback(err.message || 'Could not send message.', 'error');
  }

  showFeedback(text, kind = 'warn') {
    if (!this.feedbackEl) return;
    this.feedbackEl.textContent = text;
    this.feedbackEl.className = `chat-feedback ${kind}`;
    if (this._feedbackTimer) clearTimeout(this._feedbackTimer);
    this._feedbackTimer = setTimeout(() => {
      if (this.feedbackEl) {
        this.feedbackEl.textContent = '';
        this.feedbackEl.className = 'chat-feedback hidden';
      }
    }, 2600);
  }

  _trySendCurrentInput() {
    if (!this.inputEl) return;
    const raw = this.inputEl.value;
    const text = raw.replace(/[\r\n\t]+/g, ' ').trim();
    if (!text) {
      this.inputEl.value = '';
      return;
    }
    if (text.length > MAX_MESSAGE_LENGTH) {
      this.showFeedback(`Max ${MAX_MESSAGE_LENGTH} characters allowed.`, 'error');
      return;
    }
    if (!this.game?.net?.connected) {
      this.showFeedback('Not connected to online server.', 'error');
      return;
    }
    const now = Date.now();
    if (now - this._lastSendAt < CLIENT_RATE_LIMIT_MS) {
      this.showFeedback('Please wait 1 second between messages.', 'warn');
      return;
    }

    const sent = this.game.net.sendChat(text);
    if (sent) {
      this._lastSendAt = now;
      this.inputEl.value = '';
      this._scrollToBottom();
    }
  }

  _recordSeenId(id) {
    this._seenIds.add(id);
    this._seenOrder.push(id);
    while (this._seenOrder.length > 300) {
      const oldest = this._seenOrder.shift();
      this._seenIds.delete(oldest);
    }
  }

  _flushPendingQueue() {
    if (this._pendingQueue.length === 0) return;
    const batch = this._pendingQueue;
    this._pendingQueue = [];
    this._appendMessagesBatch(batch);
  }

  _appendMessagesBatch(list) {
    if (!this.messagesEl || list.length === 0) return;
    if (this.emptyEl) this.emptyEl.classList.add('hidden');

    const frag = document.createDocumentFragment();
    for (const msg of list) {
      frag.appendChild(this._createMessageNode(msg));
    }
    this.messagesEl.appendChild(frag);

    // Trim oldest DOM nodes to keep memory & layout lightweight
    while (this.messagesEl.children.length > MAX_CLIENT_MESSAGES + 1) {
      const first = this.messagesEl.firstElementChild;
      if (first && first !== this.emptyEl) {
        first.remove();
      } else if (first && first.nextElementSibling) {
        first.nextElementSibling.remove();
      } else {
        break;
      }
    }
  }

  _createMessageNode(msg) {
    const row = document.createElement('div');

    if (msg.kind === 'system') {
      row.className = `chat-row system ${msg.subtype || 'info'}`;

      const timeSpan = document.createElement('span');
      timeSpan.className = 'chat-time';
      timeSpan.textContent = formatTimeHHMM(msg.ts);

      const textSpan = document.createElement('span');
      textSpan.className = 'chat-sys-text';
      textSpan.setAttribute('dir', 'auto');
      textSpan.textContent = `• ${msg.text || ''}`;

      row.appendChild(timeSpan);
      row.appendChild(textSpan);
      return row;
    }

    row.className = 'chat-row player';

    const meta = document.createElement('span');
    meta.className = 'chat-meta';

    const timeSpan = document.createElement('span');
    timeSpan.className = 'chat-time';
    timeSpan.textContent = formatTimeHHMM(msg.ts);
    meta.appendChild(timeSpan);

    const mapInfo = MAP_SHORT_BADGES[msg.mapId];
    if (mapInfo) {
      const mapTag = document.createElement('span');
      mapTag.className = `chat-map-tag ${msg.mapId}`;
      mapTag.textContent = mapInfo.short;
      mapTag.title = mapInfo.title;
      meta.appendChild(mapTag);
    }

    const nameSpan = document.createElement('span');
    nameSpan.className = `chat-author${PERSIAN_RE.test(msg.name || '') ? ' fa-name' : ''}`;
    nameSpan.style.color = msg.color || '#4fd2ff';
    nameSpan.setAttribute('dir', 'auto');
    nameSpan.textContent = msg.name || 'Survivor';

    const sepSpan = document.createElement('span');
    sepSpan.className = 'chat-sep';
    sepSpan.textContent = ':';

    const bodySpan = document.createElement('span');
    const isFa = PERSIAN_RE.test(msg.text || '');
    bodySpan.className = `chat-text${isFa ? ' rtl-text' : ''}`;
    bodySpan.setAttribute('dir', 'auto');
    bodySpan.textContent = msg.text || '';

    row.appendChild(meta);
    row.appendChild(nameSpan);
    row.appendChild(sepSpan);
    row.appendChild(bodySpan);
    return row;
  }

  _isNearBottom() {
    if (!this.messagesEl) return true;
    const { scrollHeight, scrollTop, clientHeight } = this.messagesEl;
    return scrollHeight - scrollTop - clientHeight < 34;
  }

  _scrollToBottom() {
    if (!this.messagesEl) return;
    this.messagesEl.scrollTop = this.messagesEl.scrollHeight;
  }

  _showJumpBtn() {
    if (this.jumpBtn) this.jumpBtn.classList.remove('hidden');
  }

  _hideJumpBtn() {
    if (this.jumpBtn) this.jumpBtn.classList.add('hidden');
  }

  _updateUnreadBadge() {
    if (!this.unreadBadge) return;
    if (this.unreadCount <= 0) {
      this.unreadBadge.classList.add('hidden');
      this.unreadBadge.textContent = '';
    } else {
      this.unreadBadge.classList.remove('hidden');
      this.unreadBadge.textContent = this.unreadCount > 99 ? '99+' : String(this.unreadCount);
    }
  }

  _syncViewportLayout() {
    if (!this.panelEl || !this.isOpen) return;
    const isMobile = window.innerWidth <= 900 || window.innerHeight <= 520 || this.game?.touch?.isTouch;
    if (!isMobile) {
      this.panelEl.classList.remove('keyboard-open');
      this.panelEl.style.top = '';
      this.panelEl.style.bottom = '';
      this.panelEl.style.height = '';
      this.panelEl.style.maxHeight = '';
      return;
    }

    const vv = window.visualViewport;
    const vvHeight = vv ? vv.height : window.innerHeight;
    const vvOffsetTop = vv ? vv.offsetTop : 0;
    const keyboardOpen = vv && vvHeight < window.innerHeight * 0.82;

    if (keyboardOpen) {
      this.panelEl.classList.add('keyboard-open');
      const avail = Math.max(120, Math.floor(vvHeight - 12));
      const targetH = Math.min(avail, Math.max(150, Math.round(vvHeight * 0.78)));
      this.panelEl.style.top = `${Math.round(vvOffsetTop + 6)}px`;
      this.panelEl.style.bottom = 'auto';
      this.panelEl.style.height = `${targetH}px`;
      this.panelEl.style.maxHeight = `${avail}px`;
      this._scrollToBottom();
    } else {
      this.panelEl.classList.remove('keyboard-open');
      this.panelEl.style.top = '';
      this.panelEl.style.bottom = '';
      this.panelEl.style.height = '';
      this.panelEl.style.maxHeight = '';
    }
  }

  destroy() {
    this.close();
    if (this._feedbackTimer) {
      clearTimeout(this._feedbackTimer);
      this._feedbackTimer = null;
    }
    for (const { target, event, handler, options } of this._boundListeners) {
      target.removeEventListener(event, handler, options);
    }
    this._boundListeners = [];
  }
}
