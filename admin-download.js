document.querySelector('#download-chants').addEventListener('click', () => {
  const id = document.querySelector('#export-env').value;
  if (!id) return window.alert('Add an environment before generating JSON.');
  window.location.assign(`/api/download?environmentId=${encodeURIComponent(id)}`);
});
