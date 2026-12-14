/* Shared accessible dialog & focus-trap utility for Yoyodyne multisite */
(function () {
  var FOCUSABLE = [
    'a[href]',
    'area[href]',
    'button:not([disabled])',
    'input:not([disabled]):not([type="hidden"])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    'iframe',
    '[tabindex]:not([tabindex="-1"])'
  ].join(',');

  var activeStack = [];

  function getFocusable(container) {
    if (!container) return [];
    return Array.prototype.slice.call(container.querySelectorAll(FOCUSABLE)).filter(function (el) {
      if (el.hidden) return false;
      var style = window.getComputedStyle(el);
      return style.display !== 'none' && style.visibility !== 'hidden';
    });
  }

  function handleKeydown(e) {
    if (!activeStack.length) return;
    var top = activeStack[activeStack.length - 1];
    if (e.key === 'Escape' && typeof top.onClose === 'function') {
      e.preventDefault();
      top.onClose();
      return;
    }
    if (e.key !== 'Tab') return;
    var items = getFocusable(top.el);
    if (!items.length) {
      e.preventDefault();
      return;
    }
    var first = items[0];
    var last = items[items.length - 1];
    if (e.shiftKey) {
      if (document.activeElement === first || !top.el.contains(document.activeElement)) {
        e.preventDefault();
        last.focus();
      }
    } else if (document.activeElement === last || !top.el.contains(document.activeElement)) {
      e.preventDefault();
      first.focus();
    }
  }

  document.addEventListener('keydown', handleKeydown);

  window.YoyoDialog = {
    open: function (el, opts) {
      if (!el) return;
      opts = opts || {};
      var prevFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      activeStack = activeStack.filter(function (item) { return item.el !== el; });
      activeStack.push({ el: el, prevFocus: prevFocus, onClose: opts.onClose || null });
      if (opts.lockScroll !== false) {
        document.body.style.overflow = 'hidden';
      }
      var target = opts.initialFocus || getFocusable(el)[0] || el;
      if (target && typeof target.focus === 'function') {
        if (!target.hasAttribute('tabindex') && target === el) {
          target.setAttribute('tabindex', '-1');
        }
        window.setTimeout(function () { target.focus(); }, 25);
      }
    },
    close: function (el) {
      var idx = -1;
      for (var i = activeStack.length - 1; i >= 0; i--) {
        if (activeStack[i].el === el) { idx = i; break; }
      }
      var entry = idx !== -1 ? activeStack.splice(idx, 1)[0] : null;
      if (!activeStack.length) {
        document.body.style.overflow = '';
      }
      if (entry && entry.prevFocus && document.body.contains(entry.prevFocus)) {
        try { entry.prevFocus.focus(); } catch (e) {}
      }
    }
  };
})();
