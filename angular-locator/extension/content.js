(function () {
  // --- Constants & State ---
  const OVERLAY_COLOR = 'rgba(228, 77, 38, 0.1)';
  const BORDER_COLOR = '#E44D26';

  let isActive = false;
  let currentTarget = null;
  let overlayContainer = null;
  let shadowRoot = null;
  let overlayElement = null;
  let tooltipElement = null;
  let hoverTimeout = null;

  /**
   * Safe setup of Shadow DOM so app styles do not clash.
   */
  function setupOverlay() {
    if (overlayContainer) return;

    overlayContainer = document.createElement('div');
    overlayContainer.id = 'angular-locator-overlay-container';
    // Ensure it sits on top and doesn't interfere with pointer events overall
    overlayContainer.style.position = 'fixed';
    overlayContainer.style.top = '0';
    overlayContainer.style.left = '0';
    overlayContainer.style.width = '100vw';
    overlayContainer.style.height = '100vh';
    overlayContainer.style.pointerEvents = 'none'; // CRITICAL
    overlayContainer.style.zIndex = '2147483647'; // Max z-index

    document.body.appendChild(overlayContainer);

    shadowRoot = overlayContainer.attachShadow({ mode: 'closed' });

    // Create overlay box
    overlayElement = document.createElement('div');
    overlayElement.style.position = 'absolute';
    overlayElement.style.border = `2px solid ${BORDER_COLOR}`;
    overlayElement.style.backgroundColor = OVERLAY_COLOR;
    overlayElement.style.boxSizing = 'border-box';
    overlayElement.style.display = 'none';
    overlayElement.style.transition = 'all 0.1s ease-out';
    overlayElement.style.pointerEvents = 'none';
    overlayElement.style.zIndex = '1';

    // Create tooltip
    tooltipElement = document.createElement('div');
    tooltipElement.style.position = 'absolute';
    tooltipElement.style.backgroundColor = '#2d2d2d';
    tooltipElement.style.color = '#fff';
    tooltipElement.style.padding = '8px 12px';
    tooltipElement.style.borderRadius = '6px';
    tooltipElement.style.fontFamily = 'monospace';
    tooltipElement.style.fontSize = '12px';
    tooltipElement.style.boxShadow = '0 4px 12px rgba(0,0,0,0.3)';
    tooltipElement.style.display = 'none';
    tooltipElement.style.flexDirection = 'column';
    tooltipElement.style.gap = '4px';
    tooltipElement.style.whiteSpace = 'pre';
    tooltipElement.style.zIndex = '2';
    tooltipElement.style.transition = 'opacity 0.2s ease-out';
    tooltipElement.style.opacity = '0';
    tooltipElement.style.pointerEvents = 'none';

    shadowRoot.appendChild(overlayElement);
    shadowRoot.appendChild(tooltipElement);
  }

  /**
   * Removes overlay from view immediately.
   */
  function removeOverlay() {
    if (overlayElement) overlayElement.style.display = 'none';
    if (tooltipElement) {
      tooltipElement.style.opacity = '0';
      setTimeout(() => { if (tooltipElement.style.opacity === '0') tooltipElement.style.display = 'none'; }, 200);
    }
    currentTarget = null;
  }

  /**
   * Traverse DOM upwards to find AngularJS info (Controllers, Directives, Scopes)
   * @param {HTMLElement} domElement 
   * @returns {Object} Always returns an info object (never null)
   */
  function getAngularInfo(domElement) {
    // Check for data-ngloc on the element or parents regardless of angular
    let el = domElement;
    let fallbackNgLoc = null;

    while (el && el !== document && el !== document.documentElement) {
      if (el.getAttribute) {
        const ngLoc = el.getAttribute('data-ngloc');
        if (ngLoc && !fallbackNgLoc) {
          fallbackNgLoc = ngLoc;
        }
      }
      if (!window.angular) {
        el = el.parentElement || el.parentNode;
        continue;
      }
      break;
    }

    // No AngularJS on the page at all
    if (!window.angular) {
      const tagName = domElement.tagName ? domElement.tagName.toLowerCase() : 'unknown';
      const id = domElement.id ? `#${domElement.id}` : '';
      const cls = domElement.className && typeof domElement.className === 'string'
        ? '.' + domElement.className.trim().split(/\s+/).join('.')
        : '';

      if (fallbackNgLoc) {
        const parts = fallbackNgLoc.split(':');
        return {
          directiveName: `<${tagName}${id}>`,
          controllerName: 'None',
          scopeId: 'N/A',
          file: parts[0],
          line: parts[1] || 1,
          element: domElement,
          debugDisabled: false,
          noAngular: false
        };
      }

      return {
        noAngular: true,
        element: domElement,
        elementLabel: `<${tagName}${id}${cls}>`
      };
    }

    // AngularJS IS present — walk up from the element
    el = domElement;
    fallbackNgLoc = null;

    while (el && el !== document && el !== document.documentElement) {
      // Find injected ngLoc
      if (el.getAttribute) {
        const ngLoc = el.getAttribute('data-ngloc');
        if (ngLoc && !fallbackNgLoc) {
          fallbackNgLoc = ngLoc;
        }
      }

      // Handle SVG elements gracefully
      let angularEl;
      try {
        angularEl = window.angular.element(el);
      } catch (e) {
        el = el.parentElement || el.parentNode;
        continue;
      }

      // Check if debug info is available
      // angular.element().scope is defined only when debugInfoEnabled is true
      let scope = null;
      let isolateScope = null;
      let controller = null;

      try {
        if (typeof angularEl.scope === 'function') {
          scope = angularEl.scope();
        }
      } catch (e) { /* silent */ }

      try {
        if (typeof angularEl.isolateScope === 'function') {
          isolateScope = angularEl.isolateScope();
        }
      } catch (e) { /* silent */ }

      try {
        if (typeof angularEl.controller === 'function') {
          controller = angularEl.controller();
        }
      } catch (e) { /* silent */ }

      // If scope() method doesn't exist at all, debug info is disabled
      if (typeof angularEl.scope !== 'function' && typeof angularEl.data === 'function') {
        const data = angularEl.data();
        if (data && Object.keys(data).length === 0) {
          return { debugDisabled: true, element: el, ngLoc: fallbackNgLoc };
        }
      }

      const activeScope = isolateScope || scope;

      if (activeScope || controller || fallbackNgLoc) {
        let directiveNames = [];
        let controllerNames = [];
        let scopeId = activeScope ? activeScope.$id : 'N/A';

        if (controller) {
          const ctrlName = controller.constructor ? controller.constructor.name : null;
          if (ctrlName && ctrlName !== 'Object') {
            controllerNames.push(ctrlName);
          }
        }

        if (activeScope && activeScope.$ctrl) {
          const ctrlCompName = activeScope.$ctrl.constructor ? activeScope.$ctrl.constructor.name : null;
          if (ctrlCompName && ctrlCompName !== 'Object') {
            directiveNames.push(ctrlCompName);
          }
        }

        // Check for directive names from element attributes
        if (el.attributes) {
          const ngDirectives = ['ng-controller', 'ng-repeat', 'ng-if', 'ng-show', 'ng-hide', 'ng-click', 'ng-model', 'ng-view', 'ui-view', 'ui-sref'];
          for (let i = 0; i < el.attributes.length; i++) {
            const attrName = el.attributes[i].name.toLowerCase();
            if (attrName.startsWith('ng-') || attrName.startsWith('ui-') || attrName.startsWith('data-ng-')) {
              const cleanName = attrName.replace('data-', '');
              if (cleanName === 'ng-controller') {
                controllerNames.push(el.attributes[i].value);
              }
              if (!directiveNames.includes(cleanName)) {
                directiveNames.push(cleanName);
              }
            }
          }
        }

        let iterationInfo = null;
        if (activeScope && activeScope.$index !== undefined) {
          iterationInfo = `[Index: ${activeScope.$index}]`;
        }

        const fileInfo = fallbackNgLoc;
        let file = null, line = null;
        if (fileInfo) {
          const parts = fileInfo.split(':');
          file = parts[0];
          line = parts[1] || 1;
        }

        if (directiveNames.length > 0 || controllerNames.length > 0 || file || scopeId !== 'N/A') {
          return {
            directiveName: directiveNames.join(', ') || 'Anonymous',
            controllerName: controllerNames.join(', ') || 'None',
            scopeId,
            iterationInfo,
            file,
            line,
            element: el,
            debugDisabled: false
          };
        }
      }

      el = el.parentElement || el.parentNode;
    }

    if (fallbackNgLoc) {
      const parts = fallbackNgLoc.split(':');
      return {
        directiveName: 'Unknown',
        controllerName: 'None',
        scopeId: 'N/A',
        file: parts[0],
        line: parts[1] || 1,
        element: domElement,
        debugDisabled: false
      };
    }

    return { empty: true, element: domElement };
  }

  /**
   * Helper banner when companion server API is unreachable
   */
  function showBannerServerNotRunning() {
    if (document.getElementById('al-server-banner')) return;
    const banner = document.createElement('div');
    banner.id = 'al-server-banner';
    banner.style.position = 'fixed';
    banner.style.bottom = '20px';
    banner.style.right = '20px';
    banner.style.backgroundColor = '#ff4444';
    banner.style.color = 'white';
    banner.style.padding = '12px 20px';
    banner.style.borderRadius = '8px';
    banner.style.fontFamily = 'sans-serif';
    banner.style.fontSize = '14px';
    banner.style.zIndex = '2147483647';
    banner.style.boxShadow = '0 4px 6px rgba(0,0,0,0.2)';
    banner.innerHTML = '<strong>AngularLocator:</strong> Start companion server &rarr; <code>cd companion-server && npm start</code>';

    const closeBtn = document.createElement('span');
    closeBtn.innerHTML = ' &times;';
    closeBtn.style.cursor = 'pointer';
    closeBtn.style.marginLeft = '10px';
    closeBtn.style.fontWeight = 'bold';
    closeBtn.onclick = () => banner.remove();
    banner.appendChild(closeBtn);

    document.body.appendChild(banner);

    setTimeout(() => { if (banner.parentNode) banner.remove(); }, 10000);
  }

  /**
   * Calculates position to keep tooltip inside viewport
   */
  function positionTooltip(mouseX, mouseY) {
    if (!tooltipElement || tooltipElement.style.display === 'none') return;

    const tooltipRect = tooltipElement.getBoundingClientRect();
    let top = mouseY + 20;
    let left = mouseX + 20;

    if (left + tooltipRect.width > window.innerWidth) {
      left = mouseX - tooltipRect.width - 20;
    }
    if (top + tooltipRect.height > window.innerHeight) {
      top = mouseY - tooltipRect.height - 20;
    }

    tooltipElement.style.left = `${left}px`;
    tooltipElement.style.top = `${top}px`;
  }

  // --- Main Event Listeners ---
  window.addEventListener('mousemove', (e) => {
    if (!e.altKey) {
      if (isActive) {
        isActive = false;
        removeOverlay();
      }
      return;
    }

    isActive = true;

    if (hoverTimeout) clearTimeout(hoverTimeout);

    hoverTimeout = setTimeout(() => {
      // Skip cross-origin iframes and own UI
      if (e.target.closest && e.target.closest('#angular-locator-overlay-container')) return;
      if (e.target.tagName === 'IFRAME') return;

      setupOverlay();

      const info = getAngularInfo(e.target);
      if (!info) return;

      const targetEl = info.element || e.target;
      if (currentTarget === targetEl && overlayElement.style.display !== 'none') {
        positionTooltip(e.clientX, e.clientY);
        return;
      }

      currentTarget = targetEl;

      const rect = targetEl.getBoundingClientRect();
      overlayElement.style.width = `${rect.width}px`;
      overlayElement.style.height = `${rect.height}px`;
      overlayElement.style.left = `${rect.left}px`;
      overlayElement.style.top = `${rect.top}px`;
      overlayElement.style.display = 'block';

      tooltipElement.innerHTML = '';

      if (info.debugDisabled) {
        tooltipElement.innerHTML = `<span style="color:#ffcc00">⚠️ Angular debug info disabled.</span><br/>Add $compileProvider.debugInfoEnabled(true) in your app config for development.`;
      } else if (info.noAngular) {
        tooltipElement.innerHTML = `<div style="color:#E44D26"><strong>AngularLocator</strong></div><div style="color:#aaa">Element: ${info.elementLabel}</div><div style="color:#ffcc00">⚠️ window.angular not detected on this page</div>`;
      } else if (info.empty) {
        tooltipElement.innerHTML = `<span style="color:#aaa">No AngularJS scope found on this element</span>`;
      } else {
        let html = `<div>🔴 <strong>${info.directiveName}</strong> ${info.iterationInfo || ''}</div>`;
        if (info.file) {
          html += `<div style="color: #64B5F6">📁 ${info.file}:${info.line || 1}</div>`;
        }
        if (info.controllerName && info.controllerName !== 'None') {
          html += `<div>⚙️ Ctrl: ${info.controllerName}</div>`;
        }
        html += `<div style="color: #81C784">🔑 Scope $id: ${info.scopeId}</div>`;

        tooltipElement.innerHTML = html;
      }

      tooltipElement.style.display = 'flex';
      void tooltipElement.offsetWidth; // Force reflow
      tooltipElement.style.opacity = '1';

      positionTooltip(e.clientX, e.clientY);

    }, 50); // 50ms smooth debounce
  });

  window.addEventListener('keyup', (e) => {
    if (e.key === 'Alt' || !e.altKey) {
      isActive = false;
      removeOverlay();
    }
  });

  window.addEventListener('blur', () => {
    isActive = false;
    removeOverlay();
  });

  window.addEventListener('click', async (e) => {
    if (e.altKey) {
      e.preventDefault();
      e.stopPropagation();

      const info = getAngularInfo(e.target);
      if (!info || info.noAngular || info.empty) {
        isActive = false;
        removeOverlay();
        return;
      }

      // Show a searching indicator
      if (tooltipElement) {
        tooltipElement.innerHTML = '<div style="color:#64B5F6">🔍 Opening in IDE...</div>';
        tooltipElement.style.display = 'flex';
        tooltipElement.style.opacity = '1';
      }

      try {
        let res;
        if (info.file) {
          // Direct file open (data-ngloc available)
          res = await fetch('http://localhost:9977/open', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ file: info.file, line: info.line })
          });
        } else {
          // Search by name (no build plugin — use controller/directive name)
          const searchName = (info.controllerName && info.controllerName !== 'None')
            ? info.controllerName
            : info.directiveName;

          res = await fetch('http://localhost:9977/find-and-open', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: searchName, type: 'any' })
          });
        }

        const data = await res.json();

        if (data.success) {
          if (tooltipElement) {
            tooltipElement.innerHTML = `<div style="color:#81C784">✅ Opened ${data.file ? data.file.split(/[\\/]/).pop() : 'file'} in IDE</div>`;
          }
        } else if (data.notFound) {
          if (tooltipElement) {
            tooltipElement.innerHTML = `<div style="color:#ffcc00">⚠️ ${data.error}</div>`;
          }
        } else {
          throw new Error(data.error || 'Unknown error');
        }

      } catch (err) {
        console.error('AngularLocator: Failed to open file', err);
        if (tooltipElement) {
          tooltipElement.innerHTML = `<div style="color:#ff4444">❌ Failed: ${err.message}</div>`;
        }
        showBannerServerNotRunning();
      }

      // Keep tooltip visible for 1.5s to show result, then fade out
      setTimeout(() => {
        isActive = false;
        removeOverlay();
      }, 1500);
    }
  }, { capture: true });

})();
