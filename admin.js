const environmentForm = document.querySelector('#environment-form');
const environmentName = document.querySelector('#environment-name');
const environmentList = document.querySelector('#environment-list');
const environmentSelect = document.querySelector('#chant-environment');
const cancelEnvironment = document.querySelector('#cancel-environment');
const environmentMessage = document.querySelector('#environment-message');
const itemList = document.querySelector('#item-list');
const itemDialog = document.querySelector('#item-dialog');
const itemForm = document.querySelector('#item-form');
const itemMessage = document.querySelector('#item-message');
const dialogMessage = document.querySelector('#dialog-message');
const itemDialogTitle = document.querySelector('#item-dialog-title');
const validateLinksButton = document.querySelector('#validate-links');
const linkValidationMessage = document.querySelector('#link-validation-message');
const linkValidationResults = document.querySelector('#link-validation-results');

let environments = [];
let items = [];
let editingEnvironmentId = null;
let editingItemId = null;
let currentPage = 1;
let pageSize = 25;

const filters = {
  chant: document.querySelector('#filter-chant'),
  category: document.querySelector('#filter-category'),
  url: document.querySelector('#filter-url')
};
const missingOnly = document.querySelector('#filter-missing');
const exportSelect = document.querySelector('#export-env');
const paginationSummary = document.querySelector('#pagination-summary');
const pageNumber = document.querySelector('#page-number');
const previousPage = document.querySelector('#previous-page');
const nextPage = document.querySelector('#next-page');

async function request(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...options.headers }
  });
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    throw new Error(result.error || `Request failed (${response.status}).`);
  }
  return response.status === 204 ? null : response.json();
}

function showMessage(element, message, isError = false) {
  element.textContent = message;
  element.classList.toggle('error', isError);
}

function resetEnvironmentForm() {
  editingEnvironmentId = null;
  environmentForm.reset();
  environmentForm.querySelector('button[type="submit"]').textContent = 'Add environment';
  cancelEnvironment.classList.add('hidden');
}

function renderEnvironments() {
  environmentList.replaceChildren();
  environmentSelect.replaceChildren();
  exportSelect.replaceChildren();

  for (const environment of environments) {
    const option = document.createElement('option');
    option.value = environment.id;
    option.textContent = environment.name;
    environmentSelect.append(option);
    exportSelect.append(option.cloneNode(true));

    const row = document.createElement('li');
    row.className = 'environment-row';
    const name = document.createElement('strong');
    name.textContent = environment.name;
    const actions = document.createElement('span');
    actions.className = 'environment-actions';
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.textContent = 'Edit';
    edit.addEventListener('click', () => {
      editingEnvironmentId = environment.id;
      environmentName.value = environment.name;
      environmentForm.querySelector('button[type="submit"]').textContent = 'Save environment';
      cancelEnvironment.classList.remove('hidden');
      environmentName.focus();
    });
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'danger';
    remove.textContent = 'Delete';
    remove.addEventListener('click', () => deleteEnvironment(environment));
    actions.append(edit, remove);
    row.append(name, actions);
    environmentList.append(row);
  }
}

