(function () {
  var layerHud = document.querySelector('[data-layer-hud="1"]');
  var bomPanel = document.getElementById('bom-panel');
  var togglesEl = document.getElementById('layer-toggles');
  var telemetryEl = document.getElementById('werkstatt-telemetry');
  var layers = window.WERKSTATT_LAYERS || [];
  if (!layerHud || !bomPanel || !togglesEl) return;

  var selectedSubLayers = [];
  var bom = initializeBom();

  function initializeBom() {
    var BOM_KEY = 'werkstatt_bom_v1';
    var SYNC_KEY = 'werkstatt_bom_sync_visible_v1';
    var base = window.WERKSTATT_BOM || [];
    var items = JSON.parse(JSON.stringify(base));
    var btn = document.getElementById('toggle-bom-btn');
    var body = document.getElementById('bom-body');
    var list = document.getElementById('bom-list');
    var badge = document.getElementById('bom-total-badge');
    var projectTotal = document.getElementById('bom-project-total');
    var search = document.getElementById('bom-search');
    var exp = document.getElementById('bom-export');
    var rst = document.getElementById('bom-reset');
    var syncVisible = document.getElementById('bom-sync-visible');
    var adjustPercent = document.getElementById('bom-adjust-percent');
    var adjustApply = document.getElementById('bom-adjust-apply');
    var adjustStatus = document.getElementById('bom-adjust-status');
    if (!btn || !body) return null;

    try {
      var savedItems = localStorage.getItem(BOM_KEY);
      if (savedItems) {
        var savedRows = JSON.parse(savedItems);
        if (Array.isArray(savedRows)) {
          items = base.map(function (item) {
            var savedRow = savedRows.find(function (row) { return row && row.id === item.id; }) || {};
            return Object.assign({}, item, savedRow, {
              systemId: item.systemId,
              subLayerId: item.subLayerId
            });
          });
        }
      }
    } catch (error) {
      console.error('Unable to load saved Werkstatt BOM values.', error);
    }
    try {
      syncVisible.checked = localStorage.getItem(SYNC_KEY) !== 'false';
    } catch (error) {
      console.error('Unable to load Werkstatt BOM layer-sync preference.', error);
    }

    btn.addEventListener('click', function () {
      var hidden = body.classList.toggle('hidden');
      btn.textContent = hidden ? 'Show' : 'Hide';
    });

    function fmt(value) {
      return '$' + Number(value || 0).toLocaleString(undefined, { maximumFractionDigits: 0 });
    }

    function totalFor(entries) {
      return entries.reduce(function (total, item) {
        return total + (+item.qty || 0) * (+item.unitCost || 0);
      }, 0);
    }

    function saveItems() {
      try {
        localStorage.setItem(BOM_KEY, JSON.stringify(items));
      } catch (error) {
        console.error('Unable to save Werkstatt BOM values.', error);
      }
    }

    function activeItems() {
      if (!syncVisible.checked) return items;
      return items.filter(function (item) { return selectedSubLayers.indexOf(item.subLayerId) !== -1; });
    }

    function render() {
      var query = (search.value || '').toLowerCase();
      var selectedItems = activeItems();
      var categories = {};
      badge.textContent = fmt(totalFor(selectedItems));
      projectTotal.textContent = 'Project: ' + fmt(totalFor(items));
      selectedItems.forEach(function (item) {
        if (query && !(item.item + ' ' + item.cat).toLowerCase().includes(query)) return;
        (categories[item.cat] = categories[item.cat] || []).push({ item: item, index: items.indexOf(item) });
      });
      function escAttr(str) {
        return String(str || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      }
      list.innerHTML = Object.keys(categories).map(function (category) {
        return '<div class="wk-bom-cat"><div class="wk-bom-cat-title">' +
          escAttr(category) + '</div>' + categories[category].map(function (row) {
            var item = row.item;
            var subtotal = (+item.qty || 0) * (+item.unitCost || 0);
            var safeName = escAttr(item.item);
            return '<div class="wk-bom-item"><div class="wk-bom-item-top"><span class="wk-bom-item-name">' +
              safeName + '</span><span class="wk-bom-item-sub">' + fmt(subtotal) +
              '</span></div><div class="wk-bom-item-edit"><input data-i="' +
              row.index + '" data-f="qty" type="number" step="any" aria-label="Quantity for ' + safeName + '" value="' + item.qty +
              '" class="wk-input wk-input--sm"/><span>' +
              escAttr(item.unit) + ' × $</span><input data-i="' + row.index + '" data-f="unitCost" type="number" step="any" aria-label="Unit cost in dollars for ' + safeName + '" value="' +
              item.unitCost + '" class="wk-input wk-input--md"/></div></div>';
          }).join('') + '</div>';
      }).join('') || '<div class="wk-bom-empty">No BOM items in the active layer selection.</div>';
      list.querySelectorAll('input').forEach(function (input) {
        input.addEventListener('change', function () {
          items[+input.dataset.i][input.dataset.f] = parseFloat(input.value) || 0;
          saveItems();
          render();
        });
      });
    }

    function exportCsv() {
      var rows = ['Category,Item,Qty,Unit,UnitCost,Total'].concat(activeItems().map(function (item) {
        return [item.cat, item.item, item.qty, item.unit, item.unitCost, (+item.qty || 0) * (+item.unitCost || 0)]
          .map(function (value) { return '"' + String(value).replace(/"/g, '""') + '"'; }).join(',');
      }));
      var url = URL.createObjectURL(new Blob([rows.join('\n')], { type: 'text/csv' }));
      var anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'werkstatt-bom.csv';
      anchor.click();
      window.setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    }

    search.addEventListener('input', render);
    syncVisible.addEventListener('change', function () {
      try {
        localStorage.setItem(SYNC_KEY, String(syncVisible.checked));
      } catch (error) {
        console.error('Unable to save Werkstatt BOM layer-sync preference.', error);
      }
      render();
    });
    adjustApply.addEventListener('click', function () {
      var percentage = parseFloat(adjustPercent.value);
      if (!Number.isFinite(percentage) || percentage <= -100) {
        adjustStatus.textContent = 'Enter a percentage greater than -100%.';
        adjustStatus.classList.remove('hidden');
        return;
      }
      var selected = items.filter(function (item) { return selectedSubLayers.indexOf(item.subLayerId) !== -1; });
      if (!selected.length) {
        adjustStatus.textContent = 'Select visible layers with BOM items before applying an adjustment.';
        adjustStatus.classList.remove('hidden');
        return;
      }
      selected.forEach(function (item) {
        item.unitCost = Math.round(item.unitCost * (1 + percentage / 100) * 100) / 100;
      });
      saveItems();
      adjustStatus.textContent = 'Applied ' + (percentage > 0 ? '+' : '') + percentage + '% to ' + selected.length + ' selected BOM item(s).';
      adjustStatus.classList.remove('hidden');
      render();
    });
    rst.addEventListener('click', function () {
      try {
        localStorage.removeItem(BOM_KEY);
        items = JSON.parse(JSON.stringify(base));
        render();
      } catch (error) {
        console.error('Unable to reset Werkstatt BOM values.', error);
      }
    });
    exp.addEventListener('click', exportCsv);
    window.addEventListener('werkstatt:layers-changed', function (event) {
      selectedSubLayers = event.detail.subLayerIds;
      render();
    });
    render();
    return { badge: badge };
  }

  var drawerBackdrop = document.getElementById('werkstatt-drawer-backdrop');
  var drawerTabs = [];

  function syncDrawerState() {
    var anyOpenMobile = window.innerWidth < 960 && (!layerHud.classList.contains('drawer-closed') || !bomPanel.classList.contains('drawer-closed'));
    if (drawerBackdrop) drawerBackdrop.hidden = !anyOpenMobile;
    drawerTabs.forEach(function (item) {
      var isOpen = !item.panel.classList.contains('drawer-closed');
      item.tab.setAttribute('aria-expanded', String(isOpen));
    });
  }

  function addEdgeTab(panel, label, startClosed) {
    var tab = document.createElement('button');
    tab.type = 'button';
    tab.className = 'drawer-edge-tab';
    tab.textContent = label;
    tab.setAttribute('aria-controls', panel.id || '');
    tab.setAttribute('aria-label', 'Toggle ' + label + ' panel');
    panel.appendChild(tab);
    if (startClosed) panel.classList.add('drawer-closed');
    drawerTabs.push({ panel: panel, tab: tab });
    tab.addEventListener('click', function () {
      var opening = panel.classList.contains('drawer-closed');
      if (opening && window.innerWidth < 960) {
        (panel === layerHud ? bomPanel : layerHud).classList.add('drawer-closed');
      }
      panel.classList.toggle('drawer-closed');
      syncDrawerState();
    });
  }
  var startMobileClosed = window.innerWidth < 960;
  addEdgeTab(layerHud, 'LAYERS', startMobileClosed);
  addEdgeTab(bomPanel, 'BOM', startMobileClosed);
  syncDrawerState();

  if (drawerBackdrop) {
    drawerBackdrop.addEventListener('click', function () {
      layerHud.classList.add('drawer-closed');
      bomPanel.classList.add('drawer-closed');
      syncDrawerState();
    });
  }
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && window.innerWidth < 960) {
      if (!layerHud.classList.contains('drawer-closed') || !bomPanel.classList.contains('drawer-closed')) {
        layerHud.classList.add('drawer-closed');
        bomPanel.classList.add('drawer-closed');
        syncDrawerState();
      }
    }
  });

  var oldBomBtn = document.getElementById('toggle-bom-btn');
  if (oldBomBtn) oldBomBtn.style.display = 'none';
  var oldHudBtn = document.getElementById('toggle-hud-btn');
  if (oldHudBtn) oldHudBtn.style.display = 'none';

  var tray = document.getElementById('werkstatt-footer-tray');
  var netBtn = document.getElementById('toggle-network-footer');
  if (tray && netBtn) {
    netBtn.addEventListener('click', function () {
      var open = tray.classList.toggle('open');
      tray.setAttribute('aria-hidden', String(!open));
      netBtn.setAttribute('aria-expanded', String(open));
      netBtn.textContent = open ? 'Yoyodyne Network ▼' : 'Yoyodyne Network ▲';
    });
  }

  function findLayer(substr) {
    return layers.find(function (layer) { return layer.name.indexOf(substr) !== -1; }) || null;
  }
  var SYSTEMS = [
    { id: 'site', label: 'Site & Foundation', subs: [{ id: 'site.slab', label: 'Monolithic Slab, Aprons & Footers', ref: findLayer('Monolithic Slab') }] },
    { id: 'metal', label: 'Metal Building', subs: [
      { id: 'metal.frame', label: 'Main 12ga Laced Steel Frames', ref: findLayer('Main 12ga') },
      { id: 'metal.endwalls', label: 'End-Wall Framing & Girts', ref: findLayer('End-Wall') },
      { id: 'metal.leanto', label: "Wrapping 8' Lean-Tos", ref: findLayer('Lean-Tos') },
      { id: 'metal.shell', label: 'Cladding & 6:12 Roof', ref: findLayer('Translucent Cladding') }
    ]},
    { id: 'adu', label: 'ADU & Interior', subs: [
      { id: 'adu.sill', label: 'Double Sill & ROs', ref: findLayer('Double Sill') },
      { id: 'adu.frame', label: 'Framing (2x6 + TJI)', ref: findLayer('ADU Framing') },
      { id: 'adu.xps', label: '2" XPS Thermal Break', ref: findLayer('XPS Thermal') },
      { id: 'adu.drywall', label: 'ADU Drywall', ref: findLayer('ADU Drywall') },
      { id: 'adu.cabinets', label: 'Cabinets & Counters (Planned)', ref: null },
      { id: 'adu.appliances', label: 'Appliances (Planned)', ref: null },
      { id: 'adu.furniture', label: 'Furniture (Planned)', ref: null }
    ]},
    { id: 'sewer', label: 'Sewer & Drain', subs: [{ id: 'sewer.undergrade', label: 'Under-Grade Plumbing & Stubs', ref: findLayer('Under-Grade Plumbing') }] },
    { id: 'water', label: 'Water & Hydronic', subs: [{ id: 'water.hydronic', label: 'ADU Hydronic + Tile', ref: findLayer('Hydronic') }] },
    { id: 'hv', label: 'High Voltage', subs: [
      { id: 'hv.phase1', label: 'Phase 1: Service & Main Panels (Planned)', ref: null },
      { id: 'hv.phase2', label: 'Phase 2: Shop & RV Outlets (Planned)', ref: null },
      { id: 'hv.phase3', label: 'Phase 3: ADU Circuits & Lighting (Planned)', ref: null }
    ]},
    { id: 'lv', label: 'Low Voltage', subs: [
      { id: 'lv.network', label: 'Network & Media Chase (Planned)', ref: null },
      { id: 'lv.poe', label: 'PoE Cameras (Planned)', ref: null },
      { id: 'lv.audio', label: '70V Audio & Speakers (Planned)', ref: null }
    ]}
  ];

  function updateTelemetry() {
    var live = layers.length;
    var visible = layers.filter(function (layer) { return layer.group && layer.group.visible; }).length;
    var bomText = bom && bom.badge ? bom.badge.textContent : '$0';
    if (telemetryEl) telemetryEl.textContent = 'Visible: ' + visible + '/' + live + ' layers | Active BOM: ' + bomText;
  }

  function soloTarget(targetRefs) {
    layers.forEach(function (layer) {
      if (layer.group) layer.group.visible = targetRefs.indexOf(layer) !== -1;
    });
    renderTree();
  }

  function syncBomSelection() {
    var subLayerIds = [];
    SYSTEMS.forEach(function (system) {
      system.subs.forEach(function (sub) {
        if (sub.ref && sub.ref.group && sub.ref.group.visible) subLayerIds.push(sub.id);
      });
    });
    window.dispatchEvent(new CustomEvent('werkstatt:layers-changed', { detail: { subLayerIds: subLayerIds } }));
  }

  function renderTree() {
    togglesEl.innerHTML = '';
    SYSTEMS.forEach(function (system) {
      var liveSubs = system.subs.filter(function (sub) { return sub.ref && sub.ref.group; });
      var onCount = liveSubs.filter(function (sub) { return sub.ref.group.visible; }).length;
      var wrap = document.createElement('div');
      wrap.className = 'sys-group' + (liveSubs.length === 0 ? ' collapsed' : '');

      var header = document.createElement('div');
      header.className = 'sys-header';

      var chevron = document.createElement('button');
      chevron.type = 'button';
      chevron.className = 'sys-chevron';
      var isCollapsed = wrap.classList.contains('collapsed');
      chevron.textContent = isCollapsed ? '▸' : '▾';
      chevron.setAttribute('aria-expanded', String(!isCollapsed));
      chevron.setAttribute('aria-label', 'Toggle ' + system.label + ' sub-layers');
      chevron.addEventListener('click', function () {
        var collapsed = wrap.classList.toggle('collapsed');
        chevron.textContent = collapsed ? '▸' : '▾';
        chevron.setAttribute('aria-expanded', String(!collapsed));
      });

      var masterCheckbox = document.createElement('input');
      masterCheckbox.type = 'checkbox';
      masterCheckbox.className = 'wk-chk';
      masterCheckbox.setAttribute('aria-label', 'Toggle all ' + system.label + ' layers');
      if (liveSubs.length === 0) masterCheckbox.disabled = true;
      else if (onCount === liveSubs.length) masterCheckbox.checked = true;
      else if (onCount > 0) masterCheckbox.indeterminate = true;
      masterCheckbox.addEventListener('change', function () {
        var turnOn = onCount < liveSubs.length;
        liveSubs.forEach(function (sub) { sub.ref.group.visible = turnOn; });
        renderTree();
      });

      var label = document.createElement('span');
      label.textContent = system.label;

      var count = document.createElement('span');
      count.className = 'sys-count';
      count.textContent = liveSubs.length ? (onCount + '/' + liveSubs.length) : '0/0';

      header.appendChild(chevron);
      header.appendChild(masterCheckbox);
      header.appendChild(label);
      if (liveSubs.length) {
        var soloButton = document.createElement('button');
        soloButton.type = 'button';
        soloButton.className = 'sys-solo';
        soloButton.textContent = 'Solo';
        soloButton.setAttribute('aria-label', 'Solo ' + system.label);
        soloButton.addEventListener('click', function () {
          soloTarget(liveSubs.map(function (sub) { return sub.ref; }));
        });
        header.appendChild(soloButton);
      }
      header.appendChild(count);
      wrap.appendChild(header);

      var children = document.createElement('div');
      children.className = 'sys-children';
      system.subs.forEach(function (sub) {
        var row = document.createElement('label');
        row.className = 'sub-row' + (sub.ref ? '' : ' planned');
        var checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.className = 'wk-chk';
        if (sub.ref && sub.ref.group) {
          checkbox.checked = sub.ref.group.visible;
          checkbox.addEventListener('change', function () {
            sub.ref.group.visible = checkbox.checked;
            renderTree();
          });
        } else checkbox.disabled = true;
        var dot = document.createElement('span');
        dot.className = 'wk-dot';
        dot.setAttribute('aria-hidden', 'true');
        dot.style.background = sub.ref ? sub.ref.color : '#475569';
        var text = document.createElement('span');
        text.textContent = sub.label;
        text.style.flex = '1';
        row.appendChild(checkbox);
        row.appendChild(dot);
        row.appendChild(text);
        if (sub.ref) {
          var soloSubButton = document.createElement('button');
          soloSubButton.type = 'button';
          soloSubButton.className = 'sys-solo';
          soloSubButton.textContent = 'Solo';
          soloSubButton.setAttribute('aria-label', 'Solo ' + sub.label);
          soloSubButton.addEventListener('click', function (event) {
            event.preventDefault();
            soloTarget([sub.ref]);
          });
          row.appendChild(soloSubButton);
        }
        children.appendChild(row);
      });

      wrap.appendChild(children);
      togglesEl.appendChild(wrap);
    });
    syncBomSelection();
    updateTelemetry();
  }

  renderTree();
  if (bom && bom.badge && window.MutationObserver) {
    new MutationObserver(updateTelemetry).observe(bom.badge, { childList: true, characterData: true, subtree: true });
  }

  var hdr = document.querySelector('.ochenas-header');
  function syncTop() {
    if (hdr) document.documentElement.style.setProperty('--hud-top', hdr.getBoundingClientRect().height + 'px');
    var brand = document.querySelector('.ochenas-header .brand-mark');
    var d8 = document.querySelector('.ochenas-header .d8-btn');
    if (brand) document.documentElement.style.setProperty('--hud-left', Math.round(brand.getBoundingClientRect().left) + 'px');
    if (d8) document.documentElement.style.setProperty('--hud-right', Math.round(window.innerWidth - d8.getBoundingClientRect().right) + 'px');
  }
  window.addEventListener('resize', function () {
    syncTop();
    syncDrawerState();
  });
  syncTop();
  if (hdr && window.ResizeObserver) new ResizeObserver(syncTop).observe(hdr);
})();
