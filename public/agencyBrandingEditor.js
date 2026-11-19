import { api, h } from './shared.js';

const MODES = [
  { value: 'jawn', label: 'JAWN', detail: 'The product-family identity leads.' },
  { value: 'cobrand', label: 'Co-branded', detail: 'Agency identity leads; attribution is optional.' },
  { value: 'white', label: 'Fully white-label', detail: 'Agency identity only. The approved starting direction.' },
];
const DEFAULTS = {
  version: 0,
  mode: 'white',
  agencyDisplayName: '',
  productName: '',
  themeId: 'agency-colors-v1',
  primaryColor: '#276253',
  accentColor: '#d6ac58',
  jawnAttribution: false,
  logoDataUrl: '',
};
const MAX_LOGO_BYTES = 32 * 1024;
const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

function cloneSettings(value = {}) {
  const result = { ...DEFAULTS, ...value, themeId: 'agency-colors-v1' };
  result.mode = MODES.some((mode) => mode.value === result.mode) ? result.mode : 'white';
  result.agencyDisplayName = cleanText(result.agencyDisplayName, 100);
  result.productName = cleanText(result.productName, 100);
  result.primaryColor = cleanColor(result.primaryColor, DEFAULTS.primaryColor);
  result.accentColor = cleanColor(result.accentColor, DEFAULTS.accentColor);
  result.jawnAttribution = result.jawnAttribution === true;
  result.logoDataUrl = validPngDataUrl(result.logoDataUrl) ? result.logoDataUrl : '';
  return result;
}

function cleanText(value, maxLength, trim = true) {
  const cleaned = String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, '').slice(0, maxLength);
  return trim ? cleaned.trim() : cleaned;
}

function cleanColor(value, fallback) {
  const candidate = String(value ?? '').trim();
  return /^#[\da-f]{6}$/i.test(candidate) ? candidate.toLowerCase() : fallback;
}

function validPngDataUrl(value) {
  return typeof value === 'string'
    && value.length <= 'data:image/png;base64,'.length + Math.ceil(MAX_LOGO_BYTES / 3) * 4
    && /^data:image\/png;base64,[a-z\d+/]+=*$/i.test(value);
}

function isDirty(current, saved) {
  return ['mode', 'agencyDisplayName', 'productName', 'primaryColor', 'accentColor', 'jawnAttribution', 'logoDataUrl']
    .some((key) => current[key] !== saved[key]);
}

function field(labelText, control, hintText, errorId) {
  const label = h('label', { for: control.id }, labelText);
  const contents = [label, control];
  if (hintText) contents.push(h('span', { class: 'ab-hint', id: `${control.id}-hint` }, hintText));
  if (errorId) contents.push(h('span', { class: 'ab-field-error', id: errorId, 'aria-live': 'polite' }));
  if (hintText) control.setAttribute('aria-describedby', `${control.id}-hint${errorId ? ` ${errorId}` : ''}`);
  else if (errorId) control.setAttribute('aria-describedby', errorId);
  return h('div', { class: 'ab-field' }, ...contents);
}

function sectionHeading(title, description) {
  return h('div', { class: 'ab-card-heading' },
    h('div', {}, h('h2', {}, title), h('p', {}, description)));
}

function modeLabel(value) {
  return MODES.find((mode) => mode.value === value)?.label ?? 'Fully white-label';
}