const preview = new Audio();
let previewButton = null;
function stopPreview() {
  preview.pause();
  if (previewButton) previewButton.textContent = '▶ Preview';
  previewButton = null;
}
function togglePreview(url, button, message) {
  const same = previewButton === button;
  stopPreview();
  if (same || !url) return;
  previewButton = button;
  button.textContent = '■ Stop';
  preview.src = url;
  preview.play().catch(() => {
    if (previewButton !== button) return;
    stopPreview();
    showMessage(message, 'Could not play that URL.', true);
  });
}
preview.addEventListener('ended', stopPreview);
function makeButton(text, className, onClick) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.textContent = text;
  button.addEventListener('click', () => onClick(button));
  return button;
}
function renderItems() {
  stopPreview();
  const head = document.querySelector('#item-head');
  head.replaceChildren(...['Chant', 'Category', ...environments.map(e => e.name)].map(text => {
    const cell = document.createElement('th');
    cell.textContent = text;
    return cell;
  }));
  const chants = new Map();
  for (const item of items) {
    if (!chants.has(item.chantId)) chants.set(item.chantId, { first: item, links: new Map() });
    chants.get(item.chantId).links.set(item.environmentId, item);
  }
  const has = (value, input) => String(value || '').toLowerCase().includes(input.value.trim().toLowerCase());
  const values = [...chants.values()].filter(({ first, links }) =>
    has(first.chantName, filters.chant) && has(first.category, filters.category)
    && has([...links.values()].map(link => link.chantURL).join(' '), filters.url)
    && (!missingOnly.checked || environments.some(e => !links.has(e.id))));
  const totalPages = Math.max(1, Math.ceil(values.length / pageSize));
  currentPage = Math.min(currentPage, totalPages);
  const start = (currentPage - 1) * pageSize;
  itemList.replaceChildren(...values.slice(start, start + pageSize).map(({ first, links }) => {
    const row = document.createElement('tr');
    for (const value of [first.chantName, first.category]) row.insertCell().textContent = value || '';
    for (const environment of environments) {
      const cell = row.insertCell();
      cell.className = 'url';
      const link = links.get(environment.id);
      if (!link) {
        cell.classList.add('missing');
        cell.append(makeButton('Add link', 'secondary', () =>
          openItemEditor({ ...first, id: null, environmentId: environment.id, chantURL: '' })));
        continue;
      }
      const url = document.createElement('div');
      url.textContent = link.chantURL;
      cell.append(url,
        makeButton('▶ Preview', 'secondary', button => togglePreview(link.chantURL, button, itemMessage)),
        makeButton('Edit', 'secondary', () => openItemEditor(link)),
        makeButton('Delete', 'danger', () => deleteItem(link)));
    }
    return row;
  }));
  paginationSummary.textContent = values.length
    ? `Showing ${start + 1}-${Math.min(start + pageSize, values.length)} of ${values.length}`
    : 'No chants found';
  pageNumber.textContent = `Page ${currentPage} of ${totalPages}`;
  previousPage.disabled = currentPage === 1;
  nextPage.disabled = currentPage === totalPages;
}

async function loadData() {
  [environments, items] = await Promise.all([
    request('/api/environments'),
    request('/api/items')
  ]);
  renderEnvironments();
  renderItems();
}

function getLocalChantUrl(value) {
  try {
    const url = new URL(value, window.location.href);
    return url.origin === window.location.origin && url.pathname.startsWith('/chants/')
      ? url
      : null;
  } catch {
    return /^(?:\.\/)?chants\//i.test(value.trim()) ? false : null;
  }
}

async function validateLocalLinks() {
  validateLinksButton.disabled = true;
  linkValidationResults.replaceChildren();
  linkValidationResults.classList.add('hidden');

  const links = items.map(item => ({ item, url: getLocalChantUrl(item.chantURL) }))
    .filter(link => link.url !== null);
  if (!links.length) {
    showMessage(linkValidationMessage, 'No local chant links to validate.');
    validateLinksButton.disabled = false;
    return;
  }

  showMessage(linkValidationMessage, `Checking 0 of ${links.length} local links…`);
  const failures = [];
  let nextIndex = 0;
  let completed = 0;
  const checkLink = async () => {
    while (nextIndex < links.length) {
      const { item, url } = links[nextIndex++];
      let failure = null;
      if (url === false) {
        failure = 'Invalid local URL';
      } else {
        try {
          const response = await fetch(url.href, { method: 'HEAD', cache: 'no-store' });
          if (!response.ok) failure = `HTTP ${response.status}`;
        } catch {
          failure = 'Could not reach link';
        }
      }
      if (failure) failures.push({ item, failure });
      completed += 1;
      showMessage(linkValidationMessage, `Checked ${completed} of ${links.length} local links…`);
    }
  };

  try {
    await Promise.all(Array.from({ length: Math.min(6, links.length) }, checkLink));
    if (!failures.length) {
      showMessage(linkValidationMessage, `All ${links.length} local links are available.`);
      return;
    }
    showMessage(
      linkValidationMessage,
      `${failures.length} of ${links.length} local links could not be reached.`,
      true
    );
    linkValidationResults.replaceChildren(...failures.map(({ item, failure }) => {
      const result = document.createElement('li');
      result.textContent = `${item.chantName} (${item.environmentName}): ${item.chantURL} — ${failure}`;
      return result;
    }));
    linkValidationResults.classList.remove('hidden');
  } finally {
    validateLinksButton.disabled = false;
  }
}

async function deleteEnvironment(environment) {
  if (!confirm(`Delete environment "${environment.name}"?`)) return;
  try {
    await request(`/api/environments/${environment.id}`, { method: 'DELETE' });
    if (editingEnvironmentId === environment.id) resetEnvironmentForm();
    await loadData();
    showMessage(environmentMessage, 'Environment deleted.');
  } catch (error) {
    showMessage(environmentMessage, error.message, true);
  }
}

