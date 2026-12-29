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

let environments = [];
let items = [];
let editingEnvironmentId = null;
let editingItemId = null;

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

  for (const environment of environments) {
    const option = document.createElement('option');
    option.value = environment.id;
    option.textContent = environment.name;
    environmentSelect.append(option);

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

function renderItems() {
  itemList.replaceChildren();
  for (const item of items) {
    const row = document.createElement('tr');
    for (const value of [item.chantName, item.category, item.environmentName, item.chantURL]) {
      const cell = document.createElement('td');
      cell.textContent = value || '';
      if (value === item.chantURL) cell.className = 'url';
      row.append(cell);
    }

    const actions = document.createElement('td');
    actions.className = 'actions';
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.textContent = 'Edit';
    edit.addEventListener('click', () => openItemEditor(item));
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'danger';
    remove.textContent = 'Delete';
    remove.addEventListener('click', () => deleteItem(item));
    actions.append(edit, remove);
    row.append(actions);
    itemList.append(row);
  }
}

async function loadData() {
  [environments, items] = await Promise.all([
    request('/api/environments'),
    request('/api/items')
  ]);
  renderEnvironments();
  renderItems();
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
  itemDialogTitle.textContent = item ? 'Edit chant item' : 'Add chant item';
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
document.querySelector('#new-item').addEventListener('click', () => openItemEditor());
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