function formatTimestamp(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Date unavailable'
    : date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

function makeSkeleton() {
  return h('div', { class: 'ab-frame' },
    h('header', { class: 'ab-intro' },
      h('div', {}, h('span', { class: 'ab-kicker' }, 'Agency settings'), h('h1', {}, 'Public identity'),
        h('p', { class: 'ab-intro-copy' }, 'Set the identity residents, partners, staff, and visitors see. Permissions and jurisdiction stay unchanged.')),
      h('span', { class: 'ab-version' }, 'Loading settings…')),
    h('div', { class: 'ab-layout' },
      h('section', { class: 'ab-card ab-loading-card', 'aria-label': 'Loading branding settings', 'aria-busy': 'true' },
        h('span', { class: 'ab-skeleton ab-skeleton-title' }),
        h('span', { class: 'ab-skeleton' }), h('span', { class: 'ab-skeleton ab-skeleton-short' }),
        h('span', { class: 'ab-skeleton' }), h('span', { class: 'ab-skeleton' })),
      h('section', { class: 'ab-card ab-loading-card', 'aria-label': 'Loading branding preview', 'aria-busy': 'true' },
        h('span', { class: 'ab-skeleton ab-skeleton-title' }), h('span', { class: 'ab-skeleton' }))));
}

export function mountAgencyBrandingEditor(root) {
  if (!(root instanceof Element)) throw new TypeError('mountAgencyBrandingEditor requires a DOM element.');
  root.classList.add('ab-editor');
  let disposed = false;
  let saved = cloneSettings();
  let settings = cloneSettings();
  let history = [];
  let busy = false;
  let initialLoading = true;
  let loadFailure = false;
  let historyLoading = true;
  let historyError = '';
  let notice = { kind: '', title: '', message: '' };
  let restoreConfirm = null;
  const controller = { destroy() { disposed = true; root.replaceChildren(); root.classList.remove('ab-editor'); } };
  render();
  void load();
  return controller;

  async function load() {
    initialLoading = true;
    loadFailure = false;
    historyLoading = true;
    historyError = '';
    render();
    try {
      const config = await api('/api/admin/agency-branding');
      if (disposed) return;
      saved = cloneSettings(config);
      settings = cloneSettings(config);
      notice = { kind: '', title: '', message: '' };
      initialLoading = false;
      loadFailure = false;
      render();
      try {
        const historyResponse = await api('/api/admin/agency-branding/history');
        if (disposed) return;
        history = Array.isArray(historyResponse?.versions) ? historyResponse.versions : [];
        historyError = '';
      } catch (error) {
        historyError = error.message || 'Saved versions could not be loaded.';
      }
      historyLoading = false;
      render();
    } catch (error) {
      if (disposed) return;
      initialLoading = false;
      loadFailure = true;
      historyLoading = false;
      notice = { kind: 'error', title: 'Could not load branding settings', message: error.message || 'Try again in a moment.' };
      render();
    }
  }

  async function refreshHistory() {
    historyLoading = true;
    historyError = '';
    render();
    try {
      const response = await api('/api/admin/agency-branding/history');
      if (disposed) return;
      history = Array.isArray(response?.versions) ? response.versions : [];
      historyLoading = false;
      historyError = '';
      render();
    } catch (error) {
      if (disposed) return;
      historyLoading = false;
      historyError = error.message || 'Could not load saved versions. Try again.';
      render();
    }
  }

  async function save() {
    notice = { kind: '', title: '', message: '' };
    const clean = cloneSettings(settings);
    if (!clean.agencyDisplayName) {
      notice = { kind: 'error', title: 'Add an agency display name', message: 'A public agency name is required before these changes can be saved.' };
      render();
      root.querySelector('#ab-agency-name')?.focus();
      return;
    }
    busy = true;
    render();
    try {
      const result = await api('/api/admin/agency-branding', {
        method: 'PUT',
        body: {
          version: saved.version,
          mode: clean.mode,
          agencyDisplayName: clean.agencyDisplayName,
          productName: clean.productName,
          themeId: 'agency-colors-v1',
          primaryColor: clean.primaryColor,
          accentColor: clean.accentColor,
          jawnAttribution: clean.jawnAttribution,
          logoDataUrl: clean.logoDataUrl,
        },
      });
      if (disposed) return;
      saved = cloneSettings(result);
      settings = cloneSettings(result);
      notice = { kind: 'success', title: 'Public identity saved', message: 'The saved branding is now active. Permissions and jurisdiction were not changed.' };
      busy = false;
      render();
      void refreshHistory();
    } catch (error) {
      if (disposed) return;
      busy = false;
      const conflict = error.status === 409 || error.code === 'version_conflict';
      notice = {
        kind: 'error',
        title: conflict ? 'These settings changed elsewhere' : 'Could not save public identity',
        message: conflict
          ? 'Your draft is still here. Reload the current settings before saving to avoid overwriting another administrator’s changes.'
          : error.message || 'Check the fields and try again.',
      };
      render();
    }
  }

  async function restore(version) {
    busy = true;
    restoreConfirm = null;
    notice = { kind: '', title: '', message: '' };
    render();
    try {
      const result = await api('/api/admin/agency-branding/restore', {
        method: 'POST',
        body: { version, expectedVersion: saved.version },
      });
      if (disposed) return;
      if (result && typeof result === 'object' && result.version !== undefined && Number.isFinite(Number(result.version))) {
        saved = cloneSettings(result);
        settings = cloneSettings(result);
      } else {
        const current = await api('/api/admin/agency-branding');
        if (disposed) return;
        saved = cloneSettings(current);
        settings = cloneSettings(current);
      }
      busy = false;
      notice = { kind: 'success', title: 'Branding version restored', message: 'That version is now active. Permissions and jurisdiction remain unchanged.' };
      render();
      void refreshHistory();
    } catch (error) {
      if (disposed) return;
      busy = false;
      const conflict = error.status === 409 || error.code === 'version_conflict';
      notice = {
        kind: 'error',
        title: conflict ? 'The active version changed' : 'Could not restore this version',
        message: conflict
          ? 'Reload current settings before restoring, so a newer update is not overwritten.'
          : error.message || 'Try again.',
      };
      render();
    }
  }

  function update(key, value) {
    const active = root.contains(document.activeElement) ? document.activeElement : null;
    const activeId = active?.id;
    const selectionStart = typeof active?.selectionStart === 'number' ? active.selectionStart : null;
    const selectionEnd = typeof active?.selectionEnd === 'number' ? active.selectionEnd : null;
    settings = { ...settings, [key]: value };
    if (key === 'mode' && value === 'white') settings.jawnAttribution = false;
    notice = { kind: '', title: '', message: '' };
    render();
    if (activeId) {
      const replacement = root.querySelector(`#${CSS.escape(activeId)}`);
      replacement?.focus({ preventScroll: true });
      if (selectionStart !== null && typeof replacement?.setSelectionRange === 'function') {
        replacement.setSelectionRange(selectionStart, selectionEnd);
      }
    }
  }

  function render() {
    if (disposed) return;
    if (initialLoading) {
      root.replaceChildren(makeSkeleton());
      return;
    }
    if (loadFailure) {
      // Initial load failure gets a deliberate retry screen rather than an empty form.
      const retry = h('button', { type: 'button', class: 'usa-button', onclick: load }, 'Try again');
      root.replaceChildren(h('div', { class: 'ab-frame' },
        h('header', { class: 'ab-intro' },
          h('div', {}, h('span', { class: 'ab-kicker' }, 'Agency settings'), h('h1', {}, 'Public identity'),
            h('p', { class: 'ab-intro-copy' }, 'Set the identity residents, partners, staff, and visitors see. Permissions and jurisdiction stay unchanged.'))),
        h('section', { class: 'ab-card ab-error-card', role: 'alert' },
          h('h2', {}, notice.title), h('p', {}, notice.message), retry)));
      return;
    }

    const dirty = isDirty(settings, saved);
    const versionBadge = h('span', { class: 'ab-version' }, `Active version ${String(saved.version)}`);
    const intro = h('header', { class: 'ab-intro' },
      h('div', {}, h('span', { class: 'ab-kicker' }, 'Agency settings'),
        h('h1', {}, 'Public identity'),
        h('p', { class: 'ab-intro-copy' }, 'Configure the exact identity residents, partners, staff, and public visitors see. Branding never changes access, permissions, or jurisdiction.')),
      versionBadge);

    const noticeNode = h('div', { class: 'ab-notice', 'aria-live': notice.kind === 'error' ? undefined : 'polite' });
    if (notice.title) {
      const message = h('div', { class: `message message-${notice.kind}`, role: notice.kind === 'error' ? 'alert' : 'status', tabindex: '-1' },
        h('strong', {}, notice.title), h('p', {}, notice.message));
      if (notice.kind === 'error' && /changed|conflict/i.test(notice.title)) {
        message.append(h('button', { type: 'button', class: 'usa-button usa-button--outline', onclick: load, disabled: busy }, 'Reload current settings'));
      }
      noticeNode.append(message);
    }

    const modeChoices = h('fieldset', { class: 'ab-fields', 'aria-describedby': 'ab-mode-help' },
      h('legend', { class: 'ab-field-label' }, 'Branding mode'),
      h('span', { id: 'ab-mode-help', class: 'ab-hint' }, 'Choose which identity appears in the public experience. This can be changed later.'),
      h('div', { class: 'ab-mode-options' }, ...MODES.map((mode) => {
        const radioId = `ab-mode-${mode.value}`;
        return h('label', { class: 'ab-mode-option', for: radioId },
          h('input', {
            id: radioId, type: 'radio', name: 'ab-mode', value: mode.value, checked: settings.mode === mode.value,
            disabled: busy,
            onchange: () => update('mode', mode.value),
          }),
          h('span', {}, h('strong', {}, mode.label), h('small', {}, mode.detail)));
      })));

    const nameInput = h('input', {
      id: 'ab-agency-name', type: 'text', maxlength: '100', autocomplete: 'organization', required: true,
      value: settings.agencyDisplayName, disabled: busy,
      oninput: (event) => update('agencyDisplayName', cleanText(event.currentTarget.value, 100, false)),
    });
    const productInput = h('input', {
      id: 'ab-product-name', type: 'text', maxlength: '100', value: settings.productName, disabled: busy,
      oninput: (event) => update('productName', cleanText(event.currentTarget.value, 100, false)),
    });
    const fields = h('section', { class: 'ab-card' },
      sectionHeading('Identity and mode', 'A clear identity helps people recognize who is providing the service.'),
      modeChoices,
      h('div', { class: 'ab-fields', style: 'margin-top:18px' },
        field('Agency display name', nameInput, 'Shown as the organization responsible for this service.', 'ab-agency-error'),
        field('Product name', productInput, 'Optional name for the agency service or program.', 'ab-product-error')));

    const primary = colorField('Primary color', 'ab-primary-color', settings.primaryColor, 'Used for the public header and primary actions.', 'primaryColor');
    const accent = colorField('Accent color', 'ab-accent-color', settings.accentColor, 'Used for small identity details and emphasis.', 'accentColor');
    const colorCard = h('section', { class: 'ab-card' },
      sectionHeading('Agency colors', 'Use a recognizable palette with strong contrast for readable public pages.'),
      h('div', { class: 'ab-form-grid' }, primary, accent));

    const logoCard = makeLogoCard();
    const attribution = h('label', { class: 'ab-check-row', for: 'ab-attribution' },
      h('input', {
        id: 'ab-attribution', type: 'checkbox', checked: settings.jawnAttribution, disabled: busy || settings.mode === 'white',
        onchange: (event) => update('jawnAttribution', event.currentTarget.checked),
      }),
      h('span', { class: 'ab-check-copy' },
        h('strong', {}, 'Show JAWN attribution'),
        h('span', {}, settings.mode === 'white'
          ? 'Attribution is hidden in fully white-label mode.'
          : 'When enabled, the preview includes a JAWN attribution.')));
    const attributionCard = h('section', { class: 'ab-card' },
      sectionHeading('Attribution', 'Public attribution follows the selected mode.'),
      attribution);

    const previewCard = makePreview(dirty);
    const historyCard = makeHistory();
    const saveButton = h('button', { type: 'button', class: 'usa-button', disabled: busy || !dirty, onclick: save }, busy ? 'Saving…' : 'Save public identity');
    const discardButton = h('button', {
      type: 'button', class: 'usa-button usa-button--outline', disabled: busy || !dirty,
      onclick: () => {
        settings = cloneSettings(saved);
        notice = { kind: '', title: '', message: '' };
        render();
      },
    }, 'Discard changes');
    const actions = h('div', { class: 'ab-actions' },
      h('div', { class: `ab-action-copy${dirty ? ' ab-unsaved' : ''}`, role: 'status' },
        dirty ? 'Unsaved changes · preview only' : 'No unsaved changes'),
      h('div', { class: 'ab-action-buttons' }, discardButton, saveButton));

    const formColumn = h('div', { class: 'ab-main-column' }, fields, colorCard, logoCard, attributionCard, actions);
    const sideColumn = h('aside', { class: 'ab-side-column', 'aria-label': 'Preview and saved versions' }, previewCard, historyCard);
    root.replaceChildren(h('div', { class: 'ab-frame' }, intro, noticeNode,
      h('div', { class: 'ab-layout' }, formColumn, sideColumn)));
  }

  function colorField(label, id, value, help, key) {
    const colorPicker = h('input', {
      id: `${id}-picker`, class: 'ab-color-swatch', type: 'color', value,
      'aria-label': `${label} picker`, disabled: busy,
      oninput: (event) => update(key, cleanColor(event.currentTarget.value, value)),
    });
    const text = h('input', {
      id, type: 'text', maxlength: '7', inputmode: 'text', autocomplete: 'off', spellcheck: 'false',
      value, pattern: '#[0-9a-fA-F]{6}', 'aria-label': `${label} hexadecimal value`, disabled: busy,
      oninput: (event) => {
        const candidate = event.currentTarget.value.trim();
        const valid = /^#[\da-f]{6}$/i.test(candidate);
        event.currentTarget.setAttribute('aria-invalid', String(!valid));
        if (valid) {
          colorPicker.value = candidate;
          update(key, candidate.toLowerCase());
        }
      },
      onblur: (event) => {
        const normalized = cleanColor(event.currentTarget.value, settings[key]);
        event.currentTarget.value = normalized;
        event.currentTarget.setAttribute('aria-invalid', 'false');
      },
    });
    return h('div', { class: 'ab-field' },
      h('label', { for: id }, label),
      h('div', { class: 'ab-color-controls' }, colorPicker, text),
      h('span', { class: 'ab-hint' }, help));
  }

  function makeLogoCard() {
    const preview = logoNode(settings.logoDataUrl);
    const inputId = 'ab-logo-file';
    const fileInput = h('input', {
      id: inputId, type: 'file', accept: 'image/png,.png', disabled: busy,
      'aria-describedby': 'ab-logo-help ab-logo-error',
      onchange: async (event) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        if (!file) return;
        const errorNode = root.querySelector('#ab-logo-error');
        if (file.size > MAX_LOGO_BYTES) {
          if (errorNode) errorNode.textContent = 'Choose a PNG no larger than 32 KB.';
          return;
        }
        if (file.type !== 'image/png' || !file.name.toLowerCase().endsWith('.png')) {
          if (errorNode) errorNode.textContent = 'This logo must be a PNG image.';
          return;
        }
        try {
          const data = await readPng(file);
          if (disposed) return;
          settings = { ...settings, logoDataUrl: data };
          notice = { kind: '', title: '', message: '' };
          render();
          root.querySelector('#ab-logo-file')?.focus({ preventScroll: true });
        } catch (error) {
          if (errorNode) errorNode.textContent = error.message;
        }
      },
    });
    const removeButton = h('button', {
      type: 'button', class: 'usa-button usa-button--outline', disabled: busy || !settings.logoDataUrl,
      onclick: () => update('logoDataUrl', ''),
    }, 'Remove logo');
    const uploadLabel = h('label', { class: 'ab-file-label', for: inputId }, settings.logoDataUrl ? 'Replace logo' : 'Choose PNG logo');
    const error = h('span', { class: 'ab-field-error', id: 'ab-logo-error', 'aria-live': 'polite' });
    return h('section', { class: 'ab-card' },
      sectionHeading('Agency logo', 'Optional. PNG only, up to 32 KB. The image is stored with this branding version.'),
      h('div', { class: 'ab-logo-row' }, h('div', { class: 'ab-logo-preview', 'aria-label': settings.logoDataUrl ? 'Selected logo preview' : 'No logo selected' }, preview),
        h('div', { class: 'ab-logo-actions' }, fileInput, uploadLabel, removeButton)),
      h('span', { id: 'ab-logo-help', class: 'ab-hint' }, 'Choose a transparent or light-background PNG that remains legible at small sizes.'),
      error);
  }

  function logoNode(dataUrl) {
    if (!validPngDataUrl(dataUrl)) return h('span', {}, 'No logo selected');
    return h('img', { src: dataUrl, alt: 'Agency logo' });
  }

  function makePreview(dirty) {
    const titleText = settings.mode === 'jawn'
      ? `JAWN · ${settings.productName || 'Your agency service'}`
      : `${settings.agencyDisplayName || 'Your agency'} · ${settings.productName || 'Your agency service'}`;
    const previewPrimary = settings.primaryColor;
    const previewAccent = settings.accentColor;
    const mode = settings.mode;
    const showAttribution = mode !== 'white' && settings.jawnAttribution;
    const image = validPngDataUrl(settings.logoDataUrl)
      ? h('img', { class: 'ab-preview-logo', src: settings.logoDataUrl, alt: 'Agency logo preview' })
      : null;
    const header = h('div', { class: 'ab-preview-header', style: `--ab-preview-primary:${previewPrimary};--ab-preview-accent:${previewAccent}` },
      h('div', { class: 'ab-preview-identity' }, image, h('span', { class: 'ab-preview-title' }, titleText)),
      showAttribution ? h('span', { class: 'ab-preview-attribution' }, 'Powered by JAWN') : null);
    const agency = settings.agencyDisplayName || 'Your agency';
    const preview = h('section', { class: 'ab-card ab-preview-card', style: `--ab-preview-primary:${previewPrimary};--ab-preview-accent:${previewAccent}`, 'aria-label': 'Draft public identity preview' },
      h('div', { class: 'ab-preview-topline' }, h('span', {}, 'Resident experience preview'),
        h('span', { class: 'ab-preview-unsaved' }, dirty ? 'Draft · not active' : 'Saved identity')),
      h('div', { class: 'ab-preview-surface' }, header,
        h('div', { class: 'ab-preview-content' },
          h('p', { class: 'ab-preview-eyebrow' }, agency),
          h('h3', {}, 'Your benefits, in one place'),
          h('p', {}, 'Review program information and take the next step with your local agency.'),
          h('span', { class: 'ab-preview-button' }, 'Get started'))),
      h('p', { class: 'ab-preview-footnote' }, `${modeLabel(mode)} · This isolated preview does not activate changes.`));
    return preview;
  }

  function makeHistory() {
    const rows = history.map((item) => {
      const row = h('article', { class: 'ab-history-row' });
      const primary = h('div', { class: 'ab-history-main' },
        h('div', { class: 'ab-history-title' },
          h('span', {}, `Version ${String(item.version)}`),
          h('span', { class: 'chip chip-ready' }, modeLabel(item.mode))),
        h('p', { class: 'ab-history-meta' }, `${cleanText(item.agencyDisplayName, 100) || 'Agency name not set'} · ${formatTimestamp(item.createdAt)}${item.createdBy ? ` · ${cleanText(item.createdBy, 100)}` : ''}`));
      const restoreButton = h('button', {
        type: 'button', class: 'usa-button usa-button--outline', disabled: busy || Number(item.version) === Number(saved.version),
        'aria-label': `Restore branding version ${String(item.version)}`,
        onclick: () => { restoreConfirm = restoreConfirm === item.version ? null : item.version; render(); },
      }, Number(item.version) === Number(saved.version) ? 'Active' : 'Restore');
      row.append(primary, restoreButton);
      if (restoreConfirm === item.version) {
        row.append(h('div', { class: 'ab-history-confirm' },
          h('p', {}, `Restore version ${String(item.version)}? It will become the active identity and create a new saved version.`),
          h('button', { type: 'button', class: 'usa-button', disabled: busy, onclick: () => restore(item.version) }, 'Confirm restore'),
          h('button', { type: 'button', class: 'usa-button usa-button--outline', disabled: busy, onclick: () => { restoreConfirm = null; render(); } }, 'Cancel')));
      }
      return row;
    });

    let content;
    if (historyLoading) {
      content = h('div', { class: 'ab-history-loading', 'aria-busy': 'true', 'aria-label': 'Loading saved versions' },
        h('span', { class: 'ab-skeleton' }), h('span', { class: 'ab-skeleton ab-skeleton-short' }));
    } else if (historyError) {
      content = h('div', { class: 'ab-history-error', role: 'status' },
        h('p', {}, historyError),
        h('button', { type: 'button', class: 'usa-button usa-button--outline', onclick: refreshHistory, disabled: busy }, 'Try again'));
    } else if (!history.length) {
      content = h('div', { class: 'ab-history-empty' }, h('strong', {}, 'No earlier versions yet.'), h('p', {}, 'After the first save, previous identities will appear here for restoration.'));
    } else {
      content = h('div', { class: 'ab-history-list' }, ...rows);
    }
    const card = h('section', { class: 'ab-card' },
      h('div', { class: 'ab-card-heading' },
        h('div', {}, h('h2', {}, 'Saved versions'),
          h('p', {}, 'Restore an earlier public identity without changing agency access or jurisdiction.')),
        h('button', { type: 'button', class: 'usa-button usa-button--outline', disabled: historyLoading || busy, onclick: refreshHistory, 'aria-label': 'Refresh saved versions' }, 'Refresh')),
      content);
    return card;
  }
}

function readPng(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read this image. Choose another PNG file.'));
    reader.onload = () => {
      const result = String(reader.result ?? '');
      if (!validPngDataUrl(result)) {
        reject(new Error('The selected file could not be encoded as a PNG.'));
        return;
      }
      const base64 = result.slice(result.indexOf(',') + 1);
      const binary = atob(base64.slice(0, 16));
      const signatureMatches = PNG_SIGNATURE.every((byte, index) => binary.charCodeAt(index) === byte);
      if (!signatureMatches) {
        reject(new Error('The selected file does not contain a valid PNG signature.'));
        return;
      }
      resolve(result);
    };
    reader.readAsDataURL(file);
  });
}