async function deleteItem(item) {
  if (!confirm(`Delete "${item.chantName}" from ${item.environmentName}?`)) return;
  try {
    await request(`/api/items/${item.id}`, { method: 'DELETE' });
    await loadData();
    showMessage(itemMessage, 'Chant item deleted.');
  } catch (error) {
    showMessage(itemMessage, error.message, true);
  }
}

function openItemEditor(item = null) {
  editingItemId = item?.id ?? null;
  itemDialogTitle.textContent = item?.id ? 'Edit chant item' : 'Add chant item';
  itemForm.elements.chantName.value = item?.chantName ?? '';
  itemForm.elements.category.value = item?.category ?? '';
  itemForm.elements.environmentId.value = item?.environmentId ?? environments[0]?.id ?? '';
  itemForm.elements.chantURL.value = item?.chantURL ?? '';
  itemForm.elements.textualOrigin.value = item?.textualOrigin ?? '';
  itemForm.elements.likelyRecordingSource.value = item?.likelyRecordingSource ?? '';
  itemForm.elements.copyrightStatus.value = item?.copyrightStatus ?? '';
  showMessage(dialogMessage, '');
  itemDialog.showModal();
  itemForm.elements.chantName.focus();
}

environmentForm.addEventListener('submit', async event => {
  event.preventDefault();
  const name = environmentName.value.trim();
  try {
    await request(
      editingEnvironmentId ? `/api/environments/${editingEnvironmentId}` : '/api/environments',
      {
        method: editingEnvironmentId ? 'PUT' : 'POST',
        body: JSON.stringify({ name })
      }
    );
    resetEnvironmentForm();
    await loadData();
    showMessage(environmentMessage, 'Environment saved.');
  } catch (error) {
    showMessage(environmentMessage, error.message, true);
  }
});

cancelEnvironment.addEventListener('click', resetEnvironmentForm);
missingOnly.addEventListener('change', () => { currentPage = 1; renderItems(); });
itemDialog.addEventListener('close', stopPreview);
document.querySelector('#preview-url').addEventListener('click', event =>
  togglePreview(itemForm.elements.chantURL.value.trim(), event.target, dialogMessage));
document.querySelector('#new-item').addEventListener('click', () => openItemEditor());
validateLinksButton.addEventListener('click', validateLocalLinks);
document.querySelector('#close-dialog').addEventListener('click', () => itemDialog.close());
document.querySelector('#cancel-dialog').addEventListener('click', () => itemDialog.close());

itemForm.addEventListener('submit', async event => {
  event.preventDefault();
  const formData = new FormData(itemForm);
  const body = Object.fromEntries(formData.entries());
  body.environmentId = Number(body.environmentId);
  try {
    await request(editingItemId ? `/api/items/${editingItemId}` : '/api/items', {
      method: editingItemId ? 'PUT' : 'POST',
      body: JSON.stringify(body)
    });
    itemDialog.close();
    await loadData();
    showMessage(itemMessage, 'Chant item saved.');
  } catch (error) {
    showMessage(dialogMessage, error.message, true);
  }
});

document.querySelector('#item-dialog').addEventListener('click', event => {
  if (event.target === itemDialog) itemDialog.close();
});

loadData().catch(error => {
  showMessage(itemMessage, error.message, true);
  showMessage(environmentMessage, 'Could not load database content.', true);
});
document.querySelectorAll('.nav-tab').forEach(tab => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.nav-tab').forEach(button => {
      const selected = button === tab;
      button.classList.toggle('active', selected);
      button.setAttribute('aria-selected', String(selected));
    });
    document.querySelectorAll('.admin-section').forEach(section => {
      section.classList.toggle('hidden', section.id !== tab.dataset.section);
    });
  });
});

Object.values(filters).forEach(input => input.addEventListener('input', () => {
  currentPage = 1;
  renderItems();
}));
document.querySelector('#page-size').addEventListener('change', event => {
  pageSize = Number(event.target.value);
  currentPage = 1;
  renderItems();
});
previousPage.addEventListener('click', () => {
  if (currentPage > 1) {
    currentPage -= 1;
    renderItems();
  }
});
nextPage.addEventListener('click', () => {
  currentPage += 1;
  renderItems();
});
